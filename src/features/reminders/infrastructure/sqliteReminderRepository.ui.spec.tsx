import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { act, fireEvent, render, renderHook, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { PropsWithChildren } from 'react';
import type { AppServices } from '../../../bootstrap/appServices';
import { createSettingsUseCases } from '../../settings/application/settingsUseCases';
import {
  currentSettingsQueryKey,
  useAppSettingsQuery,
} from '../../settings/presentation/useAppSettingsQuery';
import { SettingsScreen } from '../../settings/screens/SettingsScreen';
import { createReminderUseCases } from '../application/reminderUseCases';
import type { ReminderApplicationDependencies } from '../application/ports';

let mockServices: Pick<AppServices, 'settings'> & Partial<Pick<AppServices, 'reminders'>>;
const mockDirectory = mkdtempSync(join(tmpdir(), 'reminder-departures-'));
const mockDatabasePath = join(mockDirectory, 'reminders.db');
let mockDatabase = new DatabaseSync(mockDatabasePath);
const mockConnection = {
  databasePath: mockDatabasePath,
  execAsync: async (sql: string) => mockDatabase.exec(sql),
  getFirstAsync: async <T,>(sql: string) => (mockDatabase.prepare(sql).get() ?? null) as T | null,
  getAllAsync: async <T,>(sql: string) => mockDatabase.prepare(sql).all() as T[],
  prepareSync: (sql: string) => ({
    executeSync: (params: SQLInputValue[]) => {
      const statement = mockDatabase.prepare(sql);
      const result = statement.columns().length ? null : statement.run(...params);
      return {
        changes: result?.changes ?? 0,
        lastInsertRowId: result?.lastInsertRowid ?? 0,
        getAllSync: () => statement.all(...params),
        getFirstSync: () => statement.get(...params),
      };
    },
    executeForRawResultSync: (params: SQLInputValue[]) => {
      const statement = mockDatabase.prepare(sql);
      statement.setReturnArrays(true);
      return { getAllSync: () => statement.all(...params) };
    },
  }),
};

jest.mock('expo-sqlite', () => ({ openDatabaseSync: () => mockConnection }));
jest.mock('expo-file-system', () => ({ Paths: { document: { uri: 'file:///app/' } } }));
jest.mock('expo-router', () => ({ useRouter: () => ({}) }));
jest.mock('../hooks/useRaiseToSpeakGesture', () => ({
  useRaiseToSpeakGesture: () => ({ sensorStatus: 'waiting', retrySensor: jest.fn() }),
}));
jest.mock('../../../bootstrap/appServicesContext', () => {
  const notificationSettings = {
    getNotificationPermissionStatus: async () => ({ status: 'granted', label: '許可済み' }),
  };
  return {
    useAppServices: () => ({
      ...mockServices,
      analytics: { configured: true },
      purchases: { getProAccessState: async () => 'unavailable' },
      raiseToSpeak: { prepare: async () => ({ status: 'ready' }) },
      notificationSettings,
    }),
  };
});

// Run the real Drizzle repository and startup schema against SQLite, without native bindings.
const { initializeDatabase } =
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('../../../db/client') as typeof import('../../../db/client');
const { sqliteReminderRepository: repository } =
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('./sqliteReminderRepository') as typeof import('./sqliteReminderRepository');
const { sqliteSettingsRepository } =
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('../../settings/infrastructure/sqliteSettingsRepository') as typeof import('../../settings/infrastructure/sqliteSettingsRepository');

const now = new Date('2030-05-12T10:00:00.000Z');
function insert(id: string, status = 'active', targetAt = '2030-05-12T09:00:00.000Z') {
  mockDatabase
    .prepare(
      `INSERT INTO reminders
    (id, title, all_day, target_at, previous_notify_at, target_notify_at, expires_at, status, created_at, updated_at)
    VALUES (?, ?, 0, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(id, `予定 ${id}`, targetAt, targetAt, targetAt, targetAt, status, targetAt, targetAt);
}

beforeAll(async () => initializeDatabase());
beforeEach(() => {
  mockDatabase.exec('DELETE FROM reminders;');
  mockDatabase.exec('DELETE FROM reminder_departures;');
});
afterAll(() => {
  mockDatabase.close();
  rmSync(mockDirectory, { recursive: true });
});

test('cleanup content survives a new SQLite connection until those IDs are acknowledged', async () => {
  insert('first');
  insert('second');
  await repository.deleteExpiredWithNotice(['first', 'second'], now);
  expect(mockDatabase.prepare('SELECT id FROM reminders').all()).toEqual([]);
  mockDatabase.close();
  mockDatabase = new DatabaseSync(mockDatabasePath);
  expect((await repository.listDepartureNotices()).map((item) => item.title).sort()).toEqual([
    '予定 first',
    '予定 second',
  ]);
  await repository.acknowledgeDepartureNotices(['first']);
  expect((await repository.listDepartureNotices()).map((item) => item.id)).toEqual(['second']);
});

test('a delete failure rolls back the notice so the UI does not report a false departure', async () => {
  insert('kept');
  mockDatabase.exec(`CREATE TRIGGER reject_expiration BEFORE DELETE ON reminders
    BEGIN SELECT RAISE(ABORT, 'delete failed'); END;`);
  try {
    await expect(repository.deleteExpiredWithNotice(['kept'], now)).rejects.toThrow();
    expect(await repository.getById('kept')).not.toBeNull();
    expect(await repository.listDepartureNotices()).toEqual([]);
  } finally {
    mockDatabase.exec('DROP TRIGGER reject_expiration;');
  }
});

test('repeated cleanup and acknowledgement never consume newer departures or rescheduled plans', async () => {
  insert('first');
  insert('future', 'active', '2030-05-13T09:00:00.000Z');
  await repository.deleteExpiredWithNotice(['first', 'future'], now);
  await repository.deleteExpiredWithNotice(['first'], now);
  insert('new');
  await repository.deleteExpiredWithNotice(['new'], now);
  await repository.acknowledgeDepartureNotices(['first']);
  expect((await repository.listDepartureNotices()).map((item) => item.id)).toEqual(['new']);
  expect(await repository.getById('future')).not.toBeNull();
});

test('manual deletion stays outside the automatic departure notice', async () => {
  insert('manual');
  await repository.deleteById('manual');
  expect(await repository.listDepartureNotices()).toEqual([]);
});

test('startup adds the notice table to an existing database without losing reminders', async () => {
  insert('existing');
  mockDatabase.exec('DROP TABLE reminder_departures; PRAGMA user_version = 8;');
  await initializeDatabase({ ...mockConnection });
  expect(await repository.getById('existing')).not.toBeNull();
  expect(await repository.listDepartureNotices()).toEqual([]);
});

test('v8 settings default to bubbles and persist the list mode across startup', async () => {
  const columns = mockDatabase.prepare('PRAGMA table_info(app_settings)').all();
  if (columns.some((column) => column.name === 'home_view_mode')) {
    mockDatabase.exec('ALTER TABLE app_settings DROP COLUMN home_view_mode;');
  }
  mockDatabase.exec('PRAGMA user_version = 8;');
  await initializeDatabase({ ...mockConnection });

  expect((await sqliteSettingsRepository.get()).homeViewMode).toBe('bubble');
  expect(mockDatabase.prepare('PRAGMA user_version').get()).toEqual({ user_version: 9 });
  await Promise.all([
    sqliteSettingsRepository.update({ homeViewMode: 'list' }),
    sqliteSettingsRepository.update({ defaultTargetTime: '07:00' }),
  ]);

  mockDatabase.close();
  mockDatabase = new DatabaseSync(mockDatabasePath);
  await initializeDatabase({ ...mockConnection });
  expect(await sqliteSettingsRepository.get()).toMatchObject({
    defaultTargetTime: '07:00',
    homeViewMode: 'list',
  });
  await sqliteSettingsRepository.update({ homeViewMode: 'bubble', defaultTargetTime: '08:00' });
});

test.each(['previousNotifyTime', 'allDayNotifyTime'] as const)(
  'preserves the saved list mode when rescheduling after a %s change finishes',
  async (timeField) => {
    const id = 'rescheduled';
    const targetAt = new Date(2030, 0, 3).toISOString();
    const now = new Date(2030, 0, 1, 10);
    insert(id, 'active', targetAt);
    await repository.updateSchedule(id, {
      allDay: true,
      targetAt,
      previousNotifyAt: new Date(2030, 0, 2, 20).toISOString(),
      targetNotifyAt: new Date(2030, 0, 3, 9).toISOString(),
      expiresAt: new Date(2030, 0, 3, 23, 59, 59, 999).toISOString(),
      previousNotificationId: 'old-previous',
      targetNotificationId: 'old-target',
      status: 'active',
    });
    const initialSettings = {
      homeViewMode: 'bubble',
      previousNotifyTime: '20:00',
      allDayNotifyTime: '09:00',
    } as const;
    await sqliteSettingsRepository.update(initialSettings);

    const rescheduling = Promise.withResolvers<void>();
    const schedule = jest.fn(async () => {
      await rescheduling.promise;
      return { status: 'scheduled' as const, notificationId: 'replacement' };
    });
    const scheduleBoth = async () => ({
      status: 'not-scheduled' as const,
      reason: 'scheduling-failed' as const,
      ids: { previousNotificationId: null, targetNotificationId: null },
    });
    const widget = { sync: async () => {} };
    const reminders = createReminderUseCases({
      reminders: repository,
      notifications: {
        scheduleTarget: schedule,
        schedulePrevious: schedule,
        schedule: scheduleBoth,
        scheduleTest: scheduleBoth,
        getLegacyScheduledNotificationIds: async () => new Set<string>(),
        cancel: async () => {},
        cancelOne: async () => {},
      },
      settings: {
        get: sqliteSettingsRepository.get,
        updatePreviousNotifyTime: (previousNotifyTime) =>
          sqliteSettingsRepository.update({ previousNotifyTime }),
        updateAllDayNotifyTime: (allDayNotifyTime) =>
          sqliteSettingsRepository.update({ allDayNotifyTime }),
      },
      widget,
      proAccess: { getState: async () => 'free' },
      notificationChannelMigration: { getVersion: async () => 2, setVersion: async () => {} },
    });
    mockServices = {
      reminders: {
        ...reminders,
        updatePreviousNotifyTime: (time) => reminders.updatePreviousNotifyTime(time, { now }),
        updateAllDayNotifyTime: (time) => reminders.updateAllDayNotifyTime(time, { now }),
      },
      settings: createSettingsUseCases({
        settings: sqliteSettingsRepository,
        reminders,
        widget,
        analytics: { setCaptureEnabled: async () => true },
      }),
    };
    const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
    const wrapper = ({ children }: PropsWithChildren) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const { result } = await renderHook(() => useAppSettingsQuery(), { wrapper });
    await waitFor(() => expect(result.current.settings).toMatchObject(initialSettings));

    const newTime = timeField === 'previousNotifyTime' ? '18:00' : '10:00';
    let updateTime!: ReturnType<typeof reminders.updatePreviousNotifyTime>;
    await act(() => {
      updateTime =
        timeField === 'previousNotifyTime'
          ? result.current.updatePreviousNotifyTime(newTime)
          : result.current.updateAllDayNotifyTime(newTime);
    });
    try {
      await waitFor(() => expect(schedule).toHaveBeenCalledTimes(1));
      await act(async () => {
        await result.current.update({ homeViewMode: 'list' });
      });
      expect(client.getQueryData(currentSettingsQueryKey)).toMatchObject({ homeViewMode: 'list' });
    } finally {
      await act(async () => {
        rescheduling.resolve();
        await updateTime;
      });
    }

    const expectedSettings = { homeViewMode: 'list', [timeField]: newTime };
    expect(await sqliteSettingsRepository.get()).toMatchObject(expectedSettings);
    expect(client.getQueryData(currentSettingsQueryKey)).toMatchObject(expectedSettings);
    await waitFor(() => expect(result.current.settings).toMatchObject(expectedSettings));
  },
);

test.each([
  ['theme', { theme: 'mint' }],
  ['analytics consent', { analyticsConsent: 'granted' }],
] as const)(
  'keeps the home list switch on after a pending %s update finishes',
  async (field, patch) => {
    await sqliteSettingsRepository.update({
      homeViewMode: 'bubble',
      theme: 'lavender',
      analyticsConsent: 'denied',
    });

    const pending = Promise.withResolvers<void>();
    const syncWidget = jest.fn(() => pending.promise);
    const setCaptureEnabled = jest.fn(async () => {
      await pending.promise;
      return true;
    });
    mockServices = {
      settings: createSettingsUseCases({
        settings: sqliteSettingsRepository,
        widget: { sync: syncWidget },
        reminders: { cleanup: async () => 0 },
        analytics: { setCaptureEnabled },
      }),
    };
    const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
    const view = await render(
      <QueryClientProvider client={client}>
        <SettingsScreen />
      </QueryClientProvider>,
    );
    const switchLabel = 'ホームをリストで表示';
    expect((await view.findByRole('switch', { name: switchLabel })).props.value).toBe(false);

    try {
      if (field === 'theme') {
        await fireEvent.press(view.getByRole('button', { name: 'ブリーズテーマを選択' }));
        await waitFor(() => expect(syncWidget).toHaveBeenCalledTimes(1));
      } else {
        const analyticsSwitch = await view.findByRole('switch', { name: '匿名の利用状況を共有' });
        await fireEvent(analyticsSwitch, 'valueChange', true);
        await waitFor(() => expect(setCaptureEnabled).toHaveBeenCalledWith(true));
      }

      await fireEvent(view.getByRole('switch', { name: switchLabel }), 'valueChange', true);
      await waitFor(() =>
        expect(view.getByRole('switch', { name: switchLabel }).props.value).toBe(true),
      );
    } finally {
      await act(async () => pending.resolve());
      await waitFor(() => expect(client.isMutating()).toBe(0));
    }

    const expected = { ...patch, homeViewMode: 'list' };
    expect(await sqliteSettingsRepository.get()).toMatchObject(expected);
    expect(client.getQueryData(currentSettingsQueryKey)).toMatchObject(expected);
    await waitFor(() =>
      expect(view.getByRole('switch', { name: switchLabel }).props.value).toBe(true),
    );
  },
);

test('expiration skips a reminder rescheduled after the expired scan', async () => {
  insert('moved');
  expect((await repository.listExpired(now)).map((item) => item.id)).toContain('moved');
  mockDatabase
    .prepare('UPDATE reminders SET expires_at = ? WHERE id = ?')
    .run('2030-05-13T09:00:00.000Z', 'moved');
  await repository.markExpired('moved', now);
  expect((await repository.getById('moved'))?.status).toBe('active');
});

test('updateTitle updates and reads back atomically and rolls back if the post-update read fails', async () => {
  insert('title-atomic');

  const updated = await repository.updateTitle('title-atomic', '新しいタイトル');
  expect(updated?.title).toBe('新しいタイトル');
  expect((await repository.getById('title-atomic'))?.title).toBe('新しいタイトル');

  const originalPrepareSync = mockConnection.prepareSync;
  mockConnection.prepareSync = (sql: string) => {
    if (sql.trim().toUpperCase().startsWith('SELECT')) {
      throw new Error('post-update read failed');
    }
    return originalPrepareSync(sql);
  };
  try {
    await expect(repository.updateTitle('title-atomic', 'ロールバックされる題名')).rejects.toThrow(
      'post-update read failed',
    );
  } finally {
    mockConnection.prepareSync = originalPrepareSync;
  }

  expect((await repository.getById('title-atomic'))?.title).toBe('新しいタイトル');
});

test.each(['previous', 'target'] as const)(
  '%s schedule update rolls back the notification ID when the post-update read fails',
  async (slot) => {
    const id = 'schedule-atomic';
    insert(id);
    const original = await repository.getById(id);
    const notifyAt = '2030-05-12T12:00:00.000Z';
    const previousSchedule = { previousNotifyAt: notifyAt, previousNotificationId: 'replacement' };
    const targetSchedule = {
      targetAt: notifyAt,
      targetNotifyAt: notifyAt,
      targetNotificationId: 'replacement',
    };
    const update = () =>
      slot === 'previous'
        ? repository.updatePreviousSchedule(id, previousSchedule)
        : repository.updateTargetSchedule(id, targetSchedule);
    const originalPrepareSync = mockConnection.prepareSync;
    mockConnection.prepareSync = (sql: string) => {
      if (sql.trim().toUpperCase().startsWith('SELECT')) {
        throw new Error('post-update read failed');
      }
      return originalPrepareSync(sql);
    };
    try {
      await expect(update()).rejects.toThrow('post-update read failed');
    } finally {
      mockConnection.prepareSync = originalPrepareSync;
    }

    expect(await repository.getById(id)).toEqual(original);
    await expect(update()).resolves.toMatchObject(
      slot === 'previous' ? previousSchedule : targetSchedule,
    );
  },
);

test('startup adds the notification cancellation table to a v8 database and preserves existing reminders', async () => {
  insert('existing-notification');
  const original = await repository.getById('existing-notification');
  mockDatabase.exec(
    'DROP TABLE IF EXISTS reminder_notification_cancellations; PRAGMA user_version = 8;',
  );

  await initializeDatabase({ ...mockConnection });

  expect(await repository.getById('existing-notification')).toEqual(original);
  expect(mockDatabase.prepare('SELECT * FROM reminder_notification_cancellations').all()).toEqual(
    [],
  );
});

test.each([
  ['previous', 'database update'],
  ['target', 'database update'],
  ['previous', 'OS cancellation'],
  ['target', 'OS cancellation'],
] as const)(
  'recovers %s notification after failed %s and a restart without OS inspection',
  async (slot, failure) => {
    const id = 'restart-reminder';
    const targetAt = new Date(2030, 0, 3, 0).toISOString();
    const previousNotifyAt = new Date(2030, 0, 2, 20).toISOString();
    const targetNotifyAt = new Date(2030, 0, 3, 9).toISOString();
    const now = new Date(2030, 0, 1, 10);
    insert(id, 'active', targetAt);
    await repository.updateSchedule(id, {
      allDay: true,
      targetAt,
      previousNotifyAt,
      targetNotifyAt,
      expiresAt: new Date(2030, 0, 3, 23, 59, 59, 999).toISOString(),
      previousNotificationId: 'old-previous',
      targetNotificationId: 'old-target',
      status: 'active',
    });
    const original = await repository.getById(id);
    const oldId = `old-${slot}`;
    const otherId = slot === 'previous' ? 'old-target' : 'old-previous';
    const pendingCancellation = { reminderId: id, slot, notificationId: oldId };
    const osIds = new Set([oldId, otherId]);
    let cancelFails = failure === 'OS cancellation';
    let scheduleCount = 0;
    const schedule = async () => {
      const notificationId = `replacement-${++scheduleCount}`;
      osIds.add(notificationId);
      return { status: 'scheduled' as const, notificationId };
    };
    const scheduleBoth = async () => ({
      status: 'not-scheduled' as const,
      reason: 'scheduling-failed' as const,
      ids: { previousNotificationId: null, targetNotificationId: null },
    });
    const dependencies: ReminderApplicationDependencies = {
      reminders: repository,
      notifications: {
        scheduleTarget: schedule,
        schedulePrevious: schedule,
        schedule: scheduleBoth,
        scheduleTest: scheduleBoth,
        getLegacyScheduledNotificationIds: async () => new Set<string>(),
        getScheduledNotificationIds: async () => {
          throw new Error('OS inspection failed');
        },
        cancel: async () => {},
        cancelOne: async (notificationId) => {
          if (notificationId === oldId) {
            expect(await repository.listPendingNotificationCancellations()).toContainEqual(
              pendingCancellation,
            );
          }
          if (cancelFails) throw new Error('OS cancellation failed');
          if (notificationId) osIds.delete(notificationId);
        },
      },
      settings: {
        get: sqliteSettingsRepository.get,
        updatePreviousNotifyTime: (previousNotifyTime) =>
          sqliteSettingsRepository.update({ previousNotifyTime }),
        updateAllDayNotifyTime: (allDayNotifyTime) =>
          sqliteSettingsRepository.update({ allDayNotifyTime }),
      },
      widget: { sync: async () => {} },
      proAccess: { getState: async () => 'free' },
      notificationChannelMigration: { getVersion: async () => 2, setVersion: async () => {} },
    };
    await sqliteSettingsRepository.update({
      previousNotifyTime: '20:00',
      allDayNotifyTime: '09:00',
    });
    const useCases = createReminderUseCases(dependencies);
    const column = slot === 'previous' ? 'previous_notification_id' : 'target_notification_id';
    if (failure === 'database update') {
      mockDatabase.exec(`CREATE TRIGGER reject_clear BEFORE UPDATE OF ${column} ON reminders
      WHEN NEW.${column} IS NULL BEGIN SELECT RAISE(ABORT, 'DB update failed'); END;`);
    }
    const change =
      slot === 'previous'
        ? await useCases.updatePreviousNotifyTime('18:00', { now })
        : await useCases.updateAllDayNotifyTime('10:00', { now });
    expect(change.failedReminderCount).toBe(1);
    expect(osIds.has(oldId)).toBe(failure === 'OS cancellation');
    expect(await repository.getById(id)).toEqual(original);
    expect(await repository.listPendingNotificationCancellations()).toEqual([pendingCancellation]);
    mockDatabase.exec('DROP TRIGGER IF EXISTS reject_clear;');

    mockDatabase.close();
    mockDatabase = new DatabaseSync(mockDatabasePath);
    let restartedRepository = repository;
    let initializeAfterRestart = initializeDatabase;
    jest.isolateModules(() => {
      const { sqliteReminderRepository } =
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        require('./sqliteReminderRepository') as typeof import('./sqliteReminderRepository');
      const { initializeDatabase: initialize } =
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        require('../../../db/client') as typeof import('../../../db/client');
      restartedRepository = sqliteReminderRepository;
      initializeAfterRestart = initialize;
    });
    await initializeAfterRestart();
    expect(restartedRepository).not.toBe(repository);
    expect(await restartedRepository.listPendingNotificationCancellations()).toEqual([
      pendingCancellation,
    ]);
    const restarted = createReminderUseCases({ ...dependencies, reminders: restartedRepository });
    const revert =
      slot === 'previous'
        ? await restarted.updatePreviousNotifyTime('20:00', { now })
        : await restarted.updateAllDayNotifyTime('09:00', { now });
    expect(revert.changedReminderCount).toBe(0);

    if (cancelFails) {
      await expect(restarted.retryPendingNotifications(now)).resolves.toEqual({
        scheduled: 0,
        remaining: 1,
      });
      expect(osIds).toEqual(new Set([oldId, otherId]));
      expect(await restartedRepository.getById(id)).toEqual(original);
      expect(await restartedRepository.listPendingNotificationCancellations()).toEqual([
        pendingCancellation,
      ]);
      cancelFails = false;
    }
    await expect(restarted.retryPendingNotifications(now)).resolves.toEqual({
      scheduled: 1,
      remaining: 0,
    });
    const idField = slot === 'previous' ? 'previousNotificationId' : 'targetNotificationId';
    expect(await restartedRepository.getById(id)).toMatchObject({
      [idField]: 'replacement-1',
      previousNotifyAt,
      targetNotifyAt,
    });
    await expect(restarted.retryPendingNotifications(now)).resolves.toEqual({
      scheduled: 0,
      remaining: 0,
    });
    expect(osIds).toEqual(new Set([otherId, 'replacement-1']));
    expect(scheduleCount).toBe(1);
    expect(await restartedRepository.listPendingNotificationCancellations()).toEqual([]);
  },
);

test('completion of an older cancellation preserves the replacement notification ID', async () => {
  const id = 'superseded-cancellation';
  insert(id);
  await repository.updateNotificationIds(id, {
    previousNotificationId: 'old',
    targetNotificationId: null,
  });
  const cancellation = { reminderId: id, slot: 'previous' as const, notificationId: 'old' };
  await repository.recordPendingNotificationCancellation(cancellation);
  await repository.updateNotificationIds(id, {
    previousNotificationId: 'new',
    targetNotificationId: null,
  });
  const updated = await repository.getById(id);

  await expect(
    repository.updatePreviousSchedule(
      id,
      {
        previousNotifyAt: now.toISOString(),
        previousNotificationId: null,
      },
      'old',
    ),
  ).resolves.toBeNull();
  expect(await repository.listPendingNotificationCancellations()).toEqual([cancellation]);

  await repository.completePendingNotificationCancellation(cancellation);
  expect(await repository.getById(id)).toEqual(updated);
  expect(await repository.listPendingNotificationCancellations()).toEqual([]);
});
