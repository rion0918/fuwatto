import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Reminder, ReminderDepartureNotice } from '../domain/reminder';
import type { ReminderApplicationDependencies } from './ports';
import {
  ActiveReminderLimitReachedError,
  createReminderUseCases,
  FREE_ACTIVE_REMINDER_LIMIT,
} from './reminderUseCases';

const reminder: Reminder = {
  id: 'reminder-1',
  title: 'Pay rent',
  targetAt: new Date(2026, 6, 14, 8).toISOString(),
  previousNotifyAt: new Date(2026, 6, 13, 20).toISOString(),
  targetNotifyAt: new Date(2026, 6, 14, 8).toISOString(),
  expiresAt: new Date(2026, 6, 14, 23, 59, 59, 999).toISOString(),
  previousNotificationId: null,
  targetNotificationId: null,
  status: 'active',
  createdAt: '2026-07-12T00:00:00.000Z',
  updatedAt: '2026-07-12T00:00:00.000Z',
};

const scheduledNotification = {
  status: 'scheduled' as const,
  ids: { previousNotificationId: 'previous', targetNotificationId: 'target' },
};

const scheduledSingleNotification = {
  status: 'scheduled' as const,
  notificationId: 'replacement',
};

function notScheduledNotification(
  reason: 'notification-permission-denied' | 'target-time-passed' | 'scheduling-failed',
) {
  return {
    status: 'not-scheduled' as const,
    reason,
    ids: { previousNotificationId: null, targetNotificationId: null },
  };
}

function makeDependencies(events: string[]): ReminderApplicationDependencies {
  let current: Reminder | null = reminder;
  let previousNotifyTime = '20:00';
  let allDayNotifyTime = '09:00';
  let notificationChannelMigrationVersion = 0;
  let departureNotices: ReminderDepartureNotice[] = [];

  return {
    reminders: {
      listActive: async () => (current ? [current] : []),
      listVisible: async () => (current ? [current] : []),
      listExpired: async () => (current ? [current] : []),
      listRetainedExpired: async () => [],
      getById: async () => current,
      insert: async (draft) => {
        events.push('insert');
        current = { ...reminder, ...draft };
        return current;
      },
      updateNotificationIds: async (_id, ids) => {
        events.push('notification-ids');
        current = current ? { ...current, ...ids } : null;
        return current;
      },
      updateTitle: async (_id, title) => {
        events.push('update-title');
        current = current ? { ...current, title } : null;
        return current;
      },
      updateTargetSchedule: async (_id, update) => {
        events.push(`update-target:${update.targetNotificationId ?? 'null'}`);
        current = current ? { ...current, ...update } : null;
        return current;
      },
      updateSchedule: async (_id, update) => {
        events.push(`update-schedule:${update.targetNotificationId ?? 'null'}`);
        current = current ? { ...current, ...update } : null;
        return current;
      },
      updatePreviousSchedule: async (_id, update) => {
        events.push(`update-previous:${update.previousNotificationId ?? 'null'}`);
        current = current ? { ...current, ...update } : null;
        return current;
      },
      listPendingNotificationCancellations: async () => [],
      recordPendingNotificationCancellation: async () => {},
      completePendingNotificationCancellation: async () => {},
      markExpired: async () => {
        events.push('mark-expired');
      },
      deleteExpiredWithNotice: async () => {
        events.push('delete-expired-with-notice');
        const count = current ? 1 : 0;
        if (current) departureNotices.push(current);
        current = null;
        return count;
      },
      listDepartureNotices: async () => departureNotices,
      acknowledgeDepartureNotices: async (ids) => {
        departureNotices = departureNotices.filter((item) => !ids.includes(item.id));
      },
      deleteMany: async () => {
        events.push('delete-many');
        current = null;
      },
      deleteById: async () => {
        events.push('delete');
        current = null;
      },
    },
    settings: {
      get: async () => ({
        id: 'default',
        previousNotifyTime,
        allDayNotifyTime,
        defaultTargetTime: '08:00',
        noonTargetTime: '12:00',
        eveningTargetTime: '18:00',
        nightTargetTime: '20:00',
        autoDeleteEnabled: true,
        notificationPermissionIntroSeen: false,
        raiseToSpeakEnabled: false,
        raiseToSpeakIntroSeen: false,
        raiseToSpeakOnboardingCompleted: false,
        analyticsConsent: 'unknown',
        theme: 'sky',
        homeViewMode: 'bubble',
      }),
      updatePreviousNotifyTime: async (nextPreviousNotifyTime) => {
        events.push(`settings:${nextPreviousNotifyTime}`);
        previousNotifyTime = nextPreviousNotifyTime;
        return {
          id: 'default',
          previousNotifyTime: nextPreviousNotifyTime,
          defaultTargetTime: '08:00',
          noonTargetTime: '12:00',
          eveningTargetTime: '18:00',
          nightTargetTime: '20:00',
          autoDeleteEnabled: true,
          notificationPermissionIntroSeen: false,
          raiseToSpeakEnabled: false,
          raiseToSpeakIntroSeen: false,
          raiseToSpeakOnboardingCompleted: false,
          analyticsConsent: 'unknown',
          theme: 'sky',
          homeViewMode: 'bubble',
        };
      },
      updateAllDayNotifyTime: async (nextAllDayNotifyTime) => {
        events.push(`settings-all-day:${nextAllDayNotifyTime}`);
        allDayNotifyTime = nextAllDayNotifyTime;
        return {
          id: 'default',
          previousNotifyTime,
          allDayNotifyTime: nextAllDayNotifyTime,
          defaultTargetTime: '08:00',
          noonTargetTime: '12:00',
          eveningTargetTime: '18:00',
          nightTargetTime: '20:00',
          autoDeleteEnabled: true,
          notificationPermissionIntroSeen: false,
          raiseToSpeakEnabled: false,
          raiseToSpeakIntroSeen: false,
          raiseToSpeakOnboardingCompleted: false,
          analyticsConsent: 'unknown',
          theme: 'sky',
          homeViewMode: 'bubble',
        };
      },
    },
    notifications: {
      schedule: async () => {
        events.push('schedule');
        return scheduledNotification;
      },
      scheduleTest: async () => ({
        status: 'scheduled',
        ids: {
          previousNotificationId: 'test-previous',
          targetNotificationId: 'test-target',
        },
      }),
      cancel: async () => {
        events.push('cancel');
      },
      scheduleTarget: async () => {
        events.push('schedule-target');
        return scheduledSingleNotification;
      },
      schedulePrevious: async () => {
        events.push('schedule-previous');
        return scheduledSingleNotification;
      },
      getLegacyScheduledNotificationIds: async () => new Set<string>(),
      cancelOne: async (notificationId) => {
        events.push(`cancel-one:${notificationId ?? 'null'}`);
      },
    },
    widget: {
      sync: async () => {
        events.push('widget');
      },
    },
    proAccess: {
      getState: async () => 'free',
    },
    notificationChannelMigration: {
      getVersion: async () => notificationChannelMigrationVersion,
      setVersion: async (version) => {
        notificationChannelMigrationVersion = version;
        events.push(`notification-channel-version:${version}`);
      },
    },
  };
}

function makeActiveReminders(count: number) {
  return Array.from({ length: count }, (_, index) => ({
    ...reminder,
    id: `reminder-${index + 1}`,
  }));
}

test('create persists before notification scheduling and widget sync', async () => {
  const events: string[] = [];
  const useCases = createReminderUseCases(makeDependencies(events));
  const result = await useCases.create(
    { title: ' Pay rent ', dateOffset: 2, targetTime: '08:00' },
    { now: new Date('2026-07-12T09:00:00+09:00') },
  );

  assert.equal(result.reminder.title, 'Pay rent');
  assert.equal(result.reminder.expiresAt, result.reminder.targetAt);
  assert.deepEqual(result.notification, scheduledNotification);
  assert.deepEqual(events, ['insert', 'schedule', 'notification-ids', 'widget']);
});

test('free access allows the sixth active reminder', async () => {
  const events: string[] = [];
  const dependencies = makeDependencies(events);
  dependencies.reminders.listActive = async () =>
    makeActiveReminders(FREE_ACTIVE_REMINDER_LIMIT - 1);

  await createReminderUseCases(dependencies).create(
    { title: 'Sixth reminder', dateOffset: 2, targetTime: '08:00' },
    { now: new Date('2026-07-12T09:00:00+09:00') },
  );

  assert.deepEqual(events, ['insert', 'schedule', 'notification-ids', 'widget']);
});

test('free access rejects the seventh active reminder before side effects', async () => {
  const events: string[] = [];
  const dependencies = makeDependencies(events);
  dependencies.reminders.listActive = async () => makeActiveReminders(FREE_ACTIVE_REMINDER_LIMIT);

  await assert.rejects(
    createReminderUseCases(dependencies).create(
      { title: 'Seventh reminder', dateOffset: 2, targetTime: '08:00' },
      { now: new Date('2026-07-12T09:00:00+09:00') },
    ),
    ActiveReminderLimitReachedError,
  );
  assert.deepEqual(events, []);
});

test('pro and unavailable access fail open above the free active reminder limit', async () => {
  for (const accessState of ['pro', 'unavailable'] as const) {
    const events: string[] = [];
    const dependencies = makeDependencies(events);
    dependencies.proAccess.getState = async () => accessState;
    dependencies.reminders.listActive = async () => makeActiveReminders(FREE_ACTIVE_REMINDER_LIMIT);

    await createReminderUseCases(dependencies).create(
      { title: `${accessState} reminder`, dateOffset: 2, targetTime: '08:00' },
      { now: new Date('2026-07-12T09:00:00+09:00') },
    );

    assert.deepEqual(events, ['insert', 'schedule', 'notification-ids', 'widget']);
  }
});

test('expired reminders do not consume the free active reminder limit', async () => {
  const events: string[] = [];
  const dependencies = makeDependencies(events);
  dependencies.reminders.listActive = async () =>
    makeActiveReminders(FREE_ACTIVE_REMINDER_LIMIT - 1);
  dependencies.reminders.listExpired = async () => makeActiveReminders(3);

  await createReminderUseCases(dependencies).create(
    { title: 'Replacement reminder', dateOffset: 2, targetTime: '08:00' },
    { now: new Date('2026-07-12T09:00:00+09:00') },
  );

  assert.deepEqual(events, ['insert', 'schedule', 'notification-ids', 'widget']);
});

test('deleting an active reminder returns one free slot', async () => {
  const events: string[] = [];
  const dependencies = makeDependencies(events);
  let activeReminders = makeActiveReminders(FREE_ACTIVE_REMINDER_LIMIT);
  dependencies.reminders.listActive = async () => activeReminders;
  dependencies.reminders.getById = async (id) =>
    activeReminders.find((candidate) => candidate.id === id) ?? null;
  dependencies.reminders.deleteById = async (id) => {
    events.push('delete');
    activeReminders = activeReminders.filter((candidate) => candidate.id !== id);
  };
  const useCases = createReminderUseCases(dependencies);

  assert.equal(await useCases.delete(activeReminders[0].id), true);
  events.length = 0;
  await useCases.create(
    { title: 'Replacement reminder', dateOffset: 2, targetTime: '08:00' },
    { now: new Date('2026-07-12T09:00:00+09:00') },
  );

  assert.equal(activeReminders.length, FREE_ACTIVE_REMINDER_LIMIT - 1);
  assert.deepEqual(events, ['insert', 'schedule', 'notification-ids', 'widget']);
});

test('Pro revocation preserves existing reminders and blocks only the next creation', async () => {
  const events: string[] = [];
  const dependencies = makeDependencies(events);
  let accessState: 'free' | 'pro' = 'pro';
  let activeReminders = makeActiveReminders(FREE_ACTIVE_REMINDER_LIMIT);
  dependencies.proAccess.getState = async () => accessState;
  dependencies.reminders.listActive = async () => activeReminders;
  const useCases = createReminderUseCases(dependencies);

  await useCases.create(
    { title: 'Seventh reminder', dateOffset: 2, targetTime: '08:00' },
    { now: new Date('2026-07-12T09:00:00+09:00') },
  );
  activeReminders = makeActiveReminders(FREE_ACTIVE_REMINDER_LIMIT + 1);
  accessState = 'free';
  events.length = 0;

  await assert.rejects(
    useCases.create(
      { title: 'Eighth reminder', dateOffset: 2, targetTime: '08:00' },
      { now: new Date('2026-07-12T09:00:00+09:00') },
    ),
    ActiveReminderLimitReachedError,
  );
  assert.equal(activeReminders.length, FREE_ACTIVE_REMINDER_LIMIT + 1);
  assert.deepEqual(events, []);
});

test('create returns the persisted reminder and reason when notification permission is denied', async () => {
  const events: string[] = [];
  const dependencies = makeDependencies(events);
  dependencies.notifications.schedule = async () => {
    events.push('schedule');
    return notScheduledNotification('notification-permission-denied');
  };
  const result = await createReminderUseCases(dependencies).create(
    { title: 'Pay rent', dateOffset: 2, targetTime: '08:00' },
    { now: new Date('2026-07-12T09:00:00+09:00') },
  );

  assert.equal(result.reminder.id, reminder.id);
  assert.equal(result.reminder.targetNotificationId, null);
  assert.equal(result.notification.status, 'not-scheduled');
  assert.equal(result.notification.reason, 'notification-permission-denied');
  assert.deepEqual(events, ['insert', 'schedule', 'widget']);
});

test('create forwards an explicit notification permission mode', async () => {
  const events: string[] = [];
  const dependencies = makeDependencies(events);
  let permissionMode: 'request' | 'check-only' | undefined;
  dependencies.notifications.schedule = async (_reminder, options) => {
    permissionMode = options.permissionMode;
    return scheduledNotification;
  };

  await createReminderUseCases(dependencies).create(
    { title: 'Pay rent', dateOffset: 2, targetTime: '08:00' },
    { permissionMode: 'check-only', now: new Date('2026-07-12T09:00:00+09:00') },
  );

  assert.equal(permissionMode, 'check-only');
});

test('create converts an unexpected notification scheduling exception into an observable result', async () => {
  const events: string[] = [];
  const dependencies = makeDependencies(events);
  dependencies.notifications.schedule = async () => {
    events.push('schedule');
    throw new Error('notifications unavailable');
  };
  const result = await createReminderUseCases(dependencies).create(
    { title: 'Pay rent', dateOffset: 2, targetTime: '08:00' },
    { now: new Date('2026-07-12T09:00:00+09:00') },
  );

  assert.equal(result.reminder.id, reminder.id);
  assert.equal(result.notification.status, 'not-scheduled');
  assert.equal(result.notification.reason, 'scheduling-failed');
  assert.deepEqual(events, ['insert', 'schedule', 'widget']);
});

test('create persists target notification id when only the previous notification fails', async () => {
  const events: string[] = [];
  const dependencies = makeDependencies(events);
  dependencies.notifications.schedule = async () => {
    events.push('schedule');
    return {
      status: 'partial',
      reason: 'previous-scheduling-failed',
      ids: { previousNotificationId: null, targetNotificationId: 'target' },
    };
  };
  const result = await createReminderUseCases(dependencies).create(
    { title: 'Pay rent', dateOffset: 2, targetTime: '08:00' },
    { now: new Date('2026-07-12T09:00:00+09:00') },
  );

  assert.equal(result.reminder.targetNotificationId, 'target');
  assert.equal(result.notification.status, 'partial');
  assert.deepEqual(events, ['insert', 'schedule', 'notification-ids', 'widget']);
});

test('create rejects invalid runtime schedule input before reading adapters', async () => {
  const events: string[] = [];
  const useCases = createReminderUseCases(makeDependencies(events));
  await assert.rejects(
    useCases.create({ title: 'Pay rent', dateOffset: 4 as 0, targetTime: '08:00' }),
  );
  assert.deepEqual(events, []);
});

test('create rejects invalid titles before reading adapters', async () => {
  const events: string[] = [];
  const useCases = createReminderUseCases(makeDependencies(events));

  await assert.rejects(useCases.create({ title: '   ', dateOffset: 1, targetTime: '08:00' }));
  assert.deepEqual(events, []);
});

test('delete returns false for a missing reminder and never calls gateways', async () => {
  const events: string[] = [];
  const dependencies = makeDependencies(events);
  dependencies.reminders.getById = async () => null;

  assert.equal(await createReminderUseCases(dependencies).delete(reminder.id), false);
  assert.deepEqual(events, []);
});

test('delete cancels before deleting and does not delete when cancellation fails', async () => {
  const events: string[] = [];
  const dependencies = makeDependencies(events);
  dependencies.notifications.cancel = async () => {
    events.push('cancel');
    throw new Error('cancel failed');
  };

  await assert.rejects(createReminderUseCases(dependencies).delete(reminder.id));
  assert.deepEqual(events, ['cancel']);
});

test('deleteMany deduplicates ids, ignores missing reminders, and syncs once after all cancellations', async () => {
  const events: string[] = [];
  const dependencies = makeDependencies(events);
  const firstReminder: Reminder = {
    ...reminder,
    previousNotificationId: 'prev-1',
    targetNotificationId: 'target-1',
  };
  const secondReminder: Reminder = {
    ...reminder,
    id: 'reminder-2',
    title: 'Book flights',
    previousNotificationId: 'prev-2',
    targetNotificationId: 'target-2',
  };
  const reminders = new Map([
    [firstReminder.id, firstReminder],
    [secondReminder.id, secondReminder],
  ]);
  dependencies.reminders.getById = async (id) => reminders.get(id) ?? null;
  dependencies.notifications.cancelOne = async (notificationId) => {
    events.push(`cancel-one:${notificationId ?? 'null'}`);
  };
  dependencies.reminders.deleteMany = async (ids) => {
    events.push(`delete-many:${ids.join(',')}`);
  };

  const deletedIds = await createReminderUseCases(dependencies).deleteMany([
    firstReminder.id,
    firstReminder.id,
    'missing',
    secondReminder.id,
  ]);

  assert.deepEqual(deletedIds, [firstReminder.id, secondReminder.id]);
  assert.deepEqual(events, [
    'cancel-one:prev-1',
    'cancel-one:target-1',
    'cancel-one:prev-2',
    'cancel-one:target-2',
    'delete-many:reminder-1,reminder-2',
    'widget',
  ]);
});

test('deleteMany does nothing for empty or entirely missing input', async () => {
  const events: string[] = [];
  const dependencies = makeDependencies(events);
  dependencies.reminders.getById = async () => null;
  const useCases = createReminderUseCases(dependencies);

  assert.deepEqual(await useCases.deleteMany([]), []);
  assert.deepEqual(await useCases.deleteMany(['missing', 'missing']), []);
  assert.deepEqual(events, []);
});

test('deleteMany skips database deletion and widget sync when any cancellation fails', async () => {
  const events: string[] = [];
  const dependencies = makeDependencies(events);
  const firstReminder: Reminder = {
    ...reminder,
    previousNotificationId: 'prev-1',
    targetNotificationId: 'target-1',
  };
  const secondReminder: Reminder = {
    ...reminder,
    id: 'reminder-2',
    previousNotificationId: 'prev-2',
    targetNotificationId: 'target-2',
  };
  dependencies.reminders.getById = async (id) =>
    id === firstReminder.id ? firstReminder : id === secondReminder.id ? secondReminder : null;
  dependencies.notifications.cancelOne = async (notificationId) => {
    events.push(`cancel-one:${notificationId ?? 'null'}`);
    if (notificationId === 'target-2') throw new Error('cancel failed');
  };
  dependencies.reminders.deleteMany = async () => {
    events.push('delete-many');
  };

  await assert.rejects(
    createReminderUseCases(dependencies).deleteMany([firstReminder.id, secondReminder.id]),
    /cancel failed/,
  );
  assert.equal(events.includes('delete-many'), false);
  assert.equal(events.includes('widget'), false);
});

test('deleteMany clears cancelled notification ids on partial inter-reminder failure so retryPendingNotifications recovers only missing future notifications', async () => {
  const events: string[] = [];
  const dependencies = makeDependencies(events);
  const now = new Date(2030, 0, 2, 21, 0, 0);
  const store = new Map<string, Reminder>([
    [
      'reminder-a',
      {
        ...reminder,
        id: 'reminder-a',
        title: 'Future A',
        targetAt: new Date(2030, 0, 4, 8, 0, 0).toISOString(),
        previousNotifyAt: new Date(2030, 0, 3, 20, 0, 0).toISOString(),
        targetNotifyAt: new Date(2030, 0, 4, 8, 0, 0).toISOString(),
        expiresAt: new Date(2030, 0, 4, 8, 0, 0).toISOString(),
        previousNotificationId: 'prev-a',
        targetNotificationId: 'target-a',
      },
    ],
    [
      'reminder-past-prev',
      {
        ...reminder,
        id: 'reminder-past-prev',
        title: 'Past previous, future target',
        targetAt: new Date(2030, 0, 3, 8, 0, 0).toISOString(),
        previousNotifyAt: new Date(2030, 0, 2, 20, 0, 0).toISOString(),
        targetNotifyAt: new Date(2030, 0, 3, 8, 0, 0).toISOString(),
        expiresAt: new Date(2030, 0, 3, 8, 0, 0).toISOString(),
        previousNotificationId: 'prev-past',
        targetNotificationId: 'target-future',
      },
    ],
    [
      'reminder-expired',
      {
        ...reminder,
        id: 'reminder-expired',
        title: 'Expired reminder',
        targetAt: new Date(2030, 0, 2, 8, 0, 0).toISOString(),
        previousNotifyAt: new Date(2030, 0, 1, 20, 0, 0).toISOString(),
        targetNotifyAt: new Date(2030, 0, 2, 8, 0, 0).toISOString(),
        expiresAt: new Date(2030, 0, 2, 8, 0, 0).toISOString(),
        previousNotificationId: 'prev-expired',
        targetNotificationId: 'target-expired',
        status: 'expired',
      },
    ],
    [
      'reminder-b',
      {
        ...reminder,
        id: 'reminder-b',
        title: 'Future B',
        targetAt: new Date(2030, 0, 5, 8, 0, 0).toISOString(),
        previousNotifyAt: new Date(2030, 0, 4, 20, 0, 0).toISOString(),
        targetNotifyAt: new Date(2030, 0, 5, 8, 0, 0).toISOString(),
        expiresAt: new Date(2030, 0, 5, 8, 0, 0).toISOString(),
        previousNotificationId: 'prev-b',
        targetNotificationId: 'target-b',
      },
    ],
  ]);

  let permissionGranted = false;
  let nextScheduledId = 0;

  dependencies.reminders.getById = async (id) => {
    const found = store.get(id);
    return found ? { ...found } : null;
  };
  dependencies.reminders.listActive = async (referenceNow = now) =>
    [...store.values()]
      .filter(
        (item) =>
          item.status === 'active' && new Date(item.expiresAt).getTime() > referenceNow.getTime(),
      )
      .map((item) => ({ ...item }));
  dependencies.reminders.updateNotificationIds = async (id, ids) => {
    const current = store.get(id);
    if (!current) return null;
    const updated = { ...current, ...ids };
    store.set(id, updated);
    events.push(
      `update-ids:${id}:${ids.previousNotificationId ?? 'null'}:${ids.targetNotificationId ?? 'null'}`,
    );
    return { ...updated };
  };
  dependencies.reminders.updateTargetSchedule = async (id, update) => {
    const current = store.get(id);
    if (!current) return null;
    const updated = { ...current, ...update };
    store.set(id, updated);
    events.push(`update-target:${id}:${update.targetNotificationId ?? 'null'}`);
    return { ...updated };
  };
  dependencies.reminders.updatePreviousSchedule = async (id, update) => {
    const current = store.get(id);
    if (!current) return null;
    const updated = { ...current, ...update };
    store.set(id, updated);
    events.push(`update-previous:${id}:${update.previousNotificationId ?? 'null'}`);
    return { ...updated };
  };
  dependencies.reminders.deleteMany = async () => {
    events.push('delete-many');
  };
  dependencies.notifications.cancelOne = async (notificationId) => {
    events.push(`cancel-one:${notificationId ?? 'null'}`);
    if (notificationId === 'prev-b' || notificationId === 'target-b') {
      throw new Error(`cancel failed: ${notificationId}`);
    }
  };
  dependencies.notifications.cancel = async (candidate) => {
    const ids = [candidate.previousNotificationId, candidate.targetNotificationId].filter(
      (id): id is string => Boolean(id),
    );
    await Promise.all(ids.map((id) => dependencies.notifications.cancelOne(id)));
  };
  dependencies.notifications.scheduleTarget = async (candidate, options) => {
    events.push(`schedule-target:${candidate.id}:${options.permissionMode ?? 'undefined'}`);
    if (!permissionGranted) {
      return {
        status: 'not-scheduled',
        reason: 'notification-permission-denied',
        notificationId: null,
      };
    }
    nextScheduledId += 1;
    return { status: 'scheduled', notificationId: `recovered-target-${nextScheduledId}` };
  };
  dependencies.notifications.schedulePrevious = async (candidate, options) => {
    events.push(`schedule-previous:${candidate.id}:${options.permissionMode ?? 'undefined'}`);
    if (!permissionGranted) {
      return {
        status: 'not-scheduled',
        reason: 'notification-permission-denied',
        notificationId: null,
      };
    }
    nextScheduledId += 1;
    return { status: 'scheduled', notificationId: `recovered-prev-${nextScheduledId}` };
  };

  const useCases = createReminderUseCases(dependencies);

  await assert.rejects(
    useCases.deleteMany(['reminder-a', 'reminder-past-prev', 'reminder-expired', 'reminder-b']),
    /cancel failed/,
  );

  assert.equal(events.includes('delete-many'), false);
  assert.equal(events.includes('widget'), false);
  assert.equal(store.size, 4);
  assert.equal(store.get('reminder-a')?.previousNotificationId, null);
  assert.equal(store.get('reminder-a')?.targetNotificationId, null);
  assert.equal(store.get('reminder-past-prev')?.previousNotificationId, null);
  assert.equal(store.get('reminder-past-prev')?.targetNotificationId, null);
  assert.equal(store.get('reminder-expired')?.previousNotificationId, null);
  assert.equal(store.get('reminder-expired')?.targetNotificationId, null);
  assert.equal(store.get('reminder-b')?.previousNotificationId, 'prev-b');
  assert.equal(store.get('reminder-b')?.targetNotificationId, 'target-b');

  events.length = 0;
  const deniedRetry = await useCases.retryPendingNotifications(now);
  assert.deepEqual(deniedRetry, { scheduled: 0, remaining: 3 });
  assert.deepEqual(events, [
    'schedule-target:reminder-a:check-only',
    'schedule-previous:reminder-a:check-only',
    'schedule-target:reminder-past-prev:check-only',
  ]);

  events.length = 0;
  permissionGranted = true;
  const recoveredRetry = await useCases.retryPendingNotifications(now);
  assert.deepEqual(recoveredRetry, { scheduled: 3, remaining: 0 });
  assert.deepEqual(events, [
    'schedule-target:reminder-a:check-only',
    'update-target:reminder-a:recovered-target-1',
    'schedule-previous:reminder-a:check-only',
    'update-previous:reminder-a:recovered-prev-2',
    'schedule-target:reminder-past-prev:check-only',
    'update-target:reminder-past-prev:recovered-target-3',
  ]);
  assert.equal(store.get('reminder-a')?.targetNotificationId, 'recovered-target-1');
  assert.equal(store.get('reminder-a')?.previousNotificationId, 'recovered-prev-2');
  assert.equal(store.get('reminder-past-prev')?.targetNotificationId, 'recovered-target-3');
  assert.equal(store.get('reminder-past-prev')?.previousNotificationId, null);
  assert.equal(store.get('reminder-b')?.previousNotificationId, 'prev-b');
  assert.equal(store.get('reminder-b')?.targetNotificationId, 'target-b');
  assert.equal(store.get('reminder-expired')?.previousNotificationId, null);
  assert.equal(store.get('reminder-expired')?.targetNotificationId, null);

  events.length = 0;
  assert.deepEqual(await useCases.retryPendingNotifications(now), { scheduled: 0, remaining: 0 });
  assert.deepEqual(events, []);
});

test('deleteMany clears only previousNotificationId when previous cancels and target fails, recovering only future previous notification', async () => {
  const events: string[] = [];
  const dependencies = makeDependencies(events);
  const now = new Date(2030, 0, 2, 21, 0, 0);
  const store = new Map<string, Reminder>([
    [
      'reminder-future-prev',
      {
        ...reminder,
        id: 'reminder-future-prev',
        targetAt: new Date(2030, 0, 4, 8, 0, 0).toISOString(),
        previousNotifyAt: new Date(2030, 0, 3, 20, 0, 0).toISOString(),
        targetNotifyAt: new Date(2030, 0, 4, 8, 0, 0).toISOString(),
        expiresAt: new Date(2030, 0, 4, 8, 0, 0).toISOString(),
        previousNotificationId: 'prev-future',
        targetNotificationId: 'target-keep-1',
      },
    ],
    [
      'reminder-expired-prev',
      {
        ...reminder,
        id: 'reminder-expired-prev',
        targetAt: new Date(2030, 0, 3, 8, 0, 0).toISOString(),
        previousNotifyAt: new Date(2030, 0, 2, 20, 0, 0).toISOString(),
        targetNotifyAt: new Date(2030, 0, 3, 8, 0, 0).toISOString(),
        expiresAt: new Date(2030, 0, 3, 8, 0, 0).toISOString(),
        previousNotificationId: 'prev-expired',
        targetNotificationId: 'target-keep-2',
      },
    ],
  ]);

  dependencies.reminders.getById = async (id) => {
    const found = store.get(id);
    return found ? { ...found } : null;
  };
  dependencies.reminders.listActive = async (referenceNow = now) =>
    [...store.values()]
      .filter(
        (item) =>
          item.status === 'active' && new Date(item.expiresAt).getTime() > referenceNow.getTime(),
      )
      .map((item) => ({ ...item }));
  dependencies.reminders.updateNotificationIds = async (id, ids) => {
    const current = store.get(id);
    if (!current) return null;
    const updated = { ...current, ...ids };
    store.set(id, updated);
    return { ...updated };
  };
  dependencies.reminders.updatePreviousSchedule = async (id, update) => {
    const current = store.get(id);
    if (!current) return null;
    const updated = { ...current, ...update };
    store.set(id, updated);
    events.push(`update-previous:${id}:${update.previousNotificationId ?? 'null'}`);
    return { ...updated };
  };
  dependencies.reminders.deleteMany = async () => {
    events.push('delete-many');
  };
  dependencies.notifications.cancelOne = async (notificationId) => {
    if (notificationId === 'target-keep-1' || notificationId === 'target-keep-2') {
      throw new Error(`target cancel failed: ${notificationId}`);
    }
  };
  dependencies.notifications.cancel = async (candidate) => {
    const ids = [candidate.previousNotificationId, candidate.targetNotificationId].filter(
      (id): id is string => Boolean(id),
    );
    await Promise.all(ids.map((id) => dependencies.notifications.cancelOne(id)));
  };
  dependencies.notifications.scheduleTarget = async (candidate) => {
    events.push(`schedule-target:${candidate.id}`);
    return { status: 'scheduled', notificationId: 'dup-target' };
  };
  dependencies.notifications.schedulePrevious = async (candidate, options) => {
    events.push(`schedule-previous:${candidate.id}:${options.permissionMode ?? 'undefined'}`);
    return { status: 'scheduled', notificationId: 'recovered-prev' };
  };

  const useCases = createReminderUseCases(dependencies);
  await assert.rejects(
    useCases.deleteMany(['reminder-future-prev', 'reminder-expired-prev']),
    /target cancel failed/,
  );

  assert.equal(events.includes('delete-many'), false);
  assert.equal(events.includes('widget'), false);
  assert.equal(store.get('reminder-future-prev')?.previousNotificationId, null);
  assert.equal(store.get('reminder-future-prev')?.targetNotificationId, 'target-keep-1');
  assert.equal(store.get('reminder-expired-prev')?.previousNotificationId, null);
  assert.equal(store.get('reminder-expired-prev')?.targetNotificationId, 'target-keep-2');

  const retryResult = await useCases.retryPendingNotifications(now);
  assert.deepEqual(retryResult, { scheduled: 1, remaining: 0 });
  assert.deepEqual(events, [
    'schedule-previous:reminder-future-prev:check-only',
    'update-previous:reminder-future-prev:recovered-prev',
  ]);
  assert.equal(store.get('reminder-future-prev')?.previousNotificationId, 'recovered-prev');
  assert.equal(store.get('reminder-future-prev')?.targetNotificationId, 'target-keep-1');
  assert.equal(store.get('reminder-expired-prev')?.previousNotificationId, null);
  assert.equal(store.get('reminder-expired-prev')?.targetNotificationId, 'target-keep-2');
});

test('deleteMany clears only targetNotificationId when target cancels and previous fails, recovering only future target notification', async () => {
  const events: string[] = [];
  const dependencies = makeDependencies(events);
  const now = new Date(2030, 0, 2, 10, 0, 0);
  const store = new Map<string, Reminder>([
    [
      'reminder-future-target',
      {
        ...reminder,
        id: 'reminder-future-target',
        targetAt: new Date(2030, 0, 4, 8, 0, 0).toISOString(),
        previousNotifyAt: new Date(2030, 0, 3, 20, 0, 0).toISOString(),
        targetNotifyAt: new Date(2030, 0, 4, 8, 0, 0).toISOString(),
        expiresAt: new Date(2030, 0, 4, 8, 0, 0).toISOString(),
        previousNotificationId: 'prev-keep-1',
        targetNotificationId: 'target-future',
      },
    ],
    [
      'reminder-expired-target',
      {
        ...reminder,
        id: 'reminder-expired-target',
        allDay: true,
        targetAt: new Date(2030, 0, 2, 0, 0, 0).toISOString(),
        previousNotifyAt: new Date(2030, 0, 1, 20, 0, 0).toISOString(),
        targetNotifyAt: new Date(2030, 0, 2, 9, 0, 0).toISOString(),
        expiresAt: new Date(2030, 0, 2, 23, 59, 59, 999).toISOString(),
        previousNotificationId: 'prev-keep-2',
        targetNotificationId: 'target-expired',
      },
    ],
  ]);

  dependencies.reminders.getById = async (id) => {
    const found = store.get(id);
    return found ? { ...found } : null;
  };
  dependencies.reminders.listActive = async (referenceNow = now) =>
    [...store.values()]
      .filter(
        (item) =>
          item.status === 'active' && new Date(item.expiresAt).getTime() > referenceNow.getTime(),
      )
      .map((item) => ({ ...item }));
  dependencies.reminders.updateNotificationIds = async (id, ids) => {
    const current = store.get(id);
    if (!current) return null;
    const updated = { ...current, ...ids };
    store.set(id, updated);
    return { ...updated };
  };
  dependencies.reminders.updateTargetSchedule = async (id, update) => {
    const current = store.get(id);
    if (!current) return null;
    const updated = { ...current, ...update };
    store.set(id, updated);
    events.push(`update-target:${id}:${update.targetNotificationId ?? 'null'}`);
    return { ...updated };
  };
  dependencies.reminders.deleteMany = async () => {
    events.push('delete-many');
  };
  dependencies.notifications.cancelOne = async (notificationId) => {
    if (notificationId === 'prev-keep-1' || notificationId === 'prev-keep-2') {
      throw new Error(`previous cancel failed: ${notificationId}`);
    }
  };
  dependencies.notifications.cancel = async (candidate) => {
    const ids = [candidate.previousNotificationId, candidate.targetNotificationId].filter(
      (id): id is string => Boolean(id),
    );
    await Promise.all(ids.map((id) => dependencies.notifications.cancelOne(id)));
  };
  dependencies.notifications.scheduleTarget = async (candidate, options) => {
    events.push(`schedule-target:${candidate.id}:${options.permissionMode ?? 'undefined'}`);
    return { status: 'scheduled', notificationId: 'recovered-target' };
  };
  dependencies.notifications.schedulePrevious = async (candidate) => {
    events.push(`schedule-previous:${candidate.id}`);
    return { status: 'scheduled', notificationId: 'dup-prev' };
  };

  const useCases = createReminderUseCases(dependencies);
  await assert.rejects(
    useCases.deleteMany(['reminder-future-target', 'reminder-expired-target']),
    /previous cancel failed/,
  );

  assert.equal(events.includes('delete-many'), false);
  assert.equal(events.includes('widget'), false);
  assert.equal(store.get('reminder-future-target')?.previousNotificationId, 'prev-keep-1');
  assert.equal(store.get('reminder-future-target')?.targetNotificationId, null);
  assert.equal(store.get('reminder-expired-target')?.previousNotificationId, 'prev-keep-2');
  assert.equal(store.get('reminder-expired-target')?.targetNotificationId, null);

  const retryResult = await useCases.retryPendingNotifications(now);
  assert.deepEqual(retryResult, { scheduled: 1, remaining: 0 });
  assert.deepEqual(events, [
    'schedule-target:reminder-future-target:check-only',
    'update-target:reminder-future-target:recovered-target',
  ]);
  assert.equal(store.get('reminder-future-target')?.previousNotificationId, 'prev-keep-1');
  assert.equal(store.get('reminder-future-target')?.targetNotificationId, 'recovered-target');
  assert.equal(store.get('reminder-expired-target')?.previousNotificationId, 'prev-keep-2');
  assert.equal(store.get('reminder-expired-target')?.targetNotificationId, null);
});

test('title update returns persisted update when replacement scheduling fails', async () => {
  const events: string[] = [];
  const dependencies = makeDependencies(events);
  dependencies.notifications.schedule = async () => {
    events.push('schedule');
    throw new Error('schedule failed');
  };

  const result = await createReminderUseCases(dependencies).updateTitle(
    reminder.id,
    ' New title ',
    { now: new Date('2026-07-12T09:00:00') },
  );
  assert.equal(result?.title, 'New title');
  assert.deepEqual(events, ['update-title', 'schedule', 'widget']);
});

test('title update clears old notification ids and retries after replacement scheduling fails', async () => {
  const events: string[] = [];
  const dependencies = makeDependencies(events);
  let current: Reminder = {
    ...reminder,
    previousNotificationId: 'old-previous',
    targetNotificationId: 'old-target',
  };
  dependencies.reminders.getById = async () => current;
  dependencies.reminders.updateTitle = async (_id, title) => {
    events.push('update-title');
    current = { ...current, title };
    return current;
  };
  dependencies.reminders.updateNotificationIds = async (_id, ids) => {
    events.push(
      `notification-ids:${ids.previousNotificationId ?? 'null'}:${ids.targetNotificationId ?? 'null'}`,
    );
    current = { ...current, ...ids };
    return current;
  };
  dependencies.reminders.updateTargetSchedule = async (_id, update) => {
    current = { ...current, ...update };
    return current;
  };
  dependencies.reminders.updatePreviousSchedule = async (_id, update) => {
    current = { ...current, ...update };
    return current;
  };
  dependencies.notifications.schedule = async () => {
    events.push('schedule-failed');
    throw new Error('schedule failed');
  };
  dependencies.notifications.scheduleTarget = async () => ({
    status: 'scheduled',
    notificationId: 'new-target',
  });
  dependencies.notifications.schedulePrevious = async () => ({
    status: 'scheduled',
    notificationId: 'new-previous',
  });

  const useCases = createReminderUseCases(dependencies);
  const updated = await useCases.updateTitle(reminder.id, 'New title', {
    now: new Date('2026-07-12T09:00:00'),
  });

  assert.equal(updated?.title, 'New title');
  assert.equal(updated?.previousNotificationId, null);
  assert.equal(updated?.targetNotificationId, null);
  assert.deepEqual(events, [
    'cancel-one:old-previous',
    'cancel-one:old-target',
    'notification-ids:null:null',
    'update-title',
    'schedule-failed',
    'widget',
  ]);

  events.length = 0;
  const retryResult = await useCases.retryPendingNotifications(new Date('2026-07-12T09:00:00'));

  assert.deepEqual(retryResult, { scheduled: 2, remaining: 0 });
  assert.equal(current.previousNotificationId, 'new-previous');
  assert.equal(current.targetNotificationId, 'new-target');
});

test('title update cleans up replacement notifications when notification id persistence fails', async () => {
  const events: string[] = [];
  const dependencies = makeDependencies(events);
  let current: Reminder = {
    ...reminder,
    previousNotificationId: 'old-previous',
    targetNotificationId: 'old-target',
  };
  dependencies.reminders.getById = async () => current;
  dependencies.reminders.updateTitle = async (_id, title) => {
    events.push('update-title');
    current = { ...current, title };
    return current;
  };
  dependencies.reminders.updateNotificationIds = async (_id, ids) => {
    events.push(
      `notification-ids:${ids.previousNotificationId ?? 'null'}:${ids.targetNotificationId ?? 'null'}`,
    );
    if (ids.previousNotificationId !== null || ids.targetNotificationId !== null) {
      throw new Error('database unavailable');
    }
    current = { ...current, ...ids };
    return current;
  };
  dependencies.notifications.schedule = async () => scheduledNotification;
  dependencies.notifications.cancel = async (candidate) => {
    events.push(
      `cancel:${candidate.previousNotificationId ?? 'null'}:${candidate.targetNotificationId ?? 'null'}`,
    );
  };

  const result = await createReminderUseCases(dependencies).updateTitle(reminder.id, 'New title', {
    now: new Date('2026-07-12T09:00:00'),
  });

  assert.equal(result?.title, 'New title');
  assert.equal(result?.previousNotificationId, null);
  assert.equal(result?.targetNotificationId, null);
  assert.deepEqual(events, [
    'cancel-one:old-previous',
    'cancel-one:old-target',
    'notification-ids:null:null',
    'update-title',
    'notification-ids:previous:target',
    'cancel:previous:target',
    'widget',
  ]);
});

test('title update schedules replacement notifications with check-only permission mode', async () => {
  const events: string[] = [];
  const dependencies = makeDependencies(events);
  let current: Reminder = {
    ...reminder,
    previousNotificationId: 'old-previous',
    targetNotificationId: 'old-target',
  };
  dependencies.reminders.getById = async () => current;
  dependencies.reminders.updateTitle = async (_id, title) => {
    events.push('update-title');
    current = { ...current, title };
    return current;
  };
  dependencies.reminders.updateNotificationIds = async (_id, ids) => {
    events.push('notification-ids');
    current = { ...current, ...ids };
    return current;
  };
  dependencies.notifications.schedule = async (_candidate, options) => {
    events.push(`schedule:${options.permissionMode ?? 'undefined'}`);
    return scheduledNotification;
  };

  const result = await createReminderUseCases(dependencies).updateTitle(reminder.id, 'New title', {
    now: new Date('2026-07-12T09:00:00'),
  });

  assert.equal(result?.title, 'New title');
  assert.equal(result?.previousNotificationId, 'previous');
  assert.equal(result?.targetNotificationId, 'target');
  assert.deepEqual(events, [
    'cancel-one:old-previous',
    'cancel-one:old-target',
    'notification-ids',
    'update-title',
    'schedule:check-only',
    'notification-ids',
    'widget',
  ]);
});

test('title update clears old notification ids when check-only notification scheduling is denied', async () => {
  const events: string[] = [];
  const dependencies = makeDependencies(events);
  let current: Reminder = {
    ...reminder,
    previousNotificationId: 'old-previous',
    targetNotificationId: 'old-target',
  };
  dependencies.reminders.getById = async () => current;
  dependencies.reminders.updateTitle = async (_id, title) => {
    events.push('update-title');
    current = { ...current, title };
    return current;
  };
  dependencies.reminders.updateNotificationIds = async (_id, ids) => {
    events.push(
      `notification-ids:${ids.previousNotificationId ?? 'null'}:${ids.targetNotificationId ?? 'null'}`,
    );
    current = { ...current, ...ids };
    return current;
  };
  dependencies.notifications.schedule = async (_candidate, options) => {
    events.push(`schedule:${options.permissionMode ?? 'undefined'}`);
    return notScheduledNotification('notification-permission-denied');
  };

  const result = await createReminderUseCases(dependencies).updateTitle(reminder.id, 'New title', {
    now: new Date('2026-07-12T09:00:00'),
  });

  assert.equal(result?.title, 'New title');
  assert.equal(result?.previousNotificationId, null);
  assert.equal(result?.targetNotificationId, null);
  assert.deepEqual(events, [
    'cancel-one:old-previous',
    'cancel-one:old-target',
    'notification-ids:null:null',
    'update-title',
    'schedule:check-only',
    'widget',
  ]);
});

test('title update skips notification scheduling for expired reminders while cancelling old notifications and clearing ids', async () => {
  const cases: { name: string; initial: Reminder; now?: Date }[] = [
    {
      name: 'status expired with explicit now before expiresAt',
      initial: {
        ...reminder,
        status: 'expired',
        previousNotificationId: 'old-previous',
        targetNotificationId: 'old-target',
      },
      now: new Date('2026-07-12T09:00:00'),
    },
    {
      name: 'status expired with default now (2-argument call)',
      initial: {
        ...reminder,
        status: 'expired',
        expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
        previousNotificationId: 'old-previous',
        targetNotificationId: 'old-target',
      },
    },
    {
      name: 'active status past expiresAt',
      initial: {
        ...reminder,
        status: 'active',
        previousNotificationId: 'old-previous',
        targetNotificationId: 'old-target',
      },
      now: new Date('2026-07-15T00:00:00'),
    },
  ];

  for (const testCase of cases) {
    const events: string[] = [];
    const dependencies = makeDependencies(events);
    let current: Reminder = testCase.initial;
    dependencies.reminders.getById = async () => current;
    dependencies.reminders.updateTitle = async (_id, title) => {
      events.push('update-title');
      current = { ...current, title };
      return current;
    };
    dependencies.reminders.updateNotificationIds = async (_id, ids) => {
      events.push(
        `notification-ids:${ids.previousNotificationId ?? 'null'}:${ids.targetNotificationId ?? 'null'}`,
      );
      current = { ...current, ...ids };
      return current;
    };
    let scheduleCalls = 0;
    dependencies.notifications.schedule = async () => {
      scheduleCalls += 1;
      events.push('schedule');
      return scheduledNotification;
    };

    const useCases = createReminderUseCases(dependencies);
    const result = testCase.now
      ? await useCases.updateTitle(current.id, 'Updated expired title', { now: testCase.now })
      : await useCases.updateTitle(current.id, 'Updated expired title');

    assert.equal(scheduleCalls, 0, testCase.name);
    assert.equal(result?.title, 'Updated expired title', testCase.name);
    assert.equal(result?.previousNotificationId, null, testCase.name);
    assert.equal(result?.targetNotificationId, null, testCase.name);
    assert.deepEqual(
      events,
      [
        'cancel-one:old-previous',
        'cancel-one:old-target',
        'notification-ids:null:null',
        'update-title',
        'widget',
      ],
      testCase.name,
    );
  }
});

test('title update retains the old title and live notification on partial cancellation', async () => {
  const now = new Date(2026, 11, 2, 9);
  const targetAt = new Date(2026, 11, 4, 10).toISOString();
  const previousNotifyAt = new Date(2026, 11, 3, 20).toISOString();

  for (const failedSlot of ['target', 'previous'] as const) {
    const failedId = failedSlot === 'target' ? 'old-target' : 'old-previous';
    const cancelledSlot = failedSlot === 'target' ? 'previous' : 'target';
    const recoveredId = `recovered-${cancelledSlot}`;
    const cancellationError = new Error(`${failedSlot} cancellation failed`);

    for (const failIdWrite of [false, true]) {
      const label = `${failedSlot} fail (failIdWrite=${String(failIdWrite)})`;
      const events: string[] = [];
      const dependencies = makeDependencies(events);
      await dependencies.reminders.insert({
        ...reminder,
        title: '旧題',
        targetAt,
        targetNotifyAt: targetAt,
        expiresAt: targetAt,
        previousNotifyAt,
      });
      await dependencies.reminders.updateNotificationIds(reminder.id, {
        previousNotificationId: 'old-previous',
        targetNotificationId: 'old-target',
      });
      const scheduled = new Map<string, { slot: 'previous' | 'target'; title: string }>([
        ['old-previous', { slot: 'previous', title: '旧題' }],
        ['old-target', { slot: 'target', title: '旧題' }],
      ]);
      let rejectFailedSlotCancellation = true;
      dependencies.notifications.cancelOne = async (id) => {
        if (id === failedId && rejectFailedSlotCancellation) throw cancellationError;
        if (id) scheduled.delete(id);
      };
      dependencies.notifications.cancel = async (candidate) => {
        const outcomes = await Promise.allSettled([
          dependencies.notifications.cancelOne(candidate.previousNotificationId),
          dependencies.notifications.cancelOne(candidate.targetNotificationId),
        ]);
        for (const outcome of outcomes) {
          if (outcome.status === 'rejected') throw outcome.reason;
        }
      };
      dependencies.notifications.getScheduledNotificationIds = async () =>
        new Set(scheduled.keys());
      dependencies.notifications.schedulePrevious = async (candidate) => {
        assert.equal(candidate.title, '旧題', label);
        events.push('schedule-old-previous');
        scheduled.set('recovered-previous', { slot: 'previous', title: candidate.title });
        return { status: 'scheduled', notificationId: 'recovered-previous' };
      };
      dependencies.notifications.scheduleTarget = async (candidate) => {
        assert.equal(candidate.title, '旧題', label);
        events.push('schedule-old-target');
        scheduled.set('recovered-target', { slot: 'target', title: candidate.title });
        return { status: 'scheduled', notificationId: 'recovered-target' };
      };
      dependencies.notifications.schedule = async (candidate, options) => {
        assert.equal(candidate.title, '新題', label);
        assert.equal(options.permissionMode, 'check-only', label);
        events.push('schedule-new');
        scheduled.set('new-previous', { slot: 'previous', title: candidate.title });
        scheduled.set('new-target', { slot: 'target', title: candidate.title });
        return {
          status: 'scheduled',
          ids: { previousNotificationId: 'new-previous', targetNotificationId: 'new-target' },
        };
      };

      const widgetTitles: (string | undefined)[] = [];
      dependencies.widget.sync = async () => {
        widgetTitles.push((await dependencies.reminders.getById(reminder.id))?.title);
      };

      const updateIds = dependencies.reminders.updateNotificationIds;
      if (failIdWrite) {
        dependencies.reminders.updateNotificationIds = async () => {
          throw new Error('database unavailable');
        };
      }
      const useCases = createReminderUseCases(dependencies);
      events.length = 0;

      await assert.rejects(useCases.updateTitle(reminder.id, '新題', { now }), {
        message: failIdWrite ? 'database unavailable' : cancellationError.message,
      });

      const retained = await dependencies.reminders.getById(reminder.id);
      assert.equal(retained?.title, '旧題', label);
      if (failedSlot === 'target') {
        assert.equal(retained?.targetNotificationId, 'old-target', label);
        assert.equal(retained?.previousNotificationId, failIdWrite ? 'old-previous' : null, label);
      } else {
        assert.equal(retained?.previousNotificationId, 'old-previous', label);
        assert.equal(retained?.targetNotificationId, failIdWrite ? 'old-target' : null, label);
      }
      assert.deepEqual(
        scheduled,
        new Map([[failedId, { slot: failedSlot, title: '旧題' }]]),
        label,
      );
      assert.deepEqual(
        events,
        failIdWrite ? [`schedule-old-${cancelledSlot}`] : ['notification-ids'],
        label,
      );
      assert.deepEqual(widgetTitles, [], label);

      dependencies.reminders.updateNotificationIds = updateIds;
      events.length = 0;
      await useCases.retryPendingNotifications(now);
      assert.deepEqual(
        scheduled,
        new Map([
          [failedId, { slot: failedSlot, title: '旧題' }],
          [recoveredId, { slot: cancelledSlot, title: '旧題' }],
        ]),
        label,
      );
      assert.equal(
        events.filter((event) => event === `schedule-old-${cancelledSlot}`).length,
        1,
        label,
      );
      assert.equal(events.includes(`schedule-old-${failedSlot}`), false, label);

      rejectFailedSlotCancellation = false;
      const result = await useCases.updateTitle(reminder.id, '新題', { now });
      assert.equal(result?.title, '新題', label);
      assert.equal(result?.previousNotificationId, 'new-previous', label);
      assert.equal(result?.targetNotificationId, 'new-target', label);
      assert.deepEqual(await dependencies.reminders.getById(reminder.id), result, label);
      assert.deepEqual(
        scheduled,
        new Map([
          ['new-previous', { slot: 'previous', title: '新題' }],
          ['new-target', { slot: 'target', title: '新題' }],
        ]),
        label,
      );
      assert.equal(events.filter((event) => event === 'schedule-new').length, 1, label);
      assert.deepEqual(widgetTitles, ['新題'], label);
    }
  }
});

test('title update with single target notification avoids duplicates when cancellation fails and recovers on retry', async () => {
  const now = new Date(2026, 11, 2, 9);
  const targetAt = new Date(2026, 11, 4, 10).toISOString();
  const events: string[] = [];
  const dependencies = makeDependencies(events);
  await dependencies.reminders.insert({
    ...reminder,
    title: '旧題',
    targetAt,
    targetNotifyAt: targetAt,
    expiresAt: targetAt,
    previousNotifyAt: new Date(2026, 11, 1, 20).toISOString(),
  });
  await dependencies.reminders.updateNotificationIds(reminder.id, {
    previousNotificationId: null,
    targetNotificationId: 'old-target',
  });

  const scheduled = new Map<string, string>([['old-target', '旧題']]);
  let rejectCancellation = true;
  dependencies.notifications.cancelOne = async (id) => {
    if (id === 'old-target' && rejectCancellation) {
      throw new Error('target cancellation rejected');
    }
    if (id) scheduled.delete(id);
  };
  dependencies.notifications.cancel = async (candidate) => {
    const outcomes = await Promise.allSettled([
      dependencies.notifications.cancelOne(candidate.previousNotificationId),
      dependencies.notifications.cancelOne(candidate.targetNotificationId),
    ]);
    for (const outcome of outcomes) {
      if (outcome.status === 'rejected') throw outcome.reason;
    }
  };
  dependencies.notifications.schedule = async (candidate, options) => {
    assert.equal(options.permissionMode, 'check-only');
    events.push(`schedule:${candidate.title}`);
    scheduled.set('new-target', candidate.title);
    return {
      status: 'scheduled',
      ids: { previousNotificationId: null, targetNotificationId: 'new-target' },
    };
  };
  const widgetTitles: (string | undefined)[] = [];
  dependencies.widget.sync = async () => {
    widgetTitles.push((await dependencies.reminders.getById(reminder.id))?.title);
  };

  const useCases = createReminderUseCases(dependencies);
  events.length = 0;

  await assert.rejects(useCases.updateTitle(reminder.id, '新題', { now }), {
    message: 'target cancellation rejected',
  });

  const retained = await dependencies.reminders.getById(reminder.id);
  assert.equal(retained?.title, '旧題');
  assert.equal(retained?.previousNotificationId, null);
  assert.equal(retained?.targetNotificationId, 'old-target');
  assert.deepEqual(scheduled, new Map([['old-target', '旧題']]));
  assert.deepEqual(events, []);
  assert.deepEqual(widgetTitles, []);

  rejectCancellation = false;
  const updated = await useCases.updateTitle(reminder.id, '新題', { now });
  assert.equal(updated?.title, '新題');
  assert.equal(updated?.previousNotificationId, null);
  assert.equal(updated?.targetNotificationId, 'new-target');
  assert.deepEqual(scheduled, new Map([['new-target', '新題']]));
  assert.deepEqual(events, [
    'notification-ids',
    'update-title',
    'schedule:新題',
    'notification-ids',
  ]);
  assert.deepEqual(widgetTitles, ['新題']);

  events.length = 0;
  const unchanged = await useCases.updateTitle(reminder.id, '  新題  ', { now });
  assert.deepEqual(unchanged, updated);
  assert.deepEqual(events, []);
  assert.deepEqual(widgetTitles, ['新題']);
});

test('title update restores old notifications immediately when saving the new title fails', async () => {
  const now = new Date(2026, 11, 2, 9);
  const targetAt = new Date(2026, 11, 4, 10).toISOString();
  const previousNotifyAt = new Date(2026, 11, 3, 20).toISOString();
  const events: string[] = [];
  const dependencies = makeDependencies(events);
  await dependencies.reminders.insert({
    ...reminder,
    title: '旧題',
    targetAt,
    targetNotifyAt: targetAt,
    expiresAt: targetAt,
    previousNotifyAt,
  });
  await dependencies.reminders.updateNotificationIds(reminder.id, {
    previousNotificationId: 'old-previous',
    targetNotificationId: 'old-target',
  });

  const scheduled = new Map<string, { slot: 'previous' | 'target'; title: string }>([
    ['old-previous', { slot: 'previous', title: '旧題' }],
    ['old-target', { slot: 'target', title: '旧題' }],
  ]);
  const saveError = new Error('SQLITE_BUSY');
  let failSave = true;
  const originalUpdateTitle = dependencies.reminders.updateTitle;
  dependencies.reminders.updateTitle = async (id, title) => {
    if (failSave) throw saveError;
    return originalUpdateTitle(id, title);
  };
  dependencies.notifications.cancelOne = async (id) => {
    events.push(`cancel-one:${id ?? 'null'}`);
    if (id) scheduled.delete(id);
  };
  dependencies.notifications.getScheduledNotificationIds = async () => new Set(scheduled.keys());
  let scheduleCount = 0;
  const scheduleCalls: { title: string; permissionMode: string | undefined }[] = [];
  dependencies.notifications.schedule = async (candidate, options) => {
    scheduleCalls.push({ title: candidate.title, permissionMode: options.permissionMode });
    scheduleCount += 1;
    const prefix = scheduleCount === 1 ? 'restored' : 'new';
    events.push(`schedule:${prefix}:${candidate.title}`);
    scheduled.set(`${prefix}-previous`, { slot: 'previous', title: candidate.title });
    scheduled.set(`${prefix}-target`, { slot: 'target', title: candidate.title });
    return {
      status: 'scheduled',
      ids: {
        previousNotificationId: `${prefix}-previous`,
        targetNotificationId: `${prefix}-target`,
      },
    };
  };
  const widgetTitles: (string | undefined)[] = [];
  dependencies.widget.sync = async () => {
    widgetTitles.push((await dependencies.reminders.getById(reminder.id))?.title);
  };

  const useCases = createReminderUseCases(dependencies);
  events.length = 0;

  await assert.rejects(useCases.updateTitle(reminder.id, '新題', { now }), (error) => {
    assert.equal(error, saveError);
    return true;
  });

  assert.deepEqual(scheduleCalls, [{ title: '旧題', permissionMode: 'check-only' }]);
  const retained = await dependencies.reminders.getById(reminder.id);
  assert.equal(retained?.title, '旧題');
  assert.equal(retained?.previousNotificationId, 'restored-previous');
  assert.equal(retained?.targetNotificationId, 'restored-target');
  assert.deepEqual(
    scheduled,
    new Map([
      ['restored-previous', { slot: 'previous', title: '旧題' }],
      ['restored-target', { slot: 'target', title: '旧題' }],
    ]),
  );
  assert.deepEqual(events, [
    'cancel-one:old-previous',
    'cancel-one:old-target',
    'notification-ids',
    'schedule:restored:旧題',
    'notification-ids',
  ]);
  assert.deepEqual(widgetTitles, []);

  events.length = 0;
  assert.deepEqual(await useCases.retryPendingNotifications(now), { scheduled: 0, remaining: 0 });
  assert.deepEqual(events, []);

  failSave = false;
  const updated = await useCases.updateTitle(reminder.id, '新題', { now });
  assert.deepEqual(scheduleCalls, [
    { title: '旧題', permissionMode: 'check-only' },
    { title: '新題', permissionMode: 'check-only' },
  ]);
  assert.equal(updated?.title, '新題');
  assert.equal(updated?.previousNotificationId, 'new-previous');
  assert.equal(updated?.targetNotificationId, 'new-target');
  assert.deepEqual(
    scheduled,
    new Map([
      ['new-previous', { slot: 'previous', title: '新題' }],
      ['new-target', { slot: 'target', title: '新題' }],
    ]),
  );
  assert.deepEqual(widgetTitles, ['新題']);
});

test('title update preserves the original save error and leaves notifications recoverable when immediate restoration fails', async () => {
  const now = new Date(2026, 11, 2, 9);
  const targetAt = new Date(2026, 11, 4, 10).toISOString();
  const previousNotifyAt = new Date(2026, 11, 3, 20).toISOString();

  for (const failureMode of ['schedule-throws', 'persist-throws'] as const) {
    const events: string[] = [];
    const dependencies = makeDependencies(events);
    await dependencies.reminders.insert({
      ...reminder,
      title: '旧題',
      targetAt,
      targetNotifyAt: targetAt,
      expiresAt: targetAt,
      previousNotifyAt,
    });
    await dependencies.reminders.updateNotificationIds(reminder.id, {
      previousNotificationId: 'old-previous',
      targetNotificationId: 'old-target',
    });

    const scheduled = new Map<string, { slot: 'previous' | 'target'; title: string }>([
      ['old-previous', { slot: 'previous', title: '旧題' }],
      ['old-target', { slot: 'target', title: '旧題' }],
    ]);
    const saveError = new Error('SQLITE_BUSY');
    dependencies.reminders.updateTitle = async () => {
      throw saveError;
    };
    const originalUpdateIds = dependencies.reminders.updateNotificationIds;
    dependencies.reminders.updateNotificationIds = async (id, ids) => {
      if (
        failureMode === 'persist-throws' &&
        (ids.previousNotificationId !== null || ids.targetNotificationId !== null)
      ) {
        throw new Error('database still busy');
      }
      return originalUpdateIds(id, ids);
    };
    dependencies.notifications.cancelOne = async (id) => {
      events.push(`cancel-one:${id ?? 'null'}`);
      if (id) scheduled.delete(id);
    };
    dependencies.notifications.cancel = async (candidate) => {
      events.push(
        `cancel:${candidate.previousNotificationId ?? 'null'}:${candidate.targetNotificationId ?? 'null'}`,
      );
      if (candidate.previousNotificationId) scheduled.delete(candidate.previousNotificationId);
      if (candidate.targetNotificationId) scheduled.delete(candidate.targetNotificationId);
    };
    dependencies.notifications.getScheduledNotificationIds = async () => new Set(scheduled.keys());
    const scheduleCalls: { title: string; permissionMode: string | undefined }[] = [];
    dependencies.notifications.schedule = async (candidate, options) => {
      scheduleCalls.push({ title: candidate.title, permissionMode: options.permissionMode });
      events.push('schedule-restore');
      if (failureMode === 'schedule-throws') {
        throw new Error('os scheduling failed');
      }
      scheduled.set('restored-previous', { slot: 'previous', title: candidate.title });
      scheduled.set('restored-target', { slot: 'target', title: candidate.title });
      return {
        status: 'scheduled',
        ids: {
          previousNotificationId: 'restored-previous',
          targetNotificationId: 'restored-target',
        },
      };
    };
    const retryTargetTitles: string[] = [];
    const retryPreviousTitles: string[] = [];
    dependencies.notifications.scheduleTarget = async (candidate) => {
      retryTargetTitles.push(candidate.title);
      scheduled.set('retried-target', { slot: 'target', title: candidate.title });
      return { status: 'scheduled', notificationId: 'retried-target' };
    };
    dependencies.notifications.schedulePrevious = async (candidate) => {
      retryPreviousTitles.push(candidate.title);
      scheduled.set('retried-previous', { slot: 'previous', title: candidate.title });
      return { status: 'scheduled', notificationId: 'retried-previous' };
    };
    const widgetTitles: (string | undefined)[] = [];
    dependencies.widget.sync = async () => {
      widgetTitles.push((await dependencies.reminders.getById(reminder.id))?.title);
    };

    const useCases = createReminderUseCases(dependencies);
    events.length = 0;

    await assert.rejects(useCases.updateTitle(reminder.id, '新題', { now }), (error) => {
      assert.equal(error, saveError, failureMode);
      return true;
    });

    assert.deepEqual(scheduleCalls, [{ title: '旧題', permissionMode: 'check-only' }], failureMode);
    const retained = await dependencies.reminders.getById(reminder.id);
    assert.equal(retained?.title, '旧題', failureMode);
    assert.equal(retained?.previousNotificationId, null, failureMode);
    assert.equal(retained?.targetNotificationId, null, failureMode);
    assert.deepEqual(scheduled, new Map(), failureMode);
    assert.deepEqual(widgetTitles, [], failureMode);
    if (failureMode === 'persist-throws') {
      assert.equal(events.includes('cancel:restored-previous:restored-target'), true, failureMode);
    }

    const recovered = await useCases.retryPendingNotifications(now);
    assert.deepEqual(recovered, { scheduled: 2, remaining: 0 }, failureMode);
    assert.deepEqual(retryTargetTitles, ['旧題'], failureMode);
    assert.deepEqual(retryPreviousTitles, ['旧題'], failureMode);
    const afterRetry = await dependencies.reminders.getById(reminder.id);
    assert.equal(afterRetry?.title, '旧題', failureMode);
    assert.equal(afterRetry?.previousNotificationId, 'retried-previous', failureMode);
    assert.equal(afterRetry?.targetNotificationId, 'retried-target', failureMode);
    assert.deepEqual(
      scheduled,
      new Map([
        ['retried-target', { slot: 'target', title: '旧題' }],
        ['retried-previous', { slot: 'previous', title: '旧題' }],
      ]),
      failureMode,
    );
  }
});

test('title update restores notifications with the persisted title when update commits before getById fails', async () => {
  const now = new Date(2026, 11, 2, 9);
  const targetAt = new Date(2026, 11, 4, 10).toISOString();
  const previousNotifyAt = new Date(2026, 11, 3, 20).toISOString();

  for (const failReloadGetById of [false, true]) {
    const label = `failReloadGetById=${String(failReloadGetById)}`;
    const events: string[] = [];
    const dependencies = makeDependencies(events);
    await dependencies.reminders.insert({
      ...reminder,
      title: '旧題',
      targetAt,
      targetNotifyAt: targetAt,
      expiresAt: targetAt,
      previousNotifyAt,
    });
    await dependencies.reminders.updateNotificationIds(reminder.id, {
      previousNotificationId: 'old-previous',
      targetNotificationId: 'old-target',
    });

    const scheduled = new Map<string, { slot: 'previous' | 'target'; title: string }>([
      ['old-previous', { slot: 'previous', title: '旧題' }],
      ['old-target', { slot: 'target', title: '旧題' }],
    ]);
    const readAfterWriteError = new Error('getById failed after title commit');
    const originalUpdateTitle = dependencies.reminders.updateTitle;
    const originalGetById = dependencies.reminders.getById;
    let shouldFailNextGetById = false;

    dependencies.reminders.updateTitle = async (id, title) => {
      await originalUpdateTitle(id, title);
      if (failReloadGetById) {
        shouldFailNextGetById = true;
      }
      throw readAfterWriteError;
    };
    dependencies.reminders.getById = async (id) => {
      if (shouldFailNextGetById) {
        shouldFailNextGetById = false;
        throw new Error('database still locked on reload');
      }
      return originalGetById(id);
    };
    dependencies.notifications.cancelOne = async (id) => {
      if (id) scheduled.delete(id);
    };
    dependencies.notifications.getScheduledNotificationIds = async () => new Set(scheduled.keys());
    const scheduleCalls: { title: string; permissionMode: string | undefined }[] = [];
    dependencies.notifications.schedule = async (candidate, options) => {
      scheduleCalls.push({ title: candidate.title, permissionMode: options.permissionMode });
      scheduled.set('restored-previous', { slot: 'previous', title: candidate.title });
      scheduled.set('restored-target', { slot: 'target', title: candidate.title });
      return {
        status: 'scheduled',
        ids: {
          previousNotificationId: 'restored-previous',
          targetNotificationId: 'restored-target',
        },
      };
    };
    const retryTargetTitles: string[] = [];
    const retryPreviousTitles: string[] = [];
    dependencies.notifications.scheduleTarget = async (candidate) => {
      retryTargetTitles.push(candidate.title);
      scheduled.set('retried-target', { slot: 'target', title: candidate.title });
      return { status: 'scheduled', notificationId: 'retried-target' };
    };
    dependencies.notifications.schedulePrevious = async (candidate) => {
      retryPreviousTitles.push(candidate.title);
      scheduled.set('retried-previous', { slot: 'previous', title: candidate.title });
      return { status: 'scheduled', notificationId: 'retried-previous' };
    };
    const widgetTitles: (string | undefined)[] = [];
    dependencies.widget.sync = async () => {
      widgetTitles.push((await originalGetById(reminder.id))?.title);
    };

    const useCases = createReminderUseCases(dependencies);
    await assert.rejects(useCases.updateTitle(reminder.id, '新題', { now }), (error) => {
      assert.equal(error, readAfterWriteError, label);
      return true;
    });

    const persisted = await originalGetById(reminder.id);
    assert.equal(persisted?.title, '新題', label);

    if (failReloadGetById) {
      assert.deepEqual(scheduleCalls, [], label);
      assert.equal(persisted?.previousNotificationId, null, label);
      assert.equal(persisted?.targetNotificationId, null, label);
      assert.deepEqual(scheduled, new Map(), label);
      assert.deepEqual(widgetTitles, [], label);

      const recovered = await useCases.retryPendingNotifications(now);
      assert.deepEqual(recovered, { scheduled: 2, remaining: 0 }, label);
      assert.deepEqual(retryTargetTitles, ['新題'], label);
      assert.deepEqual(retryPreviousTitles, ['新題'], label);
      assert.deepEqual(
        scheduled,
        new Map([
          ['retried-target', { slot: 'target', title: '新題' }],
          ['retried-previous', { slot: 'previous', title: '新題' }],
        ]),
        label,
      );
    } else {
      assert.deepEqual(scheduleCalls, [{ title: '新題', permissionMode: 'check-only' }], label);
      assert.equal(persisted?.previousNotificationId, 'restored-previous', label);
      assert.equal(persisted?.targetNotificationId, 'restored-target', label);
      assert.deepEqual(
        scheduled,
        new Map([
          ['restored-previous', { slot: 'previous', title: '新題' }],
          ['restored-target', { slot: 'target', title: '新題' }],
        ]),
        label,
      );
      assert.deepEqual(widgetTitles, ['新題'], label);
      assert.deepEqual(await useCases.retryPendingNotifications(now), {
        scheduled: 0,
        remaining: 0,
      });
    }
  }
});

test('title update restores all cancelled future slots immediately when clearing notification ids in DB fails', async () => {
  const now = new Date(2026, 11, 2, 9);
  const targetAt = new Date(2026, 11, 4, 10).toISOString();
  const previousNotifyAt = new Date(2026, 11, 3, 20).toISOString();

  for (const persistAlsoFails of [false, true]) {
    const label = `persistAlsoFails=${String(persistAlsoFails)}`;
    const events: string[] = [];
    const dependencies = makeDependencies(events);
    await dependencies.reminders.insert({
      ...reminder,
      title: '旧題',
      targetAt,
      targetNotifyAt: targetAt,
      expiresAt: targetAt,
      previousNotifyAt,
    });
    await dependencies.reminders.updateNotificationIds(reminder.id, {
      previousNotificationId: 'old-previous',
      targetNotificationId: 'old-target',
    });

    const scheduled = new Map<string, { slot: 'previous' | 'target'; title: string }>([
      ['old-previous', { slot: 'previous', title: '旧題' }],
      ['old-target', { slot: 'target', title: '旧題' }],
    ]);
    const dbClearError = new Error('SQLITE_BUSY on clear');
    const originalUpdateIds = dependencies.reminders.updateNotificationIds;
    let clearFailedOnce = false;
    dependencies.reminders.updateNotificationIds = async (id, ids) => {
      if (
        !clearFailedOnce &&
        ids.previousNotificationId === null &&
        ids.targetNotificationId === null
      ) {
        clearFailedOnce = true;
        throw dbClearError;
      }
      if (persistAlsoFails) {
        throw new Error('SQLITE_BUSY on restore persist');
      }
      return originalUpdateIds(id, ids);
    };
    dependencies.notifications.cancelOne = async (id) => {
      if (id) scheduled.delete(id);
    };
    dependencies.notifications.getScheduledNotificationIds = async () => new Set(scheduled.keys());

    const targetCalls: { title: string; permissionMode: string | undefined }[] = [];
    const previousCalls: { title: string; permissionMode: string | undefined }[] = [];
    let targetSeq = 0;
    let previousSeq = 0;
    dependencies.notifications.scheduleTarget = async (candidate, options) => {
      targetCalls.push({ title: candidate.title, permissionMode: options.permissionMode });
      targetSeq += 1;
      const id = `restored-target-${targetSeq}`;
      scheduled.set(id, { slot: 'target', title: candidate.title });
      return { status: 'scheduled', notificationId: id };
    };
    dependencies.notifications.schedulePrevious = async (candidate, options) => {
      previousCalls.push({ title: candidate.title, permissionMode: options.permissionMode });
      previousSeq += 1;
      const id = `restored-previous-${previousSeq}`;
      scheduled.set(id, { slot: 'previous', title: candidate.title });
      return { status: 'scheduled', notificationId: id };
    };
    const widgetTitles: (string | undefined)[] = [];
    dependencies.widget.sync = async () => {
      widgetTitles.push((await dependencies.reminders.getById(reminder.id))?.title);
    };

    const useCases = createReminderUseCases(dependencies);
    await assert.rejects(useCases.updateTitle(reminder.id, '新題', { now }), (error) => {
      assert.equal(error, dbClearError, label);
      return true;
    });

    assert.deepEqual(targetCalls, [{ title: '旧題', permissionMode: 'check-only' }], label);
    assert.deepEqual(previousCalls, [{ title: '旧題', permissionMode: 'check-only' }], label);
    assert.deepEqual(widgetTitles, [], label);

    const retained = await dependencies.reminders.getById(reminder.id);
    assert.equal(retained?.title, '旧題', label);

    if (persistAlsoFails) {
      assert.equal(retained?.previousNotificationId, 'old-previous', label);
      assert.equal(retained?.targetNotificationId, 'old-target', label);
      assert.deepEqual(scheduled, new Map(), label);

      dependencies.reminders.updateNotificationIds = originalUpdateIds;
      const recovered = await useCases.retryPendingNotifications(now);
      assert.deepEqual(recovered, { scheduled: 2, remaining: 0 }, label);
      assert.deepEqual(
        scheduled,
        new Map([
          ['restored-target-2', { slot: 'target', title: '旧題' }],
          ['restored-previous-2', { slot: 'previous', title: '旧題' }],
        ]),
        label,
      );
    } else {
      assert.equal(retained?.previousNotificationId, 'restored-previous-1', label);
      assert.equal(retained?.targetNotificationId, 'restored-target-1', label);
      assert.deepEqual(
        scheduled,
        new Map([
          ['restored-target-1', { slot: 'target', title: '旧題' }],
          ['restored-previous-1', { slot: 'previous', title: '旧題' }],
        ]),
        label,
      );
      assert.deepEqual(await useCases.retryPendingNotifications(now), {
        scheduled: 0,
        remaining: 0,
      });
    }
  }
});

test('title update restores only the cancelled slot without duplicating the live slot when one cancellation fails and DB id clear fails', async () => {
  const now = new Date(2026, 11, 2, 9);
  const targetAt = new Date(2026, 11, 4, 10).toISOString();
  const previousNotifyAt = new Date(2026, 11, 3, 20).toISOString();

  for (const failedSlot of ['target', 'previous'] as const) {
    const failedId = failedSlot === 'target' ? 'old-target' : 'old-previous';
    const cancelledSlot = failedSlot === 'target' ? 'previous' : 'target';
    const events: string[] = [];
    const dependencies = makeDependencies(events);
    await dependencies.reminders.insert({
      ...reminder,
      title: '旧題',
      targetAt,
      targetNotifyAt: targetAt,
      expiresAt: targetAt,
      previousNotifyAt,
    });
    await dependencies.reminders.updateNotificationIds(reminder.id, {
      previousNotificationId: 'old-previous',
      targetNotificationId: 'old-target',
    });

    const scheduled = new Map<string, { slot: 'previous' | 'target'; title: string }>([
      ['old-previous', { slot: 'previous', title: '旧題' }],
      ['old-target', { slot: 'target', title: '旧題' }],
    ]);
    const dbClearError = new Error('SQLITE_BUSY on partial clear');
    const originalUpdateIds = dependencies.reminders.updateNotificationIds;
    let clearFailedOnce = false;
    dependencies.reminders.updateNotificationIds = async (id, ids) => {
      if (!clearFailedOnce) {
        clearFailedOnce = true;
        throw dbClearError;
      }
      return originalUpdateIds(id, ids);
    };
    dependencies.notifications.cancelOne = async (id) => {
      if (id === failedId) {
        throw new Error(`${failedSlot} cancellation failed`);
      }
      if (id) scheduled.delete(id);
    };
    dependencies.notifications.getScheduledNotificationIds = async () => new Set(scheduled.keys());

    const targetCalls: { title: string; permissionMode: string | undefined }[] = [];
    const previousCalls: { title: string; permissionMode: string | undefined }[] = [];
    dependencies.notifications.scheduleTarget = async (candidate, options) => {
      targetCalls.push({ title: candidate.title, permissionMode: options.permissionMode });
      scheduled.set('restored-target', { slot: 'target', title: candidate.title });
      return { status: 'scheduled', notificationId: 'restored-target' };
    };
    dependencies.notifications.schedulePrevious = async (candidate, options) => {
      previousCalls.push({ title: candidate.title, permissionMode: options.permissionMode });
      scheduled.set('restored-previous', { slot: 'previous', title: candidate.title });
      return { status: 'scheduled', notificationId: 'restored-previous' };
    };

    const useCases = createReminderUseCases(dependencies);
    await assert.rejects(useCases.updateTitle(reminder.id, '新題', { now }), (error) => {
      assert.equal(error, dbClearError, failedSlot);
      return true;
    });

    const retained = await dependencies.reminders.getById(reminder.id);
    assert.equal(retained?.title, '旧題', failedSlot);
    if (failedSlot === 'target') {
      assert.deepEqual(targetCalls, [], failedSlot);
      assert.deepEqual(
        previousCalls,
        [{ title: '旧題', permissionMode: 'check-only' }],
        failedSlot,
      );
      assert.equal(retained?.targetNotificationId, 'old-target', failedSlot);
      assert.equal(retained?.previousNotificationId, 'restored-previous', failedSlot);
    } else {
      assert.deepEqual(previousCalls, [], failedSlot);
      assert.deepEqual(targetCalls, [{ title: '旧題', permissionMode: 'check-only' }], failedSlot);
      assert.equal(retained?.previousNotificationId, 'old-previous', failedSlot);
      assert.equal(retained?.targetNotificationId, 'restored-target', failedSlot);
    }

    assert.deepEqual(
      scheduled,
      new Map([
        [failedId, { slot: failedSlot, title: '旧題' }],
        [`restored-${cancelledSlot}`, { slot: cancelledSlot, title: '旧題' }],
      ]),
      failedSlot,
    );
    assert.deepEqual(await useCases.retryPendingNotifications(now), {
      scheduled: 0,
      remaining: 0,
    });
  }
});

test('retryPendingNotifications adopts uncancelled restored notifications instead of double-scheduling when DB persist and cleanup cancel both fail', async () => {
  const now = new Date(2026, 11, 2, 9);
  const targetAt = new Date(2026, 11, 4, 10).toISOString();
  const previousNotifyAt = new Date(2026, 11, 3, 20).toISOString();
  const events: string[] = [];
  const dependencies = makeDependencies(events);
  await dependencies.reminders.insert({
    ...reminder,
    title: '旧題',
    targetAt,
    targetNotifyAt: targetAt,
    expiresAt: targetAt,
    previousNotifyAt,
  });
  await dependencies.reminders.updateNotificationIds(reminder.id, {
    previousNotificationId: 'old-previous',
    targetNotificationId: 'old-target',
  });

  const scheduled = new Map<string, { slot: 'previous' | 'target'; title: string }>([
    ['old-previous', { slot: 'previous', title: '旧題' }],
    ['old-target', { slot: 'target', title: '旧題' }],
  ]);
  const saveError = new Error('SQLITE_BUSY');
  dependencies.reminders.updateTitle = async () => {
    throw saveError;
  };
  const originalUpdateIds = dependencies.reminders.updateNotificationIds;
  dependencies.reminders.updateNotificationIds = async (id, ids) => {
    if (ids.previousNotificationId !== null || ids.targetNotificationId !== null) {
      throw new Error('database still busy');
    }
    return originalUpdateIds(id, ids);
  };
  dependencies.notifications.cancelOne = async (id) => {
    if (id) scheduled.delete(id);
  };
  dependencies.notifications.cancel = async () => {
    throw new Error('cleanup cancel failed');
  };
  dependencies.notifications.getScheduledNotificationIds = async () => new Set(scheduled.keys());

  const scheduleCalls: { title: string; permissionMode: string | undefined }[] = [];
  dependencies.notifications.schedule = async (candidate, options) => {
    scheduleCalls.push({ title: candidate.title, permissionMode: options.permissionMode });
    scheduled.set('restored-previous', { slot: 'previous', title: candidate.title });
    scheduled.set('restored-target', { slot: 'target', title: candidate.title });
    return {
      status: 'scheduled',
      ids: {
        previousNotificationId: 'restored-previous',
        targetNotificationId: 'restored-target',
      },
    };
  };
  let retryTargetCalls = 0;
  let retryPreviousCalls = 0;
  dependencies.notifications.scheduleTarget = async () => {
    retryTargetCalls += 1;
    return { status: 'scheduled', notificationId: 'duplicate-target' };
  };
  dependencies.notifications.schedulePrevious = async () => {
    retryPreviousCalls += 1;
    return { status: 'scheduled', notificationId: 'duplicate-previous' };
  };

  const useCases = createReminderUseCases(dependencies);
  await assert.rejects(useCases.updateTitle(reminder.id, '新題', { now }), (error) => {
    assert.equal(error, saveError);
    return true;
  });

  assert.deepEqual(scheduleCalls, [{ title: '旧題', permissionMode: 'check-only' }]);
  const retained = await dependencies.reminders.getById(reminder.id);
  assert.equal(retained?.title, '旧題');
  assert.equal(retained?.previousNotificationId, null);
  assert.equal(retained?.targetNotificationId, null);
  assert.deepEqual(
    scheduled,
    new Map([
      ['restored-previous', { slot: 'previous', title: '旧題' }],
      ['restored-target', { slot: 'target', title: '旧題' }],
    ]),
  );

  const reconciled = await useCases.retryPendingNotifications(now);
  assert.deepEqual(reconciled, { scheduled: 2, remaining: 0 });
  assert.equal(retryTargetCalls, 0);
  assert.equal(retryPreviousCalls, 0);

  const adopted = await dependencies.reminders.getById(reminder.id);
  assert.equal(adopted?.title, '旧題');
  assert.equal(adopted?.previousNotificationId, 'restored-previous');
  assert.equal(adopted?.targetNotificationId, 'restored-target');
  assert.deepEqual(
    scheduled,
    new Map([
      ['restored-previous', { slot: 'previous', title: '旧題' }],
      ['restored-target', { slot: 'target', title: '旧題' }],
    ]),
  );

  assert.deepEqual(await useCases.retryPendingNotifications(now), { scheduled: 0, remaining: 0 });
  assert.equal(retryTargetCalls, 0);
  assert.equal(retryPreviousCalls, 0);
});

test('retryPendingNotifications confirms cancellation before rescheduling unpersisted notifications when OS inspection is unavailable', async () => {
  const now = new Date(2026, 11, 2, 9);
  const targetAt = new Date(2026, 11, 4, 10).toISOString();
  const previousNotifyAt = new Date(2026, 11, 3, 20).toISOString();
  const events: string[] = [];
  const dependencies = makeDependencies(events);
  await dependencies.reminders.insert({
    ...reminder,
    title: '旧題',
    targetAt,
    targetNotifyAt: targetAt,
    expiresAt: targetAt,
    previousNotifyAt,
  });
  await dependencies.reminders.updateNotificationIds(reminder.id, {
    previousNotificationId: 'old-previous',
    targetNotificationId: 'old-target',
  });

  const scheduled = new Map<string, { slot: 'previous' | 'target'; title: string }>([
    ['old-previous', { slot: 'previous', title: '旧題' }],
    ['old-target', { slot: 'target', title: '旧題' }],
  ]);
  const saveError = new Error('SQLITE_BUSY');
  dependencies.reminders.updateTitle = async () => {
    throw saveError;
  };
  const originalUpdateIds = dependencies.reminders.updateNotificationIds;
  dependencies.reminders.updateNotificationIds = async (id, ids) => {
    if (ids.previousNotificationId !== null || ids.targetNotificationId !== null) {
      throw new Error('database still busy');
    }
    return originalUpdateIds(id, ids);
  };
  let rejectRestoredCancel = true;
  dependencies.notifications.cancelOne = async (id) => {
    if ((id === 'restored-previous' || id === 'restored-target') && rejectRestoredCancel) {
      throw new Error(`cancel failed: ${id}`);
    }
    if (id) scheduled.delete(id);
  };
  dependencies.notifications.cancel = async () => {
    throw new Error('cleanup cancel failed');
  };
  dependencies.notifications.getScheduledNotificationIds = undefined;
  dependencies.notifications.schedule = async (candidate) => {
    scheduled.set('restored-previous', { slot: 'previous', title: candidate.title });
    scheduled.set('restored-target', { slot: 'target', title: candidate.title });
    return {
      status: 'scheduled',
      ids: {
        previousNotificationId: 'restored-previous',
        targetNotificationId: 'restored-target',
      },
    };
  };
  let retryTargetCalls = 0;
  let retryPreviousCalls = 0;
  dependencies.notifications.scheduleTarget = async (candidate) => {
    retryTargetCalls += 1;
    scheduled.set('retried-target', { slot: 'target', title: candidate.title });
    return { status: 'scheduled', notificationId: 'retried-target' };
  };
  dependencies.notifications.schedulePrevious = async (candidate) => {
    retryPreviousCalls += 1;
    scheduled.set('retried-previous', { slot: 'previous', title: candidate.title });
    return { status: 'scheduled', notificationId: 'retried-previous' };
  };

  const useCases = createReminderUseCases(dependencies);
  await assert.rejects(useCases.updateTitle(reminder.id, '新題', { now }), (error) => {
    assert.equal(error, saveError);
    return true;
  });

  const blockedRetry = await useCases.retryPendingNotifications(now);
  assert.deepEqual(blockedRetry, { scheduled: 0, remaining: 2 });
  assert.equal(retryTargetCalls, 0);
  assert.equal(retryPreviousCalls, 0);
  assert.deepEqual(
    scheduled,
    new Map([
      ['restored-previous', { slot: 'previous', title: '旧題' }],
      ['restored-target', { slot: 'target', title: '旧題' }],
    ]),
  );

  rejectRestoredCancel = false;
  const recoveredRetry = await useCases.retryPendingNotifications(now);
  assert.deepEqual(recoveredRetry, { scheduled: 2, remaining: 0 });
  assert.equal(retryTargetCalls, 1);
  assert.equal(retryPreviousCalls, 1);
  const afterRetry = await dependencies.reminders.getById(reminder.id);
  assert.equal(afterRetry?.previousNotificationId, 'retried-previous');
  assert.equal(afterRetry?.targetNotificationId, 'retried-target');
  assert.deepEqual(
    scheduled,
    new Map([
      ['retried-target', { slot: 'target', title: '旧題' }],
      ['retried-previous', { slot: 'previous', title: '旧題' }],
    ]),
  );
});

test('retryPendingNotifications recovers invalidated old DB notification id without OS inspection while preserving live uncancelled slots and blocking duplicates while cleanup cancel fails', async () => {
  const now = new Date(2026, 11, 2, 9);
  const targetAt = new Date(2026, 11, 4, 10).toISOString();
  const previousNotifyAt = new Date(2026, 11, 3, 20).toISOString();

  for (const failedSlot of ['previous', 'target'] as const) {
    const cancelledSlot = failedSlot === 'previous' ? 'target' : 'previous';
    const liveOldId = failedSlot === 'previous' ? 'old-previous' : 'old-target';
    const invalidatedOldId = cancelledSlot === 'target' ? 'old-target' : 'old-previous';
    const restoredId = `restored-${cancelledSlot}`;
    const recoveredId = `recovered-${cancelledSlot}`;
    const events: string[] = [];
    const dependencies = makeDependencies(events);

    await dependencies.reminders.insert({
      ...reminder,
      title: '旧題',
      targetAt,
      targetNotifyAt: targetAt,
      expiresAt: targetAt,
      previousNotifyAt,
    });
    await dependencies.reminders.updateNotificationIds(reminder.id, {
      previousNotificationId: 'old-previous',
      targetNotificationId: 'old-target',
    });

    const scheduled = new Map<string, { slot: 'previous' | 'target'; title: string }>([
      ['old-previous', { slot: 'previous', title: '旧題' }],
      ['old-target', { slot: 'target', title: '旧題' }],
    ]);
    const dbClearError = new Error('SQLITE_BUSY on id clear');
    const originalUpdateIds = dependencies.reminders.updateNotificationIds;
    let failAllIdWrites = true;
    dependencies.reminders.updateNotificationIds = async (id, ids) => {
      if (failAllIdWrites) {
        throw dbClearError;
      }
      return originalUpdateIds(id, ids);
    };

    let rejectRestoredCancel = true;
    dependencies.notifications.cancelOne = async (id) => {
      if (id === liveOldId) {
        throw new Error(`${failedSlot} cancellation failed`);
      }
      if (id === restoredId && rejectRestoredCancel) {
        throw new Error(`cleanup cancel failed: ${restoredId}`);
      }
      if (id) scheduled.delete(id);
    };
    dependencies.notifications.getScheduledNotificationIds = undefined;

    const targetCalls: { title: string; permissionMode: string | undefined }[] = [];
    const previousCalls: { title: string; permissionMode: string | undefined }[] = [];
    dependencies.notifications.scheduleTarget = async (candidate, options) => {
      targetCalls.push({ title: candidate.title, permissionMode: options.permissionMode });
      const id =
        cancelledSlot === 'target'
          ? targetCalls.length === 1
            ? restoredId
            : recoveredId
          : 'unexpected-target';
      scheduled.set(id, { slot: 'target', title: candidate.title });
      return { status: 'scheduled', notificationId: id };
    };
    dependencies.notifications.schedulePrevious = async (candidate, options) => {
      previousCalls.push({ title: candidate.title, permissionMode: options.permissionMode });
      const id =
        cancelledSlot === 'previous'
          ? previousCalls.length === 1
            ? restoredId
            : recoveredId
          : 'unexpected-previous';
      scheduled.set(id, { slot: 'previous', title: candidate.title });
      return { status: 'scheduled', notificationId: id };
    };

    const useCases = createReminderUseCases(dependencies);
    await assert.rejects(useCases.updateTitle(reminder.id, '新題', { now }), (error) => {
      assert.equal(error, dbClearError, failedSlot);
      return true;
    });

    // DB still holds both old IDs (one invalidated on OS, one still live on OS),
    // while OS holds the live old slot plus the uncancelled restored notification.
    const afterFailure = await dependencies.reminders.getById(reminder.id);
    assert.equal(afterFailure?.title, '旧題', failedSlot);
    assert.equal(afterFailure?.previousNotificationId, 'old-previous', failedSlot);
    assert.equal(afterFailure?.targetNotificationId, 'old-target', failedSlot);
    assert.deepEqual(
      scheduled,
      new Map([
        [liveOldId, { slot: failedSlot, title: '旧題' }],
        [restoredId, { slot: cancelledSlot, title: '旧題' }],
      ]),
      failedSlot,
    );

    // 1) While cleanup cancel keeps failing and OS inspection is unavailable:
    //    do not double-schedule either slot and keep counting remaining.
    failAllIdWrites = false;
    const blockedRetry = await useCases.retryPendingNotifications(now);
    assert.deepEqual(blockedRetry, { scheduled: 0, remaining: 1 }, failedSlot);
    assert.equal((cancelledSlot === 'target' ? targetCalls : previousCalls).length, 1, failedSlot);
    assert.equal((failedSlot === 'target' ? targetCalls : previousCalls).length, 0, failedSlot);
    assert.deepEqual(
      scheduled,
      new Map([
        [liveOldId, { slot: failedSlot, title: '旧題' }],
        [restoredId, { slot: cancelledSlot, title: '旧題' }],
      ]),
      failedSlot,
    );

    // 2) Once restored notification cancellation succeeds without OS inspection:
    //    re-schedule ONLY the invalidated slot once, persist the new ID, and never duplicate the live slot.
    rejectRestoredCancel = false;
    const recoveredRetry = await useCases.retryPendingNotifications(now);
    assert.deepEqual(recoveredRetry, { scheduled: 1, remaining: 0 }, failedSlot);
    assert.deepEqual(
      cancelledSlot === 'target' ? targetCalls : previousCalls,
      [
        { title: '旧題', permissionMode: 'check-only' },
        { title: '旧題', permissionMode: 'check-only' },
      ],
      failedSlot,
    );
    assert.deepEqual(failedSlot === 'target' ? targetCalls : previousCalls, [], failedSlot);

    const afterRetry = await dependencies.reminders.getById(reminder.id);
    assert.equal(
      cancelledSlot === 'target'
        ? afterRetry?.targetNotificationId
        : afterRetry?.previousNotificationId,
      recoveredId,
      failedSlot,
    );
    assert.notEqual(
      cancelledSlot === 'target'
        ? afterRetry?.targetNotificationId
        : afterRetry?.previousNotificationId,
      invalidatedOldId,
      failedSlot,
    );
    assert.equal(
      failedSlot === 'target'
        ? afterRetry?.targetNotificationId
        : afterRetry?.previousNotificationId,
      liveOldId,
      failedSlot,
    );
    assert.deepEqual(
      scheduled,
      new Map([
        [liveOldId, { slot: failedSlot, title: '旧題' }],
        [recoveredId, { slot: cancelledSlot, title: '旧題' }],
      ]),
      failedSlot,
    );

    // 3) Subsequent retry is a no-op with zero duplicates.
    assert.deepEqual(
      await useCases.retryPendingNotifications(now),
      { scheduled: 0, remaining: 0 },
      failedSlot,
    );
    assert.equal((cancelledSlot === 'target' ? targetCalls : previousCalls).length, 2, failedSlot);
    assert.equal((failedSlot === 'target' ? targetCalls : previousCalls).length, 0, failedSlot);
  }
});

test('retryPendingNotifications discards invalidated old DB id tracking when DB later contains a different valid id', async () => {
  const now = new Date(2026, 11, 2, 9);
  const targetAt = new Date(2026, 11, 4, 10).toISOString();
  const previousNotifyAt = new Date(2026, 11, 3, 20).toISOString();
  const events: string[] = [];
  const dependencies = makeDependencies(events);

  await dependencies.reminders.insert({
    ...reminder,
    title: '旧題',
    targetAt,
    targetNotifyAt: targetAt,
    expiresAt: targetAt,
    previousNotifyAt,
  });
  await dependencies.reminders.updateNotificationIds(reminder.id, {
    previousNotificationId: 'old-previous',
    targetNotificationId: 'old-target',
  });

  const scheduled = new Map<string, { slot: 'previous' | 'target'; title: string }>([
    ['old-previous', { slot: 'previous', title: '旧題' }],
    ['old-target', { slot: 'target', title: '旧題' }],
  ]);
  const dbClearError = new Error('SQLITE_BUSY on id clear');
  const originalUpdateIds = dependencies.reminders.updateNotificationIds;
  let failAllIdWrites = true;
  dependencies.reminders.updateNotificationIds = async (id, ids) => {
    if (failAllIdWrites) {
      throw dbClearError;
    }
    return originalUpdateIds(id, ids);
  };
  let rejectRestoredCancel = true;
  dependencies.notifications.cancelOne = async (id) => {
    if ((id === 'restored-previous' || id === 'restored-target') && rejectRestoredCancel) {
      throw new Error(`cleanup cancel failed: ${id}`);
    }
    if (id) scheduled.delete(id);
  };
  dependencies.notifications.getScheduledNotificationIds = undefined;

  const targetCalls: { title: string; permissionMode: string | undefined }[] = [];
  const previousCalls: { title: string; permissionMode: string | undefined }[] = [];
  dependencies.notifications.scheduleTarget = async (candidate, options) => {
    targetCalls.push({ title: candidate.title, permissionMode: options.permissionMode });
    const id = targetCalls.length === 1 ? 'restored-target' : 'recovered-target';
    scheduled.set(id, { slot: 'target', title: candidate.title });
    return { status: 'scheduled', notificationId: id };
  };
  dependencies.notifications.schedulePrevious = async (candidate, options) => {
    previousCalls.push({ title: candidate.title, permissionMode: options.permissionMode });
    const id = previousCalls.length === 1 ? 'restored-previous' : 'recovered-previous';
    scheduled.set(id, { slot: 'previous', title: candidate.title });
    return { status: 'scheduled', notificationId: id };
  };

  const useCases = createReminderUseCases(dependencies);
  await assert.rejects(useCases.updateTitle(reminder.id, '新題', { now }), (error) => {
    assert.equal(error, dbClearError);
    return true;
  });

  // Later, another valid notification id is persisted for the target slot in DB while previous still holds old-previous.
  failAllIdWrites = false;
  await originalUpdateIds(reminder.id, {
    previousNotificationId: 'old-previous',
    targetNotificationId: 'valid-target-from-other-flow',
  });
  scheduled.set('valid-target-from-other-flow', { slot: 'target', title: '旧題' });

  rejectRestoredCancel = false;
  const recovered = await useCases.retryPendingNotifications(now);
  assert.deepEqual(recovered, { scheduled: 1, remaining: 0 });
  assert.deepEqual(targetCalls, [{ title: '旧題', permissionMode: 'check-only' }]);
  assert.deepEqual(previousCalls, [
    { title: '旧題', permissionMode: 'check-only' },
    { title: '旧題', permissionMode: 'check-only' },
  ]);

  const afterRetry = await dependencies.reminders.getById(reminder.id);
  assert.equal(afterRetry?.targetNotificationId, 'valid-target-from-other-flow');
  assert.equal(afterRetry?.previousNotificationId, 'recovered-previous');
  assert.deepEqual(
    scheduled,
    new Map([
      ['valid-target-from-other-flow', { slot: 'target', title: '旧題' }],
      ['recovered-previous', { slot: 'previous', title: '旧題' }],
    ]),
  );

  // Even if DB later reverted to old-target, the stale invalidated tracker was already discarded.
  assert.deepEqual(await useCases.retryPendingNotifications(now), { scheduled: 0, remaining: 0 });
});

test('schedule update retains the old date and live notification on partial cancellation', async () => {
  const now = new Date(2026, 11, 2, 9);
  const oldTarget = new Date(2026, 11, 4, 10).toISOString();
  const newTarget = new Date(2026, 11, 5, 11).toISOString();
  const input = { targetDate: '2026-12-05', targetTime: '11:00' };
  const cancellationError = new Error('target cancellation failed');

  for (const failIdWrite of [false, true]) {
    const events: string[] = [];
    const dependencies = makeDependencies(events);
    await dependencies.reminders.insert({
      ...reminder,
      targetAt: oldTarget,
      targetNotifyAt: oldTarget,
      expiresAt: oldTarget,
      previousNotifyAt: new Date(2026, 11, 3, 20).toISOString(),
    });
    await dependencies.reminders.updateNotificationIds(reminder.id, {
      previousNotificationId: 'old-previous',
      targetNotificationId: 'old-target',
    });
    const scheduled = new Set(['old-previous', 'old-target']);
    let rejectTargetCancellation = true;
    dependencies.notifications.cancelOne = async (id) => {
      if (id === 'old-target' && rejectTargetCancellation) throw cancellationError;
      if (id) scheduled.delete(id);
    };
    dependencies.notifications.cancel = async (candidate) => {
      const outcomes = await Promise.allSettled([
        dependencies.notifications.cancelOne(candidate.previousNotificationId),
        dependencies.notifications.cancelOne(candidate.targetNotificationId),
      ]);
      for (const outcome of outcomes) {
        if (outcome.status === 'rejected') throw outcome.reason;
      }
    };
    dependencies.notifications.getScheduledNotificationIds = async () => new Set(scheduled);
    dependencies.notifications.schedulePrevious = async (candidate) => {
      assert.equal(candidate.targetAt, oldTarget);
      events.push('schedule-old-previous');
      scheduled.add('recovered-previous');
      return { status: 'scheduled', notificationId: 'recovered-previous' };
    };
    dependencies.notifications.schedule = async (candidate, options) => {
      assert.equal(candidate.targetAt, newTarget);
      assert.equal(options.permissionMode, 'check-only');
      events.push('schedule-new');
      scheduled.add('previous');
      scheduled.add('target');
      return scheduledNotification;
    };

    const widgetTargets: (string | undefined)[] = [];
    dependencies.widget.sync = async () => {
      widgetTargets.push((await dependencies.reminders.getById(reminder.id))?.targetAt);
    };

    const updateIds = dependencies.reminders.updateNotificationIds;
    if (failIdWrite) {
      dependencies.reminders.updateNotificationIds = async () => {
        throw new Error('database unavailable');
      };
    }
    const useCases = createReminderUseCases(dependencies);
    events.length = 0;
    await assert.rejects(useCases.updateSchedule(reminder.id, input, { now }), {
      message: failIdWrite ? 'database unavailable' : cancellationError.message,
    });
    const retained = await dependencies.reminders.getById(reminder.id);
    assert.equal(retained?.targetAt, oldTarget);
    assert.equal(retained?.targetNotificationId, 'old-target');
    assert.equal(retained?.previousNotificationId, failIdWrite ? 'old-previous' : null);
    assert.deepEqual(scheduled, new Set(['old-target']));
    assert.deepEqual(events, failIdWrite ? [] : ['notification-ids']);
    assert.deepEqual(widgetTargets, []);

    dependencies.reminders.updateNotificationIds = updateIds;
    await useCases.retryPendingNotifications(now);
    assert.deepEqual(scheduled, new Set(['old-target', 'recovered-previous']));
    assert.equal(events.filter((event) => event === 'schedule-old-previous').length, 1);
    assert.equal(events.includes('schedule-target'), false);

    rejectTargetCancellation = false;
    const result = await useCases.updateSchedule(reminder.id, input, { now });
    assert.equal(result?.reminder.targetAt, newTarget);
    assert.deepEqual(await dependencies.reminders.getById(reminder.id), result?.reminder);
    assert.deepEqual(scheduled, new Set(['previous', 'target']));
    assert.equal(events.filter((event) => event === 'schedule-new').length, 1);
    assert.deepEqual(widgetTargets, [newTarget]);
  }
});

test('schedule update changes date and time and replaces both notifications', async () => {
  const events: string[] = [];
  const dependencies = makeDependencies(events);
  const scheduledReminder: Reminder = {
    ...reminder,
    previousNotificationId: 'old-previous',
    targetNotificationId: 'old-target',
  };
  let current = scheduledReminder;
  dependencies.reminders.getById = async () => current;
  dependencies.reminders.updateSchedule = async (_id, update) => {
    events.push(`update-schedule:${update.targetNotificationId ?? 'null'}`);
    current = { ...current, ...update };
    return current;
  };
  dependencies.reminders.updateNotificationIds = async (_id, ids) => {
    events.push('notification-ids');
    current = { ...current, ...ids };
    return current;
  };

  const result = await createReminderUseCases(dependencies).updateSchedule(
    reminder.id,
    { targetDate: '2026-07-15', targetTime: '18:30' },
    { now: new Date('2026-07-14T09:00:00') },
  );

  assert.equal(result?.reminder.targetAt, result?.reminder.targetNotifyAt);
  assert.equal(new Date(result?.reminder.targetAt ?? 0).getDate(), 15);
  assert.equal(new Date(result?.reminder.targetAt ?? 0).getHours(), 18);
  assert.equal(new Date(result?.reminder.targetAt ?? 0).getMinutes(), 30);
  assert.equal(new Date(result?.reminder.previousNotifyAt ?? 0).getDate(), 14);
  assert.equal(new Date(result?.reminder.previousNotifyAt ?? 0).getHours(), 20);
  assert.equal(result?.reminder.expiresAt, result?.reminder.targetAt);
  assert.equal(result?.reminder.previousNotificationId, 'previous');
  assert.equal(result?.reminder.targetNotificationId, 'target');
  assert.equal(result?.notification.status, 'scheduled');
  assert.deepEqual(events, [
    'cancel-one:old-previous',
    'cancel-one:old-target',
    'notification-ids',
    'update-schedule:null',
    'schedule',
    'notification-ids',
    'widget',
  ]);
});

test('schedule update schedules replacement notifications with check-only permission mode', async () => {
  const events: string[] = [];
  const dependencies = makeDependencies(events);
  let current: Reminder = {
    ...reminder,
    previousNotificationId: 'old-previous',
    targetNotificationId: 'old-target',
  };
  dependencies.reminders.getById = async () => current;
  dependencies.reminders.updateSchedule = async (_id, update) => {
    events.push(`update-schedule:${update.targetNotificationId ?? 'null'}`);
    current = { ...current, ...update };
    return current;
  };
  dependencies.reminders.updateNotificationIds = async (_id, ids) => {
    events.push('notification-ids');
    current = { ...current, ...ids };
    return current;
  };
  dependencies.notifications.schedule = async (_candidate, options) => {
    events.push(`schedule:${options.permissionMode ?? 'undefined'}`);
    return scheduledNotification;
  };

  const result = await createReminderUseCases(dependencies).updateSchedule(
    reminder.id,
    { targetDate: '2026-07-15', targetTime: '18:30' },
    { now: new Date('2026-07-14T09:00:00') },
  );

  assert.equal(result?.notification.status, 'scheduled');
  assert.equal(result?.reminder.previousNotificationId, 'previous');
  assert.equal(result?.reminder.targetNotificationId, 'target');
  assert.deepEqual(events, [
    'cancel-one:old-previous',
    'cancel-one:old-target',
    'notification-ids',
    'update-schedule:null',
    'schedule:check-only',
    'notification-ids',
    'widget',
  ]);
});

test('all-day schedule updates persist next local midnight as the expiration', async () => {
  const events: string[] = [];
  const dependencies = makeDependencies(events);
  let current = reminder;
  dependencies.reminders.getById = async () => current;
  dependencies.reminders.updateSchedule = async (_id, update) => {
    current = { ...current, ...update };
    return current;
  };
  dependencies.reminders.updateNotificationIds = async (_id, ids) => {
    current = { ...current, ...ids };
    return current;
  };

  const result = await createReminderUseCases(dependencies).updateSchedule(
    reminder.id,
    { targetDate: '2026-07-15', targetTime: '08:00', allDay: true },
    { now: new Date(2026, 6, 14, 9) },
  );

  assert.equal(result?.reminder.allDay, true);
  assert.equal(result?.reminder.targetAt, new Date(2026, 6, 15, 0).toISOString());
  assert.equal(result?.reminder.expiresAt, new Date(2026, 6, 16, 0).toISOString());
});

test('schedule update accepts a future time today and crosses a calendar year', async () => {
  const todayEvents: string[] = [];
  const todayDependencies = makeDependencies(todayEvents);
  const todayResult = await createReminderUseCases(todayDependencies).updateSchedule(
    reminder.id,
    { targetDate: '2026-07-14', targetTime: '12:30' },
    { now: new Date('2026-07-14T09:00:00') },
  );

  assert.equal(todayResult?.reminder.targetAt, new Date('2026-07-14T12:30:00').toISOString());

  const yearEvents: string[] = [];
  const yearDependencies = makeDependencies(yearEvents);
  const yearResult = await createReminderUseCases(yearDependencies).updateSchedule(
    reminder.id,
    { targetDate: '2027-01-01', targetTime: '00:30' },
    { now: new Date('2026-12-31T23:00:00') },
  );

  assert.equal(yearResult?.reminder.targetAt, new Date('2027-01-01T00:30:00').toISOString());
  assert.equal(
    yearResult?.reminder.previousNotifyAt,
    new Date('2026-12-31T20:00:00').toISOString(),
  );
  assert.equal(yearResult?.reminder.expiresAt, yearResult?.reminder.targetAt);
});

test('rescheduling a retained expired reminder reactivates it', async () => {
  const events: string[] = [];
  const dependencies = makeDependencies(events);
  const expiredReminder = { ...reminder, status: 'expired' as const };
  dependencies.reminders.getById = async () => expiredReminder;
  dependencies.reminders.listActive = async () => [];
  dependencies.reminders.updateSchedule = async (_id, update) => {
    events.push(`update-schedule:${update.status}`);
    return { ...expiredReminder, ...update };
  };

  const result = await createReminderUseCases(dependencies).updateSchedule(
    expiredReminder.id,
    { targetDate: '2026-07-15', targetTime: '18:30' },
    { now: new Date('2026-07-14T09:00:00') },
  );

  assert.equal(result?.reminder.status, 'active');
  assert.equal(events[0], 'update-schedule:active');
});

test('rescheduling a retained expired reminder respects the free active limit', async () => {
  const events: string[] = [];
  const dependencies = makeDependencies(events);
  dependencies.reminders.getById = async () => ({ ...reminder, status: 'expired' });
  dependencies.reminders.listActive = async () => makeActiveReminders(FREE_ACTIVE_REMINDER_LIMIT);

  await assert.rejects(
    createReminderUseCases(dependencies).updateSchedule(
      reminder.id,
      { targetDate: '2026-07-15', targetTime: '18:30' },
      { now: new Date('2026-07-14T09:00:00') },
    ),
    ActiveReminderLimitReachedError,
  );
  assert.deepEqual(events, []);
});

test('rescheduling a time-expired active reminder respects the free active limit', async () => {
  const events: string[] = [];
  const dependencies = makeDependencies(events);
  dependencies.reminders.getById = async () => ({
    ...reminder,
    status: 'active',
    expiresAt: '2026-07-13T00:00:00.000Z',
  });
  dependencies.reminders.listActive = async () => makeActiveReminders(FREE_ACTIVE_REMINDER_LIMIT);

  await assert.rejects(
    createReminderUseCases(dependencies).updateSchedule(
      reminder.id,
      { targetDate: '2026-07-15', targetTime: '18:30' },
      { now: new Date('2026-07-14T09:00:00') },
    ),
    ActiveReminderLimitReachedError,
  );
  assert.deepEqual(events, []);
});

test('schedule update keeps the new date when notification scheduling is blocked', async () => {
  const events: string[] = [];
  const dependencies = makeDependencies(events);
  dependencies.notifications.schedule = async () => {
    events.push('schedule');
    return {
      status: 'not-scheduled',
      reason: 'notification-permission-denied',
      ids: { previousNotificationId: null, targetNotificationId: null },
    };
  };

  const result = await createReminderUseCases(dependencies).updateSchedule(
    reminder.id,
    { targetDate: '2026-07-15', targetTime: '18:30' },
    { now: new Date('2026-07-14T09:00:00') },
  );

  assert.equal(new Date(result?.reminder.targetAt ?? 0).getDate(), 15);
  assert.equal(new Date(result?.reminder.targetAt ?? 0).getHours(), 18);
  assert.equal(result?.reminder.targetNotificationId, null);
  assert.equal(result?.notification.status, 'not-scheduled');
  assert.deepEqual(events, ['update-schedule:null', 'schedule', 'widget']);
});

test('schedule update handles past targets, unchanged values, and missing reminders', async () => {
  const events: string[] = [];
  const dependencies = makeDependencies(events);
  const useCases = createReminderUseCases(dependencies);

  const unchanged = await useCases.updateSchedule(
    reminder.id,
    { targetDate: '2026-07-14', targetTime: '08:00' },
    { now: new Date('2026-07-13T09:00:00') },
  );
  assert.equal(unchanged?.notification.status, 'unchanged');
  assert.deepEqual(events, []);

  await assert.rejects(
    useCases.updateSchedule(
      reminder.id,
      { targetDate: '2026-07-14', targetTime: '00:00' },
      { now: new Date('2026-07-14T12:00:00') },
    ),
    /future/,
  );
  assert.deepEqual(events, []);

  dependencies.reminders.getById = async () => null;
  assert.equal(
    await useCases.updateSchedule('missing', { targetDate: '2026-07-15', targetTime: '18:30' }),
    null,
  );
  assert.deepEqual(events, []);
});

test('schedule update skips a past previous notification while scheduling the target', async () => {
  const events: string[] = [];
  const dependencies = makeDependencies(events);
  dependencies.notifications.schedule = async () => {
    events.push('schedule');
    return {
      status: 'scheduled',
      ids: { previousNotificationId: null, targetNotificationId: 'replacement-target' },
    };
  };

  const result = await createReminderUseCases(dependencies).updateSchedule(
    reminder.id,
    { targetDate: '2026-07-15', targetTime: '08:00' },
    { now: new Date('2026-07-14T21:00:00') },
  );

  assert.equal(result?.notification.status, 'scheduled');
  assert.equal(result?.reminder.previousNotificationId, null);
  assert.equal(result?.reminder.targetNotificationId, 'replacement-target');
  assert.deepEqual(events, ['update-schedule:null', 'schedule', 'notification-ids', 'widget']);
});

test('schedule update cancels replacements when notification ids cannot be persisted', async () => {
  const events: string[] = [];
  const dependencies = makeDependencies(events);
  dependencies.reminders.updateNotificationIds = async () => {
    events.push('notification-ids');
    return null;
  };

  const result = await createReminderUseCases(dependencies).updateSchedule(
    reminder.id,
    { targetDate: '2026-07-15', targetTime: '18:30' },
    { now: new Date('2026-07-14T09:00:00') },
  );

  assert.equal(result?.notification.status, 'not-scheduled');
  assert.deepEqual(events, [
    'update-schedule:null',
    'schedule',
    'notification-ids',
    'cancel',
    'widget',
  ]);
});

test('schedule update cancels replacements when notification id persistence throws', async () => {
  const events: string[] = [];
  const dependencies = makeDependencies(events);
  dependencies.reminders.updateNotificationIds = async () => {
    events.push('notification-ids');
    throw new Error('database unavailable');
  };

  const result = await createReminderUseCases(dependencies).updateSchedule(
    reminder.id,
    { targetDate: '2026-07-15', targetTime: '18:30' },
    { now: new Date('2026-07-14T09:00:00') },
  );

  assert.equal(result?.notification.status, 'not-scheduled');
  assert.deepEqual(events, [
    'update-schedule:null',
    'schedule',
    'notification-ids',
    'cancel',
    'widget',
  ]);
});

test('shared previous time updates every active reminder without touching target notifications', async () => {
  const events: string[] = [];
  const dependencies = makeDependencies(events);
  const now = new Date(2030, 0, 1, 10);
  const first: Reminder = {
    ...reminder,
    id: 'first',
    targetAt: new Date(2030, 0, 3, 8).toISOString(),
    targetNotifyAt: new Date(2030, 0, 3, 8).toISOString(),
    previousNotifyAt: new Date(2030, 0, 2, 20).toISOString(),
    previousNotificationId: 'first-previous',
    targetNotificationId: 'first-target',
  };
  const second: Reminder = {
    ...first,
    id: 'second',
    targetAt: new Date(2030, 0, 4, 12).toISOString(),
    targetNotifyAt: new Date(2030, 0, 4, 12).toISOString(),
    previousNotifyAt: new Date(2030, 0, 3, 20).toISOString(),
    previousNotificationId: 'second-previous',
    targetNotificationId: 'second-target',
  };
  dependencies.reminders.listActive = async () => [first, second];
  dependencies.reminders.updatePreviousSchedule = async (id, update) => {
    events.push(`update-previous:${id}:${update.previousNotificationId ?? 'null'}`);
    const candidate = id === first.id ? first : second;
    return { ...candidate, ...update };
  };
  dependencies.notifications.schedulePrevious = async (candidate) => {
    events.push(`schedule-previous:${candidate.id}`);
    return { status: 'scheduled', notificationId: `new-${candidate.id}` };
  };

  const result = await createReminderUseCases(dependencies).updatePreviousNotifyTime('18:00', {
    now,
  });

  assert.deepEqual(result, {
    settings: { ...result.settings, previousNotifyTime: '18:00' },
    changedReminderCount: 2,
    skippedPastCount: 0,
    failedReminderCount: 0,
  });
  assert.deepEqual(events, [
    'settings:18:00',
    'cancel-one:first-previous',
    'update-previous:first:null',
    'schedule-previous:first',
    'update-previous:first:new-first',
    'cancel-one:second-previous',
    'update-previous:second:null',
    'schedule-previous:second',
    'update-previous:second:new-second',
  ]);
});

test('shared previous time cancels an upcoming old notification when the new time passed', async () => {
  const events: string[] = [];
  const dependencies = makeDependencies(events);
  const now = new Date(2030, 0, 1, 19);
  const candidate: Reminder = {
    ...reminder,
    targetAt: new Date(2030, 0, 2, 8).toISOString(),
    targetNotifyAt: new Date(2030, 0, 2, 8).toISOString(),
    previousNotifyAt: new Date(2030, 0, 1, 20).toISOString(),
    previousNotificationId: 'old-previous',
    targetNotificationId: 'untouched-target',
  };
  dependencies.reminders.listActive = async () => [candidate];
  dependencies.reminders.updatePreviousSchedule = async (_id, update) => {
    events.push(`update-previous:${update.previousNotificationId ?? 'null'}`);
    return { ...candidate, ...update };
  };

  const result = await createReminderUseCases(dependencies).updatePreviousNotifyTime('18:00', {
    now,
  });

  assert.equal(result.changedReminderCount, 1);
  assert.equal(result.skippedPastCount, 1);
  assert.equal(result.failedReminderCount, 0);
  assert.deepEqual(events, ['settings:18:00', 'cancel-one:old-previous', 'update-previous:null']);
});

test('shared previous time reports a blocked notification and startup retry repairs it', async () => {
  const events: string[] = [];
  const dependencies = makeDependencies(events);
  const now = new Date(2030, 0, 1, 10);
  let current: Reminder = {
    ...reminder,
    targetAt: new Date(2030, 0, 3, 8).toISOString(),
    targetNotifyAt: new Date(2030, 0, 3, 8).toISOString(),
    previousNotifyAt: new Date(2030, 0, 2, 20).toISOString(),
    previousNotificationId: 'old-previous',
    targetNotificationId: 'untouched-target',
  };
  dependencies.reminders.listActive = async () => [current];
  dependencies.reminders.updatePreviousSchedule = async (_id, update) => {
    events.push(`update-previous:${update.previousNotificationId ?? 'null'}`);
    current = { ...current, ...update };
    return current;
  };
  dependencies.notifications.schedulePrevious = async () => {
    events.push('schedule-previous-blocked');
    return {
      status: 'not-scheduled',
      reason: 'notification-permission-denied',
      notificationId: null,
    };
  };
  const useCases = createReminderUseCases(dependencies);

  const updateResult = await useCases.updatePreviousNotifyTime('18:00', { now });
  assert.equal(updateResult.failedReminderCount, 1);
  assert.equal(current.previousNotificationId, null);
  assert.equal(current.targetNotificationId, 'untouched-target');

  events.length = 0;
  dependencies.notifications.schedulePrevious = async (_candidate, options) => {
    events.push(`schedule-previous-retry:${options.permissionMode}`);
    return { status: 'scheduled', notificationId: 'new-previous' };
  };

  const retryResult = await useCases.retryPendingNotifications(now);
  assert.deepEqual(retryResult, { scheduled: 1, remaining: 0 });
  assert.equal(current.previousNotificationId, 'new-previous');
  assert.deepEqual(events, ['schedule-previous-retry:check-only', 'update-previous:new-previous']);
});

test('retryPendingNotifications only schedules active reminders without a target notification id', async () => {
  const events: string[] = [];
  const dependencies = makeDependencies(events);
  const alreadyScheduled: Reminder = {
    ...reminder,
    id: 'reminder-2',
    targetNotificationId: 'existing-target',
  };
  dependencies.reminders.listActive = async () => [reminder, alreadyScheduled];
  dependencies.notifications.scheduleTarget = async (candidate, options) => {
    events.push(`schedule-target:${candidate.id}:${options.permissionMode}`);
    return { status: 'scheduled', notificationId: 'target' };
  };

  const result = await createReminderUseCases(dependencies).retryPendingNotifications(
    new Date(2026, 6, 14, 7),
  );

  assert.deepEqual(result, { scheduled: 1, remaining: 0 });
  assert.deepEqual(events, ['schedule-target:reminder-1:check-only', 'update-target:target']);
});

test('retryPendingNotifications leaves blocked reminders pending', async () => {
  const events: string[] = [];
  const dependencies = makeDependencies(events);
  dependencies.notifications.scheduleTarget = async () => {
    events.push('schedule-target');
    return {
      status: 'not-scheduled',
      reason: 'notification-permission-denied',
      notificationId: null,
    };
  };

  const result = await createReminderUseCases(dependencies).retryPendingNotifications(
    new Date(2026, 6, 14, 7),
  );

  assert.deepEqual(result, { scheduled: 0, remaining: 1 });
  assert.deepEqual(events, ['schedule-target']);
});

test('all-day notification time updates target schedules and replaces the target notification', async () => {
  const events: string[] = [];
  const dependencies = makeDependencies(events);
  const candidate: Reminder = {
    ...reminder,
    id: 'all-day-reminder',
    allDay: true,
    targetAt: new Date(2030, 0, 2, 0).toISOString(),
    targetNotifyAt: new Date(2030, 0, 2, 9).toISOString(),
    targetNotificationId: 'old-target',
    previousNotifyAt: new Date(2030, 0, 1, 20).toISOString(),
    previousNotificationId: 'previous',
  };
  let current = candidate;
  dependencies.reminders.listActive = async () => [current];
  dependencies.reminders.updateTargetSchedule = async (_id, update) => {
    events.push(`update-target:${update.targetNotificationId ?? 'null'}`);
    current = { ...current, ...update };
    return current;
  };
  dependencies.notifications.scheduleTarget = async () => {
    events.push('schedule-target');
    return { status: 'scheduled', notificationId: 'new-target' };
  };

  const result = await createReminderUseCases(dependencies).updateAllDayNotifyTime('10:00', {
    now: new Date(2030, 0, 1, 10),
  });

  assert.equal(result.changedReminderCount, 1);
  assert.equal(result.failedReminderCount, 0);
  assert.equal(current.targetNotifyAt, new Date(2030, 0, 2, 10).toISOString());
  assert.equal(current.targetNotificationId, 'new-target');
  assert.deepEqual(events, [
    'settings-all-day:10:00',
    'cancel-one:old-target',
    'update-target:null',
    'schedule-target',
    'update-target:new-target',
  ]);
});

async function setupSharedNotificationTimeChange(slot: 'previous' | 'target') {
  const events: string[] = [];
  const dependencies = makeDependencies(events);
  const now = new Date(2030, 0, 1, 10);
  const original = await dependencies.reminders.updateSchedule(reminder.id, {
    allDay: true,
    targetAt: new Date(2030, 0, 3, 0).toISOString(),
    targetNotifyAt: new Date(2030, 0, 3, 9).toISOString(),
    targetNotificationId: 'old-target',
    previousNotifyAt: new Date(2030, 0, 2, 20).toISOString(),
    previousNotificationId: 'old-previous',
    expiresAt: new Date(2030, 0, 3, 23, 59, 59, 999).toISOString(),
    status: 'active',
  });
  assert.ok(original);
  events.length = 0;

  const useCases = createReminderUseCases(dependencies);
  const applyTime = () =>
    slot === 'previous'
      ? useCases.updatePreviousNotifyTime('18:00', { now })
      : useCases.updateAllDayNotifyTime('10:00', { now });
  const nextNotifyAt = slot === 'previous' ? new Date(2030, 0, 2, 18) : new Date(2030, 0, 3, 10);
  const timeField = slot === 'previous' ? 'previousNotifyAt' : 'targetNotifyAt';
  const idField = slot === 'previous' ? 'previousNotificationId' : 'targetNotificationId';
  const replacement = {
    ...original,
    [timeField]: nextNotifyAt.toISOString(),
    [idField]: scheduledSingleNotification.notificationId,
  };
  const settingsEvent = slot === 'previous' ? 'settings:18:00' : 'settings-all-day:10:00';
  const saveTime = (time: string) =>
    slot === 'previous'
      ? dependencies.settings.updatePreviousNotifyTime(time)
      : dependencies.settings.updateAllDayNotifyTime?.(time);
  return {
    events,
    dependencies,
    useCases,
    now,
    original,
    applyTime,
    replacement,
    settingsEvent,
    saveTime,
    idField,
  };
}

for (const slot of ['previous', 'target'] as const) {
  test(`shared ${slot} time update preserves the reminder when old notification cancellation fails`, async () => {
    const { events, dependencies, original, applyTime, settingsEvent } =
      await setupSharedNotificationTimeChange(slot);
    dependencies.notifications.cancelOne = async (id) => {
      events.push(`cancel-one:${id}`);
      throw new Error('old notification cancellation failed');
    };

    const result = await applyTime();

    assert.equal(result.changedReminderCount, 0);
    assert.equal(result.failedReminderCount, 1);
    assert.deepEqual(await dependencies.reminders.getById(reminder.id), original);
    assert.deepEqual(events, [settingsEvent, `cancel-one:old-${slot}`]);
  });

  test(`retry preserves the old ${slot} schedule until cancellation succeeds`, async () => {
    const { events, dependencies, useCases, now, original, replacement, saveTime } =
      await setupSharedNotificationTimeChange(slot);
    await saveTime(slot === 'previous' ? '18:00' : '10:00');
    events.length = 0;
    const cancelOne = dependencies.notifications.cancelOne;
    dependencies.notifications.cancelOne = async (id) => {
      await cancelOne(id);
      throw new Error('old notification cancellation failed');
    };

    assert.deepEqual(await useCases.retryPendingNotifications(now), { scheduled: 0, remaining: 1 });
    assert.deepEqual(await dependencies.reminders.getById(reminder.id), original);
    assert.deepEqual(await useCases.retryPendingNotifications(now), { scheduled: 0, remaining: 1 });
    assert.deepEqual(await dependencies.reminders.getById(reminder.id), original);
    assert.deepEqual(events, [`cancel-one:old-${slot}`, `cancel-one:old-${slot}`]);

    dependencies.notifications.cancelOne = cancelOne;
    events.length = 0;
    assert.deepEqual(await useCases.retryPendingNotifications(now), { scheduled: 1, remaining: 0 });
    assert.deepEqual(await dependencies.reminders.getById(reminder.id), replacement);
    assert.deepEqual(await useCases.retryPendingNotifications(now), { scheduled: 0, remaining: 0 });
    assert.deepEqual(events, [
      `cancel-one:old-${slot}`,
      `update-${slot}:null`,
      `schedule-${slot}`,
      `update-${slot}:replacement`,
    ]);
  });

  test(`retry restores the other notification even while cancellation of the old ${slot} notification fails`, async () => {
    const { events, dependencies, useCases, now, original, saveTime } =
      await setupSharedNotificationTimeChange(slot);
    await saveTime(slot === 'previous' ? '18:00' : '10:00');
    events.length = 0;
    const otherSlot = slot === 'previous' ? 'target' : 'previous';
    const otherIdField = otherSlot === 'target' ? 'targetNotificationId' : 'previousNotificationId';
    const scheduledIds = new Set<string>();
    dependencies.notifications.getScheduledNotificationIds = async () => scheduledIds;
    dependencies.notifications.cancelOne = async (id) => {
      events.push(`cancel-one:${id}`);
      throw new Error('old notification cancellation failed');
    };
    const scheduleOther = async () => {
      events.push(`schedule-${otherSlot}`);
      scheduledIds.add(scheduledSingleNotification.notificationId);
      return scheduledSingleNotification;
    };
    if (otherSlot === 'target') dependencies.notifications.scheduleTarget = scheduleOther;
    else dependencies.notifications.schedulePrevious = scheduleOther;

    assert.deepEqual(await useCases.retryPendingNotifications(now), { scheduled: 1, remaining: 1 });
    assert.deepEqual(await dependencies.reminders.getById(reminder.id), {
      ...original,
      [otherIdField]: scheduledSingleNotification.notificationId,
    });
    assert.deepEqual(await useCases.retryPendingNotifications(now), { scheduled: 0, remaining: 1 });
    assert.deepEqual(events, [
      `cancel-one:old-${slot}`,
      `schedule-${otherSlot}`,
      `update-${otherSlot}:replacement`,
      `cancel-one:old-${slot}`,
    ]);
  });

  for (const entryPoint of ['settings update', 'retry'] as const) {
    test(`${entryPoint} tracks a cancelled ${slot} ID when clearing it in the DB fails`, async () => {
      const {
        events,
        dependencies,
        useCases,
        now,
        original,
        applyTime,
        replacement,
        saveTime,
        idField,
      } = await setupSharedNotificationTimeChange(slot);
      const cancelOne = dependencies.notifications.cancelOne;
      let cancelled = false;
      dependencies.notifications.cancelOne = async (id) => {
        if (cancelled) throw new Error('cannot cancel the same notification twice');
        await cancelOne(id);
        cancelled = true;
      };
      let failUpdate = true;
      const checkDbUpdate = () => {
        if (failUpdate) throw new Error('could not clear the cancelled notification ID');
      };
      if (slot === 'previous') {
        const updatePreviousSchedule = dependencies.reminders.updatePreviousSchedule;
        dependencies.reminders.updatePreviousSchedule = async (id, update) => {
          checkDbUpdate();
          return updatePreviousSchedule(id, update);
        };
      } else {
        const updateTargetSchedule = dependencies.reminders.updateTargetSchedule;
        dependencies.reminders.updateTargetSchedule = async (id, update) => {
          checkDbUpdate();
          return updateTargetSchedule(id, update);
        };
      }

      if (entryPoint === 'settings update') {
        assert.equal((await applyTime()).failedReminderCount, 1);
        await saveTime(slot === 'previous' ? '20:00' : '09:00');
      } else {
        await saveTime(slot === 'previous' ? '18:00' : '10:00');
        assert.deepEqual(await useCases.retryPendingNotifications(now), {
          scheduled: 0,
          remaining: 1,
        });
      }
      assert.deepEqual(await dependencies.reminders.getById(reminder.id), original);
      assert.equal(cancelled, true);

      failUpdate = false;
      assert.deepEqual(await useCases.retryPendingNotifications(now), {
        scheduled: 1,
        remaining: 0,
      });
      assert.deepEqual(
        await dependencies.reminders.getById(reminder.id),
        entryPoint === 'settings update'
          ? { ...original, [idField]: scheduledSingleNotification.notificationId }
          : replacement,
      );
      assert.deepEqual(await useCases.retryPendingNotifications(now), {
        scheduled: 0,
        remaining: 0,
      });
      assert.equal(events.filter((event) => event === `cancel-one:old-${slot}`).length, 1);
    });
  }

  for (const failure of ['throws', 'returns null'] as const) {
    test(`shared ${slot} time update cancels the replacement when persisting its ID ${failure}`, async () => {
      const { events, dependencies, useCases, now, applyTime, replacement, settingsEvent } =
        await setupSharedNotificationTimeChange(slot);
      let failSave = true;
      const persistReplacementFails = (id: string | null) => {
        if (!failSave || id === null) return false;
        events.push(`update-${slot}:${id}`);
        if (failure === 'throws') throw new Error('replacement ID persistence failed');
        return true;
      };
      if (slot === 'previous') {
        const updatePreviousSchedule = dependencies.reminders.updatePreviousSchedule;
        dependencies.reminders.updatePreviousSchedule = async (id, update) =>
          persistReplacementFails(update.previousNotificationId)
            ? null
            : updatePreviousSchedule(id, update);
      } else {
        const updateTargetSchedule = dependencies.reminders.updateTargetSchedule;
        dependencies.reminders.updateTargetSchedule = async (id, update) =>
          persistReplacementFails(update.targetNotificationId)
            ? null
            : updateTargetSchedule(id, update);
      }

      const result = await applyTime();

      assert.equal(result.changedReminderCount, 1);
      assert.equal(result.failedReminderCount, 1);
      const idField = slot === 'previous' ? 'previousNotificationId' : 'targetNotificationId';
      assert.deepEqual(await dependencies.reminders.getById(reminder.id), {
        ...replacement,
        [idField]: null,
      });
      assert.deepEqual(events, [
        settingsEvent,
        `cancel-one:old-${slot}`,
        `update-${slot}:null`,
        `schedule-${slot}`,
        `update-${slot}:replacement`,
        'cancel-one:replacement',
      ]);

      failSave = false;
      events.length = 0;
      assert.deepEqual(await useCases.retryPendingNotifications(now), {
        scheduled: 1,
        remaining: 0,
      });
      assert.deepEqual(await dependencies.reminders.getById(reminder.id), replacement);
      assert.deepEqual(events, [`schedule-${slot}`, `update-${slot}:replacement`]);
    });
  }
}

test('all-day notification scheduling failure is repaired by the next retry', async () => {
  const events: string[] = [];
  const dependencies = makeDependencies(events);
  const candidate: Reminder = {
    ...reminder,
    id: 'all-day-reminder',
    allDay: true,
    targetAt: new Date(2030, 0, 2, 0).toISOString(),
    targetNotifyAt: new Date(2030, 0, 2, 9).toISOString(),
    targetNotificationId: 'old-target',
    previousNotifyAt: new Date(2030, 0, 1, 20).toISOString(),
    previousNotificationId: 'previous',
  };
  let current = candidate;
  let scheduleAttempts = 0;
  dependencies.reminders.listActive = async () => [current];
  dependencies.reminders.updateTargetSchedule = async (_id, update) => {
    current = { ...current, ...update };
    return current;
  };
  dependencies.notifications.scheduleTarget = async () => {
    scheduleAttempts += 1;
    if (scheduleAttempts === 1) {
      return {
        status: 'not-scheduled',
        reason: 'notification-permission-denied',
        notificationId: null,
      };
    }
    return { status: 'scheduled', notificationId: 'new-target' };
  };

  const useCases = createReminderUseCases(dependencies);
  const updateResult = await useCases.updateAllDayNotifyTime('10:00', {
    now: new Date(2030, 0, 1, 10),
  });
  assert.equal(updateResult.failedReminderCount, 1);
  assert.equal(current.targetNotificationId, null);

  const retryResult = await useCases.retryPendingNotifications(new Date(2030, 0, 1, 10));
  assert.deepEqual(retryResult, { scheduled: 1, remaining: 0 });
  assert.equal(current.targetNotificationId, 'new-target');
});

test('all-day notification DB update failure is repaired by retry reconciliation', async () => {
  const dependencies = makeDependencies([]);
  const candidate: Reminder = {
    ...reminder,
    id: 'all-day-reminder',
    allDay: true,
    targetAt: new Date(2030, 0, 2, 0).toISOString(),
    targetNotifyAt: new Date(2030, 0, 2, 9).toISOString(),
    targetNotificationId: 'old-target',
    previousNotifyAt: new Date(2030, 0, 1, 20).toISOString(),
    previousNotificationId: 'previous',
  };
  let current = candidate;
  let updateAttempts = 0;
  dependencies.reminders.listActive = async () => [current];
  dependencies.reminders.updateTargetSchedule = async (_id, update) => {
    updateAttempts += 1;
    if (updateAttempts === 1) return null;
    current = { ...current, ...update };
    return current;
  };
  dependencies.notifications.scheduleTarget = async () => ({
    status: 'scheduled',
    notificationId: 'new-target',
  });

  const useCases = createReminderUseCases(dependencies);
  const updateResult = await useCases.updateAllDayNotifyTime('10:00', {
    now: new Date(2030, 0, 1, 10),
  });
  assert.equal(updateResult.failedReminderCount, 1);
  assert.equal(current.targetNotifyAt, new Date(2030, 0, 2, 9).toISOString());

  const retryResult = await useCases.retryPendingNotifications(new Date(2030, 0, 1, 10));
  assert.deepEqual(retryResult, { scheduled: 1, remaining: 0 });
  assert.equal(current.targetNotifyAt, new Date(2030, 0, 2, 10).toISOString());
  assert.equal(current.targetNotificationId, 'new-target');
});

test('past all-day notification times are skipped and are not left pending for retry', async () => {
  const dependencies = makeDependencies([]);
  const candidate: Reminder = {
    ...reminder,
    id: 'all-day-reminder',
    allDay: true,
    targetAt: new Date(2030, 0, 1, 0).toISOString(),
    targetNotifyAt: new Date(2030, 0, 1, 11).toISOString(),
    targetNotificationId: 'old-target',
    previousNotifyAt: new Date(2029, 11, 31, 20).toISOString(),
    previousNotificationId: 'previous',
  };
  let current = candidate;
  dependencies.reminders.listActive = async () => [current];
  dependencies.reminders.updateTargetSchedule = async (_id, update) => {
    current = { ...current, ...update };
    return current;
  };
  dependencies.notifications.scheduleTarget = async () => ({
    status: 'skipped',
    reason: 'time-passed',
    notificationId: null,
  });

  const useCases = createReminderUseCases(dependencies);
  const updateResult = await useCases.updateAllDayNotifyTime('08:00', {
    now: new Date(2030, 0, 1, 10),
  });
  assert.equal(updateResult.skippedPastCount, 1);
  assert.equal(updateResult.failedReminderCount, 0);
  assert.equal(current.targetNotificationId, null);

  const retryResult = await useCases.retryPendingNotifications(new Date(2030, 0, 1, 10));
  assert.deepEqual(retryResult, { scheduled: 0, remaining: 0 });
});

test('updateAllDayNotifyTime rejects invalid time format before updating settings', async () => {
  const events: string[] = [];
  const dependencies = makeDependencies(events);
  const useCases = createReminderUseCases(dependencies);

  await assert.rejects(() =>
    useCases.updateAllDayNotifyTime('99:99', {
      now: new Date(2030, 0, 1, 10),
    }),
  );
  assert.deepEqual(events, []);
});

test('updateAllDayNotifyTime does not count already-past all-day reminder in skippedPastCount', async () => {
  const events: string[] = [];
  const dependencies = makeDependencies(events);
  let current: Reminder = {
    ...reminder,
    id: 'all-day-already-past',
    allDay: true,
    targetAt: new Date(2030, 0, 1, 23, 59, 59, 999).toISOString(),
    targetNotifyAt: new Date(2030, 0, 1, 9, 0).toISOString(),
    targetNotificationId: null,
  };
  dependencies.reminders.listActive = async () => [current];
  dependencies.reminders.updateTargetSchedule = async (_id, update) => {
    current = { ...current, ...update };
    return current;
  };

  const useCases = createReminderUseCases(dependencies);
  const updateResult = await useCases.updateAllDayNotifyTime('08:00', {
    now: new Date(2030, 0, 1, 10),
  });
  assert.equal(updateResult.skippedPastCount, 0);
  assert.equal(updateResult.failedReminderCount, 0);
});

test('cleanup retains expired reminders even when legacy auto-delete is enabled', async () => {
  const events: string[] = [];
  const result = await createReminderUseCases(makeDependencies(events)).cleanup(
    new Date('2026-07-15T00:00:00.000Z'),
  );

  assert.equal(result, 1);
  assert.deepEqual(events, ['mark-expired', 'widget']);
});

test('legacy silent-channel notifications are migrated once without duplicating them', async () => {
  const events: string[] = [];
  const dependencies = makeDependencies(events);
  const candidate: Reminder = {
    ...reminder,
    previousNotificationId: 'legacy-previous',
    targetNotificationId: 'legacy-target',
  };
  let current = candidate;
  dependencies.reminders.listActive = async () => [current];
  dependencies.reminders.updateTargetSchedule = async (_id, update) => {
    current = { ...current, ...update };
    events.push(`update-target:${update.targetNotificationId ?? 'null'}`);
    return current;
  };
  dependencies.reminders.updatePreviousSchedule = async (_id, update) => {
    current = { ...current, ...update };
    events.push(`update-previous:${update.previousNotificationId ?? 'null'}`);
    return current;
  };
  dependencies.notifications.getLegacyScheduledNotificationIds = async () =>
    new Set(['legacy-previous', 'legacy-target']);
  dependencies.notifications.scheduleTarget = async () => ({
    status: 'scheduled',
    notificationId: 'new-target',
  });
  dependencies.notifications.schedulePrevious = async () => ({
    status: 'scheduled',
    notificationId: 'new-previous',
  });

  const useCases = createReminderUseCases(dependencies);
  await useCases.migrateLegacyNotificationChannels();
  await useCases.migrateLegacyNotificationChannels();

  assert.equal(current.targetNotificationId, 'new-target');
  assert.equal(current.previousNotificationId, 'new-previous');
  assert.deepEqual(events, [
    'update-target:new-target',
    'cancel-one:legacy-target',
    'update-previous:new-previous',
    'cancel-one:legacy-previous',
    'notification-channel-version:2',
  ]);
});

test('already migrated notifications are not scheduled again', async () => {
  const events: string[] = [];
  const dependencies = makeDependencies(events);
  const candidate: Reminder = {
    ...reminder,
    previousNotificationId: 'current-previous',
    targetNotificationId: 'current-target',
  };
  dependencies.reminders.listActive = async () => [candidate];
  dependencies.notifications.getLegacyScheduledNotificationIds = async () => new Set();
  dependencies.notifications.scheduleTarget = async () => {
    throw new Error('already migrated target was scheduled');
  };
  dependencies.notifications.schedulePrevious = async () => {
    throw new Error('already migrated previous was scheduled');
  };

  await createReminderUseCases(dependencies).migrateLegacyNotificationChannels();

  assert.deepEqual(events, ['notification-channel-version:2']);
});

test('failed channel migration remains pending for the next startup', async () => {
  const events: string[] = [];
  const dependencies = makeDependencies(events);
  const candidate: Reminder = { ...reminder, targetNotificationId: 'legacy-target' };
  dependencies.reminders.listActive = async () => [candidate];
  dependencies.notifications.getLegacyScheduledNotificationIds = async () =>
    new Set(['legacy-target']);
  let attempts = 0;
  dependencies.notifications.scheduleTarget = async () => {
    attempts += 1;
    if (attempts === 1) {
      return {
        status: 'not-scheduled',
        reason: 'notification-permission-denied',
        notificationId: null,
      };
    }
    return { status: 'scheduled', notificationId: 'new-target' };
  };

  const useCases = createReminderUseCases(dependencies);
  await useCases.migrateLegacyNotificationChannels();
  assert.deepEqual(events, []);

  await useCases.migrateLegacyNotificationChannels();
  assert.deepEqual(events, [
    'update-target:new-target',
    'cancel-one:legacy-target',
    'notification-channel-version:2',
  ]);
});

test('target channel migration keeps the legacy notification when database persistence fails', async () => {
  const events: string[] = [];
  const dependencies = makeDependencies(events);
  const candidate: Reminder = { ...reminder, targetNotificationId: 'legacy-target' };
  let current = candidate;
  let shouldFail = true;
  dependencies.reminders.listActive = async () => [current];
  dependencies.notifications.getLegacyScheduledNotificationIds = async () =>
    new Set(['legacy-target']);
  dependencies.notifications.scheduleTarget = async () => {
    events.push('schedule-target');
    return { status: 'scheduled', notificationId: 'new-target' };
  };
  dependencies.reminders.updateTargetSchedule = async (_id, update) => {
    events.push(`update-target:${update.targetNotificationId ?? 'null'}`);
    if (shouldFail) {
      shouldFail = false;
      return null;
    }
    current = { ...current, ...update };
    return current;
  };

  const useCases = createReminderUseCases(dependencies);
  await useCases.migrateLegacyNotificationChannels();

  assert.equal(current.targetNotificationId, 'legacy-target');
  assert.deepEqual(events, [
    'schedule-target',
    'update-target:new-target',
    'cancel-one:new-target',
  ]);

  await useCases.migrateLegacyNotificationChannels();

  assert.equal(current.targetNotificationId, 'new-target');
  assert.deepEqual(events, [
    'schedule-target',
    'update-target:new-target',
    'cancel-one:new-target',
    'schedule-target',
    'update-target:new-target',
    'cancel-one:legacy-target',
    'notification-channel-version:2',
  ]);
});

test('previous channel migration keeps the legacy notification when database persistence throws', async () => {
  const events: string[] = [];
  const dependencies = makeDependencies(events);
  const candidate: Reminder = { ...reminder, previousNotificationId: 'legacy-previous' };
  let current = candidate;
  let shouldFail = true;
  dependencies.reminders.listActive = async () => [current];
  dependencies.notifications.getLegacyScheduledNotificationIds = async () =>
    new Set(['legacy-previous']);
  dependencies.notifications.schedulePrevious = async () => {
    events.push('schedule-previous');
    return { status: 'scheduled', notificationId: 'new-previous' };
  };
  dependencies.reminders.updatePreviousSchedule = async (_id, update) => {
    events.push(`update-previous:${update.previousNotificationId ?? 'null'}`);
    if (shouldFail) {
      shouldFail = false;
      throw new Error('database unavailable');
    }
    current = { ...current, ...update };
    return current;
  };

  const useCases = createReminderUseCases(dependencies);
  await useCases.migrateLegacyNotificationChannels();

  assert.equal(current.previousNotificationId, 'legacy-previous');
  assert.deepEqual(events, [
    'schedule-previous',
    'update-previous:new-previous',
    'cancel-one:new-previous',
  ]);

  await useCases.migrateLegacyNotificationChannels();

  assert.equal(current.previousNotificationId, 'new-previous');
  assert.deepEqual(events, [
    'schedule-previous',
    'update-previous:new-previous',
    'cancel-one:new-previous',
    'schedule-previous',
    'update-previous:new-previous',
    'cancel-one:legacy-previous',
    'notification-channel-version:2',
  ]);
});

test('past target migration keeps the legacy notification until the null ID is persisted', async () => {
  const events: string[] = [];
  const dependencies = makeDependencies(events);
  const candidate: Reminder = { ...reminder, targetNotificationId: 'legacy-target' };
  let current = candidate;
  let shouldFail = true;
  dependencies.reminders.listActive = async () => [current];
  dependencies.notifications.getLegacyScheduledNotificationIds = async () =>
    new Set(['legacy-target']);
  dependencies.notifications.scheduleTarget = async () => ({
    status: 'skipped',
    reason: 'time-passed',
    notificationId: null,
  });
  dependencies.reminders.updateTargetSchedule = async (_id, update) => {
    events.push(`update-target:${update.targetNotificationId ?? 'null'}`);
    if (shouldFail) {
      shouldFail = false;
      return null;
    }
    current = { ...current, ...update };
    return current;
  };

  const useCases = createReminderUseCases(dependencies);
  await useCases.migrateLegacyNotificationChannels();

  assert.equal(current.targetNotificationId, 'legacy-target');
  assert.deepEqual(events, ['update-target:null']);

  await useCases.migrateLegacyNotificationChannels();

  assert.equal(current.targetNotificationId, null);
  assert.deepEqual(events, [
    'update-target:null',
    'update-target:null',
    'cancel-one:legacy-target',
    'notification-channel-version:2',
  ]);
});

test('target channel migration rolls back when the legacy notification cannot be cancelled', async () => {
  const events: string[] = [];
  const dependencies = makeDependencies(events);
  const candidate: Reminder = { ...reminder, targetNotificationId: 'legacy-target' };
  let current = candidate;
  let shouldFailCancellation = true;
  dependencies.reminders.listActive = async () => [current];
  dependencies.notifications.getLegacyScheduledNotificationIds = async () =>
    new Set(['legacy-target']);
  dependencies.notifications.scheduleTarget = async () => {
    events.push('schedule-target');
    return { status: 'scheduled', notificationId: 'new-target' };
  };
  dependencies.reminders.updateTargetSchedule = async (_id, update) => {
    events.push(`update-target:${update.targetNotificationId ?? 'null'}`);
    current = { ...current, ...update };
    return current;
  };
  dependencies.notifications.cancelOne = async (notificationId) => {
    events.push(`cancel-one:${notificationId ?? 'null'}`);
    if (notificationId === 'legacy-target' && shouldFailCancellation) {
      shouldFailCancellation = false;
      throw new Error('cancel failed');
    }
  };

  const useCases = createReminderUseCases(dependencies);
  await useCases.migrateLegacyNotificationChannels();

  assert.equal(current.targetNotificationId, 'legacy-target');
  assert.deepEqual(events, [
    'schedule-target',
    'update-target:new-target',
    'cancel-one:legacy-target',
    'cancel-one:new-target',
    'update-target:legacy-target',
  ]);

  await useCases.migrateLegacyNotificationChannels();

  assert.equal(current.targetNotificationId, 'new-target');
  assert.deepEqual(events, [
    'schedule-target',
    'update-target:new-target',
    'cancel-one:legacy-target',
    'cancel-one:new-target',
    'update-target:legacy-target',
    'schedule-target',
    'update-target:new-target',
    'cancel-one:legacy-target',
    'notification-channel-version:2',
  ]);
});

test('previous channel migration rolls back when the legacy notification cannot be cancelled', async () => {
  const events: string[] = [];
  const dependencies = makeDependencies(events);
  const candidate: Reminder = { ...reminder, previousNotificationId: 'legacy-previous' };
  let current = candidate;
  let shouldFailCancellation = true;
  dependencies.reminders.listActive = async () => [current];
  dependencies.notifications.getLegacyScheduledNotificationIds = async () =>
    new Set(['legacy-previous']);
  dependencies.notifications.schedulePrevious = async () => {
    events.push('schedule-previous');
    return { status: 'scheduled', notificationId: 'new-previous' };
  };
  dependencies.reminders.updatePreviousSchedule = async (_id, update) => {
    events.push(`update-previous:${update.previousNotificationId ?? 'null'}`);
    current = { ...current, ...update };
    return current;
  };
  dependencies.notifications.cancelOne = async (notificationId) => {
    events.push(`cancel-one:${notificationId ?? 'null'}`);
    if (notificationId === 'legacy-previous' && shouldFailCancellation) {
      shouldFailCancellation = false;
      throw new Error('cancel failed');
    }
  };

  const useCases = createReminderUseCases(dependencies);
  await useCases.migrateLegacyNotificationChannels();

  assert.equal(current.previousNotificationId, 'legacy-previous');
  assert.deepEqual(events, [
    'schedule-previous',
    'update-previous:new-previous',
    'cancel-one:legacy-previous',
    'cancel-one:new-previous',
    'update-previous:legacy-previous',
  ]);

  await useCases.migrateLegacyNotificationChannels();

  assert.equal(current.previousNotificationId, 'new-previous');
  assert.deepEqual(events, [
    'schedule-previous',
    'update-previous:new-previous',
    'cancel-one:legacy-previous',
    'cancel-one:new-previous',
    'update-previous:legacy-previous',
    'schedule-previous',
    'update-previous:new-previous',
    'cancel-one:legacy-previous',
    'notification-channel-version:2',
  ]);
});

test('version 1 notification channels migrate to version 2 and clean up legacy channels only when complete', async () => {
  const events: string[] = [];
  const dependencies = makeDependencies(events);
  let version = 1;
  dependencies.notificationChannelMigration = {
    getVersion: async () => version,
    setVersion: async (nextVersion) => {
      version = nextVersion;
      events.push(`notification-channel-version:${nextVersion}`);
    },
  };
  const candidate: Reminder = { ...reminder, targetNotificationId: 'legacy-default' };
  let current = candidate;
  dependencies.reminders.listActive = async () => [current];
  dependencies.reminders.updateTargetSchedule = async (_id, update) => {
    current = { ...current, ...update };
    events.push(`update-target:${update.targetNotificationId ?? 'null'}`);
    return current;
  };
  dependencies.notifications.getLegacyScheduledNotificationIds = async () =>
    new Set(['legacy-default']);
  let attempts = 0;
  dependencies.notifications.scheduleTarget = async () => {
    attempts += 1;
    if (attempts === 1) {
      return {
        status: 'not-scheduled',
        reason: 'scheduling-failed',
        notificationId: null,
      };
    }
    return { status: 'scheduled', notificationId: 'high-target' };
  };
  dependencies.notifications.deleteLegacyChannels = async () => {
    events.push('delete-legacy-channels');
  };

  const useCases = createReminderUseCases(dependencies);
  await useCases.migrateLegacyNotificationChannels();
  assert.equal(version, 1);
  assert.deepEqual(events, []);

  await useCases.migrateLegacyNotificationChannels();
  assert.equal(version, 2);
  assert.deepEqual(events, [
    'update-target:high-target',
    'cancel-one:legacy-default',
    'delete-legacy-channels',
    'notification-channel-version:2',
  ]);

  await useCases.migrateLegacyNotificationChannels();
  assert.equal(events.length, 4);
});

test('failed legacy channel cleanup remains pending for retry', async () => {
  const events: string[] = [];
  const dependencies = makeDependencies(events);
  let version = 1;
  dependencies.notificationChannelMigration = {
    getVersion: async () => version,
    setVersion: async (nextVersion) => {
      version = nextVersion;
      events.push(`notification-channel-version:${nextVersion}`);
    },
  };
  dependencies.reminders.listActive = async () => [];
  dependencies.notifications.getLegacyScheduledNotificationIds = async () => new Set();
  let deleteAttempts = 0;
  dependencies.notifications.deleteLegacyChannels = async () => {
    deleteAttempts += 1;
    events.push('delete-legacy-channels');
    if (deleteAttempts === 1) {
      throw new Error('channel deletion failed');
    }
  };

  const useCases = createReminderUseCases(dependencies);
  await useCases.migrateLegacyNotificationChannels();
  assert.equal(version, 1);
  assert.deepEqual(events, ['delete-legacy-channels']);

  await useCases.migrateLegacyNotificationChannels();
  assert.equal(version, 2);
  assert.deepEqual(events, [
    'delete-legacy-channels',
    'delete-legacy-channels',
    'notification-channel-version:2',
  ]);
});

test('listVisible includes retained expired reminders regardless of the legacy preference', async () => {
  const events: string[] = [];
  const dependencies = makeDependencies(events);
  const expiredReminder = { ...reminder, status: 'expired' as const };
  let autoDeleteEnabled = true;
  dependencies.settings.get = async () => ({
    id: 'default',
    previousNotifyTime: '20:00',
    defaultTargetTime: '08:00',
    noonTargetTime: '12:00',
    eveningTargetTime: '18:00',
    nightTargetTime: '20:00',
    autoDeleteEnabled,
    notificationPermissionIntroSeen: false,
    raiseToSpeakEnabled: false,
    raiseToSpeakIntroSeen: false,
    raiseToSpeakOnboardingCompleted: false,
    analyticsConsent: 'unknown',
    theme: 'sky',
    homeViewMode: 'bubble',
  });
  dependencies.reminders.listVisible = async (includeExpired) => {
    events.push(`list-visible:${includeExpired}`);
    return includeExpired ? [reminder, expiredReminder] : [reminder];
  };
  const useCases = createReminderUseCases(dependencies);

  const autoDeleteResult = await useCases.listVisible(new Date('2026-07-15T00:00:00.000Z'));

  autoDeleteEnabled = false;
  const retainedResult = await useCases.listVisible(new Date('2026-07-15T00:00:00.000Z'));

  assert.deepEqual(autoDeleteResult, [reminder, expiredReminder]);
  assert.deepEqual(retainedResult, [reminder, expiredReminder]);
  assert.deepEqual(events, ['list-visible:true', 'list-visible:true']);
});

test('cleanup retains expired reminders without cancelling notifications when auto-delete is disabled', async () => {
  const events: string[] = [];
  const dependencies = makeDependencies(events);
  dependencies.settings.get = async () => ({
    id: 'default',
    previousNotifyTime: '20:00',
    defaultTargetTime: '08:00',
    noonTargetTime: '12:00',
    eveningTargetTime: '18:00',
    nightTargetTime: '20:00',
    autoDeleteEnabled: false,
    notificationPermissionIntroSeen: false,
    raiseToSpeakEnabled: false,
    raiseToSpeakIntroSeen: false,
    raiseToSpeakOnboardingCompleted: false,
    analyticsConsent: 'unknown',
    theme: 'sky',
    homeViewMode: 'bubble',
  });

  const result = await createReminderUseCases(dependencies).cleanup(
    new Date('2026-07-15T00:00:00.000Z'),
  );

  assert.equal(result, 1);
  assert.deepEqual(events, ['mark-expired', 'widget']);
});

test('cleanup leaves already retained reminders untouched even with legacy auto-delete enabled', async () => {
  const events: string[] = [];
  const dependencies = makeDependencies(events);
  dependencies.reminders.listExpired = async () => [];
  dependencies.reminders.listRetainedExpired = async () => [
    { ...reminder, status: 'expired' as const },
  ];

  const result = await createReminderUseCases(dependencies).cleanup(
    new Date('2026-07-15T00:00:00.000Z'),
  );

  assert.equal(result, 0);
  assert.deepEqual(events, []);
});

test('expiry keeps the original reminder available and does not create deletion notices', async () => {
  const useCases = createReminderUseCases(makeDependencies([]));
  await useCases.cleanup(new Date('2026-07-15T00:00:00.000Z'));
  assert.deepEqual(await useCases.listDepartureNotices(), []);
  assert.equal((await useCases.listVisible())[0]?.title, reminder.title);
});

function createDeferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

test('concurrent retryPendingNotifications calls execute sequentially without scheduling duplicate notifications', async () => {
  const events: string[] = [];
  const dependencies = makeDependencies(events);
  const now = new Date(2030, 0, 1, 10);
  let current: Reminder = {
    ...reminder,
    targetAt: new Date(2030, 0, 3, 8).toISOString(),
    targetNotifyAt: new Date(2030, 0, 3, 8).toISOString(),
    previousNotifyAt: new Date(2030, 0, 2, 20).toISOString(),
    expiresAt: new Date(2030, 0, 3, 8).toISOString(),
    previousNotificationId: null,
    targetNotificationId: null,
  };
  let scheduleTargetCalls = 0;
  let schedulePreviousCalls = 0;
  const firstTargetStarted = createDeferred();
  const firstTargetGate = createDeferred();

  dependencies.reminders.listActive = async () => [{ ...current }];
  dependencies.reminders.updateTargetSchedule = async (_id, update) => {
    events.push(`update-target:${update.targetNotificationId ?? 'null'}`);
    current = { ...current, ...update };
    return { ...current };
  };
  dependencies.reminders.updatePreviousSchedule = async (_id, update) => {
    events.push(`update-previous:${update.previousNotificationId ?? 'null'}`);
    current = { ...current, ...update };
    return { ...current };
  };
  dependencies.notifications.scheduleTarget = async () => {
    scheduleTargetCalls += 1;
    events.push(`schedule-target:${scheduleTargetCalls}`);
    if (scheduleTargetCalls === 1) {
      firstTargetStarted.resolve();
      await firstTargetGate.promise;
    }
    return { status: 'scheduled', notificationId: 'new-target' };
  };
  dependencies.notifications.schedulePrevious = async () => {
    schedulePreviousCalls += 1;
    events.push(`schedule-previous:${schedulePreviousCalls}`);
    return { status: 'scheduled', notificationId: 'new-previous' };
  };

  const useCases = createReminderUseCases(dependencies);
  const firstRetry = useCases.retryPendingNotifications(now);
  await firstTargetStarted.promise;
  const secondRetry = useCases.retryPendingNotifications(now);
  await Promise.resolve();

  firstTargetGate.resolve();
  const [firstResult, secondResult] = await Promise.all([firstRetry, secondRetry]);

  assert.equal(scheduleTargetCalls, 1);
  assert.equal(schedulePreviousCalls, 1);
  assert.deepEqual(firstResult, { scheduled: 2, remaining: 0 });
  assert.deepEqual(secondResult, { scheduled: 0, remaining: 0 });
  assert.equal(current.targetNotificationId, 'new-target');
  assert.equal(current.previousNotificationId, 'new-previous');
  assert.deepEqual(events, [
    'schedule-target:1',
    'update-target:new-target',
    'schedule-previous:1',
    'update-previous:new-previous',
  ]);
});

test('queued retryPendingNotifications still retries after permission is granted mid-flight', async () => {
  const events: string[] = [];
  const dependencies = makeDependencies(events);
  const now = new Date(2030, 0, 1, 10);
  let current: Reminder = {
    ...reminder,
    targetAt: new Date(2030, 0, 3, 8).toISOString(),
    targetNotifyAt: new Date(2030, 0, 3, 8).toISOString(),
    previousNotifyAt: new Date(2030, 0, 2, 20).toISOString(),
    expiresAt: new Date(2030, 0, 3, 8).toISOString(),
    previousNotificationId: null,
    targetNotificationId: null,
  };
  let permissionGranted = false;
  let previousAttempts = 0;
  const firstAttemptStarted = createDeferred();
  const firstAttemptGate = createDeferred();

  dependencies.reminders.listActive = async () => [{ ...current }];
  dependencies.reminders.updateTargetSchedule = async (_id, update) => {
    current = { ...current, ...update };
    return { ...current };
  };
  dependencies.reminders.updatePreviousSchedule = async (_id, update) => {
    current = { ...current, ...update };
    return { ...current };
  };
  dependencies.notifications.scheduleTarget = async () => {
    if (!permissionGranted) {
      return {
        status: 'not-scheduled',
        reason: 'notification-permission-denied',
        notificationId: null,
      };
    }
    return { status: 'scheduled', notificationId: 'granted-target' };
  };
  dependencies.notifications.schedulePrevious = async () => {
    previousAttempts += 1;
    const wasGranted = permissionGranted;
    if (previousAttempts === 1) {
      firstAttemptStarted.resolve();
      await firstAttemptGate.promise;
    }
    if (!wasGranted) {
      return {
        status: 'not-scheduled',
        reason: 'notification-permission-denied',
        notificationId: null,
      };
    }
    return { status: 'scheduled', notificationId: 'granted-previous' };
  };

  const useCases = createReminderUseCases(dependencies);
  const firstRetry = useCases.retryPendingNotifications(now);
  await firstAttemptStarted.promise;
  const secondRetry = useCases.retryPendingNotifications(now);
  await Promise.resolve();

  permissionGranted = true;
  firstAttemptGate.resolve();
  const [firstResult, secondResult] = await Promise.all([firstRetry, secondRetry]);

  assert.deepEqual(firstResult, { scheduled: 0, remaining: 2 });
  assert.deepEqual(secondResult, { scheduled: 2, remaining: 0 });
  assert.equal(current.targetNotificationId, 'granted-target');
  assert.equal(current.previousNotificationId, 'granted-previous');
});

test('notification sync queue recovers when retryPendingNotifications throws unexpectedly', async () => {
  const dependencies = makeDependencies([]);
  const now = new Date(2030, 0, 1, 10);
  let current: Reminder = {
    ...reminder,
    targetAt: new Date(2030, 0, 3, 8).toISOString(),
    targetNotifyAt: new Date(2030, 0, 3, 8).toISOString(),
    previousNotifyAt: new Date(2030, 0, 2, 20).toISOString(),
    expiresAt: new Date(2030, 0, 3, 8).toISOString(),
    previousNotificationId: null,
    targetNotificationId: null,
  };
  let listCalls = 0;
  const firstListGate = createDeferred();

  dependencies.reminders.listActive = async () => {
    listCalls += 1;
    if (listCalls === 1) {
      await firstListGate.promise;
      throw new Error('database busy');
    }
    return [{ ...current }];
  };
  dependencies.reminders.updateTargetSchedule = async (_id, update) => {
    current = { ...current, ...update };
    return { ...current };
  };
  dependencies.reminders.updatePreviousSchedule = async (_id, update) => {
    current = { ...current, ...update };
    return { ...current };
  };
  dependencies.notifications.scheduleTarget = async () => ({
    status: 'scheduled',
    notificationId: 'recovered-target',
  });
  dependencies.notifications.schedulePrevious = async () => ({
    status: 'scheduled',
    notificationId: 'recovered-previous',
  });

  const useCases = createReminderUseCases(dependencies);
  const firstRetry = useCases.retryPendingNotifications(now);
  const secondRetry = useCases.retryPendingNotifications(now);
  firstListGate.resolve();

  await assert.rejects(firstRetry, /database busy/);
  const secondResult = await secondRetry;
  assert.deepEqual(secondResult, { scheduled: 2, remaining: 0 });
  assert.equal(current.targetNotificationId, 'recovered-target');
  assert.equal(current.previousNotificationId, 'recovered-previous');
});

test('concurrent migrateLegacyNotificationChannels calls run sequentially and migrate once', async () => {
  const events: string[] = [];
  const dependencies = makeDependencies(events);
  let version = 1;
  let current: Reminder = {
    ...reminder,
    previousNotificationId: 'legacy-previous',
    targetNotificationId: 'legacy-target',
  };
  let legacyLookupCalls = 0;
  let scheduleTargetCalls = 0;
  let schedulePreviousCalls = 0;
  let deleteChannelsCalls = 0;
  let setVersionCalls = 0;
  const targetMigrationStarted = createDeferred();
  const targetMigrationGate = createDeferred();

  dependencies.notificationChannelMigration = {
    getVersion: async () => version,
    setVersion: async (nextVersion) => {
      setVersionCalls += 1;
      version = nextVersion;
      events.push(`notification-channel-version:${nextVersion}`);
    },
  };
  dependencies.reminders.listActive = async () => [{ ...current }];
  dependencies.reminders.updateTargetSchedule = async (_id, update) => {
    current = { ...current, ...update };
    events.push(`update-target:${update.targetNotificationId ?? 'null'}`);
    return { ...current };
  };
  dependencies.reminders.updatePreviousSchedule = async (_id, update) => {
    current = { ...current, ...update };
    events.push(`update-previous:${update.previousNotificationId ?? 'null'}`);
    return { ...current };
  };
  dependencies.notifications.getLegacyScheduledNotificationIds = async () => {
    legacyLookupCalls += 1;
    return new Set(['legacy-previous', 'legacy-target']);
  };
  dependencies.notifications.scheduleTarget = async () => {
    scheduleTargetCalls += 1;
    if (scheduleTargetCalls === 1) {
      targetMigrationStarted.resolve();
      await targetMigrationGate.promise;
    }
    return { status: 'scheduled', notificationId: 'new-target' };
  };
  dependencies.notifications.schedulePrevious = async () => {
    schedulePreviousCalls += 1;
    return { status: 'scheduled', notificationId: 'new-previous' };
  };
  dependencies.notifications.deleteLegacyChannels = async () => {
    deleteChannelsCalls += 1;
    events.push('delete-legacy-channels');
  };

  const useCases = createReminderUseCases(dependencies);
  const firstMigration = useCases.migrateLegacyNotificationChannels();
  await targetMigrationStarted.promise;
  const secondMigration = useCases.migrateLegacyNotificationChannels();
  await Promise.resolve();

  targetMigrationGate.resolve();
  await Promise.all([firstMigration, secondMigration]);

  assert.equal(version, 2);
  assert.equal(legacyLookupCalls, 1);
  assert.equal(scheduleTargetCalls, 1);
  assert.equal(schedulePreviousCalls, 1);
  assert.equal(deleteChannelsCalls, 1);
  assert.equal(setVersionCalls, 1);
  assert.equal(current.targetNotificationId, 'new-target');
  assert.equal(current.previousNotificationId, 'new-previous');
  assert.deepEqual(events, [
    'update-target:new-target',
    'cancel-one:legacy-target',
    'update-previous:new-previous',
    'cancel-one:legacy-previous',
    'delete-legacy-channels',
    'notification-channel-version:2',
  ]);
});

test('concurrent migrateLegacyNotificationChannels and retryPendingNotifications serialize cleanly without duplicates', async () => {
  const events: string[] = [];
  const dependencies = makeDependencies(events);
  const now = new Date(2030, 0, 1, 10);
  let version = 1;
  let current: Reminder = {
    ...reminder,
    targetAt: new Date(2030, 0, 3, 8).toISOString(),
    targetNotifyAt: new Date(2030, 0, 3, 8).toISOString(),
    previousNotifyAt: new Date(2030, 0, 2, 20).toISOString(),
    expiresAt: new Date(2030, 0, 3, 8).toISOString(),
    previousNotificationId: null,
    targetNotificationId: 'legacy-target',
  };
  let scheduleTargetCalls = 0;
  let schedulePreviousCalls = 0;
  const migrationStarted = createDeferred();
  const migrationGate = createDeferred();

  dependencies.notificationChannelMigration = {
    getVersion: async () => version,
    setVersion: async (nextVersion) => {
      version = nextVersion;
      events.push(`notification-channel-version:${nextVersion}`);
    },
  };
  dependencies.reminders.listActive = async () => [{ ...current }];
  dependencies.reminders.updateTargetSchedule = async (_id, update) => {
    current = { ...current, ...update };
    events.push(`update-target:${update.targetNotificationId ?? 'null'}`);
    return { ...current };
  };
  dependencies.reminders.updatePreviousSchedule = async (_id, update) => {
    current = { ...current, ...update };
    events.push(`update-previous:${update.previousNotificationId ?? 'null'}`);
    return { ...current };
  };
  dependencies.notifications.getLegacyScheduledNotificationIds = async () =>
    new Set(['legacy-target']);
  dependencies.notifications.scheduleTarget = async () => {
    scheduleTargetCalls += 1;
    events.push('schedule-target');
    if (scheduleTargetCalls === 1) {
      migrationStarted.resolve();
      await migrationGate.promise;
    }
    return { status: 'scheduled', notificationId: 'new-target' };
  };
  dependencies.notifications.schedulePrevious = async () => {
    schedulePreviousCalls += 1;
    events.push('schedule-previous');
    return { status: 'scheduled', notificationId: 'new-previous' };
  };

  const useCases = createReminderUseCases(dependencies);
  const migration = useCases.migrateLegacyNotificationChannels();
  await migrationStarted.promise;
  const retry = useCases.retryPendingNotifications(now);
  await Promise.resolve();

  migrationGate.resolve();
  const [, retryResult] = await Promise.all([migration, retry]);

  assert.equal(scheduleTargetCalls, 1);
  assert.equal(schedulePreviousCalls, 1);
  assert.deepEqual(retryResult, { scheduled: 1, remaining: 0 });
  assert.equal(current.targetNotificationId, 'new-target');
  assert.equal(current.previousNotificationId, 'new-previous');
  const migrationDoneIndex = events.indexOf('notification-channel-version:2');
  const retryScheduleIndex = events.indexOf('schedule-previous');
  assert.ok(
    migrationDoneIndex >= 0,
    `Expected migration version update event, got: ${events.join(', ')}`,
  );
  assert.ok(retryScheduleIndex >= 0, `Expected retry schedule event, got: ${events.join(', ')}`);
  assert.ok(
    migrationDoneIndex < retryScheduleIndex,
    `Expected migration to complete before retry, got: ${events.join(', ')}`,
  );
});

test('retryPendingNotifications waits for in-flight create and updatePreviousNotifyTime without duplicating notifications', async () => {
  const createEvents: string[] = [];
  const createDeps = makeDependencies(createEvents);
  const createNow = new Date('2026-07-12T09:00:00+09:00');
  let storedReminders: Reminder[] = [];
  let createScheduleCalls = 0;
  let retryTargetCalls = 0;
  let retryPreviousCalls = 0;
  const createScheduleStarted = createDeferred();
  const createScheduleGate = createDeferred();

  createDeps.reminders.listActive = async () => storedReminders.map((item) => ({ ...item }));
  createDeps.reminders.insert = async (draft) => {
    const inserted: Reminder = {
      ...reminder,
      ...draft,
      previousNotificationId: null,
      targetNotificationId: null,
    };
    storedReminders = [inserted];
    createEvents.push('insert');
    return { ...inserted };
  };
  createDeps.reminders.updateNotificationIds = async (id, ids) => {
    storedReminders = storedReminders.map((item) => (item.id === id ? { ...item, ...ids } : item));
    createEvents.push('notification-ids');
    return storedReminders[0] ? { ...storedReminders[0] } : null;
  };
  createDeps.notifications.schedule = async () => {
    createScheduleCalls += 1;
    createEvents.push('schedule');
    createScheduleStarted.resolve();
    await createScheduleGate.promise;
    return scheduledNotification;
  };
  createDeps.notifications.scheduleTarget = async () => {
    retryTargetCalls += 1;
    return { status: 'scheduled', notificationId: 'dup-target' };
  };
  createDeps.notifications.schedulePrevious = async () => {
    retryPreviousCalls += 1;
    return { status: 'scheduled', notificationId: 'dup-previous' };
  };

  const createUseCases = createReminderUseCases(createDeps);
  const creation = createUseCases.create(
    { title: 'Pay rent', dateOffset: 2, targetTime: '08:00' },
    { now: createNow },
  );
  await createScheduleStarted.promise;
  const retryDuringCreate = createUseCases.retryPendingNotifications(createNow);
  await Promise.resolve();

  createScheduleGate.resolve();
  const [createdResult, retryDuringCreateResult] = await Promise.all([creation, retryDuringCreate]);

  assert.equal(createScheduleCalls, 1);
  assert.equal(retryTargetCalls, 0);
  assert.equal(retryPreviousCalls, 0);
  assert.deepEqual(retryDuringCreateResult, { scheduled: 0, remaining: 0 });
  assert.equal(createdResult.reminder.targetNotificationId, 'target');
  assert.equal(storedReminders[0]?.targetNotificationId, 'target');
  assert.equal(storedReminders[0]?.previousNotificationId, 'previous');

  const updateEvents: string[] = [];
  const updateDeps = makeDependencies(updateEvents);
  const updateNow = new Date(2030, 0, 1, 10);
  let current: Reminder = {
    ...reminder,
    targetAt: new Date(2030, 0, 3, 8).toISOString(),
    targetNotifyAt: new Date(2030, 0, 3, 8).toISOString(),
    previousNotifyAt: new Date(2030, 0, 2, 20).toISOString(),
    expiresAt: new Date(2030, 0, 3, 8).toISOString(),
    previousNotificationId: 'old-previous',
    targetNotificationId: 'existing-target',
  };
  let schedulePreviousCalls = 0;
  const updateStarted = createDeferred();
  const updateGate = createDeferred();

  updateDeps.reminders.listActive = async () => [{ ...current }];
  updateDeps.reminders.updatePreviousSchedule = async (_id, update) => {
    current = { ...current, ...update };
    updateEvents.push(`update-previous:${update.previousNotificationId ?? 'null'}`);
    return { ...current };
  };
  updateDeps.notifications.schedulePrevious = async () => {
    schedulePreviousCalls += 1;
    updateEvents.push(`schedule-previous:${schedulePreviousCalls}`);
    if (schedulePreviousCalls === 1) {
      updateStarted.resolve();
      await updateGate.promise;
    }
    return { status: 'scheduled', notificationId: 'updated-previous' };
  };

  const updateUseCases = createReminderUseCases(updateDeps);
  const previousUpdate = updateUseCases.updatePreviousNotifyTime('18:00', { now: updateNow });
  await updateStarted.promise;
  const retryDuringUpdate = updateUseCases.retryPendingNotifications(updateNow);
  await Promise.resolve();

  updateGate.resolve();
  const [, retryDuringUpdateResult] = await Promise.all([previousUpdate, retryDuringUpdate]);

  assert.equal(schedulePreviousCalls, 1);
  assert.deepEqual(retryDuringUpdateResult, { scheduled: 0, remaining: 0 });
  assert.equal(current.previousNotificationId, 'updated-previous');
});

test('create captures requestedAt before waiting in the queue across local midnight', async (t) => {
  const dependencies = makeDependencies([]);
  const initialTime = new Date(2030, 0, 1, 23, 58, 0);
  t.mock.timers.enable({ apis: ['Date'], now: initialTime });

  try {
    const blockingReminder: Reminder = {
      ...reminder,
      id: 'blocking',
      targetAt: new Date(2030, 0, 3, 8).toISOString(),
      targetNotifyAt: new Date(2030, 0, 3, 8).toISOString(),
      previousNotifyAt: new Date(2030, 0, 2, 20).toISOString(),
      expiresAt: new Date(2030, 0, 3, 8).toISOString(),
      previousNotificationId: 'existing-previous',
      targetNotificationId: null,
    };
    const listActiveNowTimestamps: string[] = [];
    let listCallCount = 0;
    const retryStarted = createDeferred();
    const retryGate = createDeferred();

    dependencies.reminders.listActive = async (nowArg) => {
      listCallCount += 1;
      listActiveNowTimestamps.push(nowArg?.toISOString() ?? 'undefined');
      return listCallCount === 1 ? [{ ...blockingReminder }] : [];
    };
    dependencies.notifications.scheduleTarget = async () => {
      retryStarted.resolve();
      await retryGate.promise;
      return { status: 'scheduled', notificationId: 'blocking-target' };
    };

    const useCases = createReminderUseCases(dependencies);
    const retry = useCases.retryPendingNotifications(initialTime);
    await retryStarted.promise;

    const creation = useCases.create({
      title: 'Late task',
      dateOffset: 1,
      targetTime: '08:00',
    });

    t.mock.timers.tick(2 * 60 * 1000);
    retryGate.resolve();

    const [, created] = await Promise.all([retry, creation]);

    assert.equal(created.reminder.targetAt, new Date(2030, 0, 2, 8, 0, 0).toISOString());
    assert.equal(listActiveNowTimestamps[1], initialTime.toISOString());
  } finally {
    t.mock.timers.reset();
  }
});

test('create rejects when target time passes while waiting in the queue', async (t) => {
  const dependencies = makeDependencies([]);
  const initialTime = new Date(2030, 0, 1, 23, 58, 0);
  t.mock.timers.enable({ apis: ['Date'], now: initialTime });

  try {
    let insertCalled = false;
    const originalInsert = dependencies.reminders.insert;
    dependencies.reminders.insert = async (input) => {
      insertCalled = true;
      return originalInsert(input);
    };

    const retryStarted = createDeferred();
    const retryGate = createDeferred();
    dependencies.reminders.listActive = async () => [
      {
        ...reminder,
        id: 'blocking',
        targetAt: new Date(2030, 0, 3, 8).toISOString(),
        targetNotifyAt: new Date(2030, 0, 3, 8).toISOString(),
        previousNotifyAt: new Date(2030, 0, 2, 20).toISOString(),
        expiresAt: new Date(2030, 0, 3, 8).toISOString(),
        previousNotificationId: 'existing-previous',
        targetNotificationId: null,
      },
    ];
    dependencies.notifications.scheduleTarget = async () => {
      retryStarted.resolve();
      await retryGate.promise;
      return { status: 'scheduled', notificationId: 'blocking-target' };
    };

    const useCases = createReminderUseCases(dependencies);
    const retry = useCases.retryPendingNotifications(initialTime);
    await retryStarted.promise;

    const creation = useCases.create({
      title: 'Expired in queue',
      dateOffset: 0,
      targetTime: '23:59',
    });

    t.mock.timers.tick(2 * 60 * 1000);
    retryGate.resolve();

    await assert.rejects(creation, /Reminder target time must be in the future/);
    await retry;
    assert.equal(insertCalled, false);
  } finally {
    t.mock.timers.reset();
  }
});

test('create evaluates proAccess state inside the queued task', async () => {
  const events: string[] = [];
  const dependencies = makeDependencies(events);
  const now = new Date('2026-07-12T09:00:00+09:00');
  let accessState: 'free' | 'pro' = 'pro';
  const blockingReminder: Reminder = {
    ...reminder,
    id: 'blocking',
    targetAt: new Date(2030, 0, 3, 8).toISOString(),
    targetNotifyAt: new Date(2030, 0, 3, 8).toISOString(),
    previousNotifyAt: new Date(2030, 0, 2, 20).toISOString(),
    expiresAt: new Date(2030, 0, 3, 8).toISOString(),
    previousNotificationId: 'existing-previous',
    targetNotificationId: null,
  };
  let listCallCount = 0;
  const retryStarted = createDeferred();
  const retryGate = createDeferred();

  dependencies.proAccess.getState = async () => accessState;
  dependencies.reminders.listActive = async () => {
    listCallCount += 1;
    return listCallCount === 1
      ? [{ ...blockingReminder }]
      : makeActiveReminders(FREE_ACTIVE_REMINDER_LIMIT);
  };
  dependencies.notifications.scheduleTarget = async () => {
    retryStarted.resolve();
    await retryGate.promise;
    return { status: 'scheduled', notificationId: 'blocking-target' };
  };

  const useCases = createReminderUseCases(dependencies);
  const retry = useCases.retryPendingNotifications(now);
  await retryStarted.promise;

  const creation = useCases.create(
    { title: 'Seventh reminder', dateOffset: 2, targetTime: '08:00' },
    { now },
  );
  const creationRejection = assert.rejects(creation, ActiveReminderLimitReachedError);

  accessState = 'free';
  retryGate.resolve();

  await Promise.all([retry, creationRejection]);
  assert.equal(events.includes('insert'), false);
  assert.equal(events.includes('schedule'), false);
  assert.equal(events.includes('widget'), false);
});

test('deleteMany waits for all started cancellations to settle before rejecting and releasing the queue', async () => {
  const events: string[] = [];
  const dependencies = makeDependencies(events);
  const store = new Map<string, Reminder>([
    ['reminder-a', { ...reminder, id: 'reminder-a', targetNotificationId: 'target-a' }],
    ['reminder-b', { ...reminder, id: 'reminder-b', targetNotificationId: 'target-b' }],
  ]);
  const cancelBStarted = createDeferred();
  const cancelBGate = createDeferred();

  dependencies.reminders.getById = async (id) => {
    const found = store.get(id);
    return found ? { ...found } : null;
  };
  dependencies.reminders.updateNotificationIds = async (id, ids) => {
    const current = store.get(id);
    if (!current) return null;
    const updated = { ...current, ...ids };
    store.set(id, updated);
    events.push(`update-ids:${id}:${ids.targetNotificationId ?? 'null'}`);
    return { ...updated };
  };
  dependencies.notifications.cancelOne = async (notificationId) => {
    events.push(`cancel-start:${notificationId ?? 'null'}`);
    if (notificationId === 'target-a') {
      throw new Error('cancel A failed');
    }
    if (notificationId === 'target-b') {
      cancelBStarted.resolve();
      await cancelBGate.promise;
      events.push(`cancel-end:${notificationId}`);
    }
  };
  dependencies.notifications.cancel = async (candidate) => {
    events.push(`follow-up-cancel:${candidate.id}:${candidate.targetNotificationId ?? 'null'}`);
  };
  dependencies.reminders.deleteMany = async () => {
    events.push('delete-many');
  };

  const useCases = createReminderUseCases(dependencies);
  let bulkDeleteSettled = false;
  const bulkDelete = useCases.deleteMany(['reminder-a', 'reminder-b']).finally(() => {
    bulkDeleteSettled = true;
  });
  const bulkDeleteRejection = assert.rejects(bulkDelete, /cancel A failed/);
  const followUpDelete = useCases.delete('reminder-b');

  await cancelBStarted.promise;
  await new Promise<void>((resolve) => setImmediate(resolve));

  assert.equal(bulkDeleteSettled, false);
  assert.equal(
    events.some((event) => event.startsWith('follow-up-cancel:')),
    false,
  );
  assert.equal(events.includes('delete-many'), false);

  cancelBGate.resolve();
  await Promise.all([bulkDeleteRejection, followUpDelete]);

  assert.equal(events.includes('delete-many'), false);
  const firstCancelEnd = events.indexOf('cancel-end:target-b');
  const clearedIds = events.indexOf('update-ids:reminder-b:null');
  const followUpCancel = events.indexOf('follow-up-cancel:reminder-b:null');
  assert.ok(firstCancelEnd >= 0);
  assert.ok(clearedIds > firstCancelEnd);
  assert.ok(followUpCancel > clearedIds);
});

test('deleteMany keeps clearing other cancelled notification ids and rethrows cancellation error when one DB cleanup fails', async () => {
  const events: string[] = [];
  const dependencies = makeDependencies(events);
  const store = new Map<string, Reminder>([
    ['reminder-a', { ...reminder, id: 'reminder-a', targetNotificationId: 'target-a' }],
    ['reminder-b', { ...reminder, id: 'reminder-b', targetNotificationId: 'target-b' }],
    ['reminder-c', { ...reminder, id: 'reminder-c', targetNotificationId: 'target-c' }],
  ]);

  dependencies.reminders.getById = async (id) => {
    const found = store.get(id);
    return found ? { ...found } : null;
  };
  dependencies.reminders.updateNotificationIds = async (id, ids) => {
    events.push(`update-ids:${id}`);
    if (id === 'reminder-a') {
      throw new Error('database busy');
    }
    const current = store.get(id);
    if (!current) return null;
    const updated = { ...current, ...ids };
    store.set(id, updated);
    return { ...updated };
  };
  dependencies.notifications.cancelOne = async (notificationId) => {
    if (notificationId === 'target-c') {
      throw new Error('cancel C failed');
    }
  };

  await assert.rejects(
    createReminderUseCases(dependencies).deleteMany(['reminder-a', 'reminder-b', 'reminder-c']),
    /cancel C failed/,
  );

  assert.equal(store.get('reminder-b')?.targetNotificationId, null);
  assert.equal(store.get('reminder-c')?.targetNotificationId, 'target-c');
  assert.deepEqual(events, ['update-ids:reminder-a', 'update-ids:reminder-b']);
});

test('retryPendingNotifications recovers future notifications missing from OS even when bulk delete DB cleanup failed, without duplicating OS-scheduled or expired notifications', async () => {
  const events: string[] = [];
  const dependencies = makeDependencies(events);
  const now = new Date(2030, 0, 2, 21, 0, 0);
  const store = new Map<string, Reminder>([
    [
      'reminder-a',
      {
        ...reminder,
        id: 'reminder-a',
        title: 'Future A (DB cleanup fails)',
        targetAt: new Date(2030, 0, 4, 8, 0, 0).toISOString(),
        previousNotifyAt: new Date(2030, 0, 3, 20, 0, 0).toISOString(),
        targetNotifyAt: new Date(2030, 0, 4, 8, 0, 0).toISOString(),
        expiresAt: new Date(2030, 0, 4, 8, 0, 0).toISOString(),
        previousNotificationId: 'prev-a',
        targetNotificationId: 'target-a',
      },
    ],
    [
      'reminder-past-prev',
      {
        ...reminder,
        id: 'reminder-past-prev',
        title: 'Past previous, future target (DB cleanup fails)',
        targetAt: new Date(2030, 0, 3, 8, 0, 0).toISOString(),
        previousNotifyAt: new Date(2030, 0, 2, 20, 0, 0).toISOString(),
        targetNotifyAt: new Date(2030, 0, 3, 8, 0, 0).toISOString(),
        expiresAt: new Date(2030, 0, 3, 8, 0, 0).toISOString(),
        previousNotificationId: 'prev-past',
        targetNotificationId: 'target-keep-in-os',
      },
    ],
    [
      'reminder-b',
      {
        ...reminder,
        id: 'reminder-b',
        title: 'Future B (cancel fails, stays in OS)',
        targetAt: new Date(2030, 0, 5, 8, 0, 0).toISOString(),
        previousNotifyAt: new Date(2030, 0, 4, 20, 0, 0).toISOString(),
        targetNotifyAt: new Date(2030, 0, 5, 8, 0, 0).toISOString(),
        expiresAt: new Date(2030, 0, 5, 8, 0, 0).toISOString(),
        previousNotificationId: 'prev-b',
        targetNotificationId: 'target-b',
      },
    ],
  ]);

  const osScheduledIds = new Set<string>([
    'prev-a',
    'target-a',
    'prev-past',
    'target-keep-in-os',
    'prev-b',
    'target-b',
  ]);
  let permissionGranted = false;
  let nextScheduledId = 0;

  dependencies.reminders.getById = async (id) => {
    const found = store.get(id);
    return found ? { ...found } : null;
  };
  dependencies.reminders.listActive = async (referenceNow = now) =>
    [...store.values()]
      .filter(
        (item) =>
          item.status === 'active' && new Date(item.expiresAt).getTime() > referenceNow.getTime(),
      )
      .map((item) => ({ ...item }));
  dependencies.reminders.updateNotificationIds = async () => {
    throw new Error('database busy');
  };
  dependencies.reminders.updateTargetSchedule = async (id, update) => {
    const current = store.get(id);
    if (!current) return null;
    const updated = { ...current, ...update };
    store.set(id, updated);
    events.push(`update-target:${id}:${update.targetNotificationId ?? 'null'}`);
    return { ...updated };
  };
  dependencies.reminders.updatePreviousSchedule = async (id, update) => {
    const current = store.get(id);
    if (!current) return null;
    const updated = { ...current, ...update };
    store.set(id, updated);
    events.push(`update-previous:${id}:${update.previousNotificationId ?? 'null'}`);
    return { ...updated };
  };
  dependencies.notifications.cancelOne = async (notificationId) => {
    if (
      notificationId === 'target-keep-in-os' ||
      notificationId === 'prev-b' ||
      notificationId === 'target-b'
    ) {
      throw new Error(`cancel failed: ${notificationId}`);
    }
    if (notificationId) {
      osScheduledIds.delete(notificationId);
    }
  };
  dependencies.notifications.getScheduledNotificationIds = async () => new Set(osScheduledIds);
  dependencies.notifications.scheduleTarget = async (candidate, options) => {
    events.push(`schedule-target:${candidate.id}:${options.permissionMode ?? 'undefined'}`);
    if (!permissionGranted) {
      return {
        status: 'not-scheduled',
        reason: 'notification-permission-denied',
        notificationId: null,
      };
    }
    nextScheduledId += 1;
    const notificationId = `recovered-target-${nextScheduledId}`;
    osScheduledIds.add(notificationId);
    return { status: 'scheduled', notificationId };
  };
  dependencies.notifications.schedulePrevious = async (candidate, options) => {
    events.push(`schedule-previous:${candidate.id}:${options.permissionMode ?? 'undefined'}`);
    if (!permissionGranted) {
      return {
        status: 'not-scheduled',
        reason: 'notification-permission-denied',
        notificationId: null,
      };
    }
    nextScheduledId += 1;
    const notificationId = `recovered-prev-${nextScheduledId}`;
    osScheduledIds.add(notificationId);
    return { status: 'scheduled', notificationId };
  };

  const useCases = createReminderUseCases(dependencies);
  await assert.rejects(
    useCases.deleteMany(['reminder-a', 'reminder-past-prev', 'reminder-b']),
    /cancel failed/,
  );

  // DB still holds stale IDs because updateNotificationIds threw database busy,
  // while OS no longer has prev-a, target-a, prev-past.
  assert.equal(store.get('reminder-a')?.previousNotificationId, 'prev-a');
  assert.equal(store.get('reminder-a')?.targetNotificationId, 'target-a');
  assert.deepEqual([...osScheduledIds].sort(), ['prev-b', 'target-b', 'target-keep-in-os']);

  // First retry while permission is denied: checks permission, clears stale future IDs to null,
  // never touches OS-present IDs or expired prev-past.
  events.length = 0;
  const deniedRetry = await useCases.retryPendingNotifications(now);
  assert.deepEqual(deniedRetry, { scheduled: 0, remaining: 2 });
  assert.deepEqual(events, [
    'schedule-target:reminder-a:check-only',
    'update-target:reminder-a:null',
    'schedule-previous:reminder-a:check-only',
    'update-previous:reminder-a:null',
  ]);
  assert.equal(store.get('reminder-a')?.targetNotificationId, null);
  assert.equal(store.get('reminder-a')?.previousNotificationId, null);
  assert.equal(store.get('reminder-b')?.previousNotificationId, 'prev-b');
  assert.equal(store.get('reminder-b')?.targetNotificationId, 'target-b');
  assert.equal(store.get('reminder-past-prev')?.targetNotificationId, 'target-keep-in-os');

  // Second retry after permission is granted: recovers only reminder-a's future notifications.
  events.length = 0;
  permissionGranted = true;
  const recoveredRetry = await useCases.retryPendingNotifications(now);
  assert.deepEqual(recoveredRetry, { scheduled: 2, remaining: 0 });
  assert.deepEqual(events, [
    'schedule-target:reminder-a:check-only',
    'update-target:reminder-a:recovered-target-1',
    'schedule-previous:reminder-a:check-only',
    'update-previous:reminder-a:recovered-prev-2',
  ]);
  assert.equal(store.get('reminder-a')?.targetNotificationId, 'recovered-target-1');
  assert.equal(store.get('reminder-a')?.previousNotificationId, 'recovered-prev-2');
  assert.equal(store.get('reminder-b')?.previousNotificationId, 'prev-b');
  assert.equal(store.get('reminder-b')?.targetNotificationId, 'target-b');
  assert.equal(store.get('reminder-past-prev')?.targetNotificationId, 'target-keep-in-os');

  // Subsequent retry is a no-op with zero duplicate schedules.
  events.length = 0;
  assert.deepEqual(await useCases.retryPendingNotifications(now), { scheduled: 0, remaining: 0 });
  assert.deepEqual(events, []);
});

test('retryPendingNotifications safely falls back when getScheduledNotificationIds fails', async () => {
  const events: string[] = [];
  const dependencies = makeDependencies(events);
  const now = new Date(2030, 0, 2, 10, 0, 0);
  const store = new Map<string, Reminder>([
    [
      'reminder-null',
      {
        ...reminder,
        id: 'reminder-null',
        targetAt: new Date(2030, 0, 4, 8, 0, 0).toISOString(),
        previousNotifyAt: new Date(2030, 0, 3, 20, 0, 0).toISOString(),
        targetNotifyAt: new Date(2030, 0, 4, 8, 0, 0).toISOString(),
        expiresAt: new Date(2030, 0, 4, 8, 0, 0).toISOString(),
        previousNotificationId: null,
        targetNotificationId: null,
      },
    ],
    [
      'reminder-existing',
      {
        ...reminder,
        id: 'reminder-existing',
        targetAt: new Date(2030, 0, 5, 8, 0, 0).toISOString(),
        previousNotifyAt: new Date(2030, 0, 4, 20, 0, 0).toISOString(),
        targetNotifyAt: new Date(2030, 0, 5, 8, 0, 0).toISOString(),
        expiresAt: new Date(2030, 0, 5, 8, 0, 0).toISOString(),
        previousNotificationId: 'existing-prev',
        targetNotificationId: 'existing-target',
      },
    ],
  ]);

  dependencies.reminders.listActive = async () => [...store.values()].map((item) => ({ ...item }));
  dependencies.reminders.updateTargetSchedule = async (id, update) => {
    const current = store.get(id);
    if (!current) return null;
    const updated = { ...current, ...update };
    store.set(id, updated);
    events.push(`update-target:${id}:${update.targetNotificationId ?? 'null'}`);
    return { ...updated };
  };
  dependencies.reminders.updatePreviousSchedule = async (id, update) => {
    const current = store.get(id);
    if (!current) return null;
    const updated = { ...current, ...update };
    store.set(id, updated);
    events.push(`update-previous:${id}:${update.previousNotificationId ?? 'null'}`);
    return { ...updated };
  };
  dependencies.notifications.getScheduledNotificationIds = async () => {
    throw new Error('native inspect unavailable');
  };
  dependencies.notifications.scheduleTarget = async (candidate) => {
    events.push(`schedule-target:${candidate.id}`);
    return { status: 'scheduled', notificationId: 'new-target' };
  };
  dependencies.notifications.schedulePrevious = async (candidate) => {
    events.push(`schedule-previous:${candidate.id}`);
    return { status: 'scheduled', notificationId: 'new-prev' };
  };

  const result = await createReminderUseCases(dependencies).retryPendingNotifications(now);
  assert.deepEqual(result, { scheduled: 2, remaining: 0 });
  assert.deepEqual(events, [
    'schedule-target:reminder-null',
    'update-target:reminder-null:new-target',
    'schedule-previous:reminder-null',
    'update-previous:reminder-null:new-prev',
  ]);
  assert.equal(store.get('reminder-existing')?.previousNotificationId, 'existing-prev');
  assert.equal(store.get('reminder-existing')?.targetNotificationId, 'existing-target');
});

test('retryPendingNotifications cancels newly scheduled target notification when updateTargetSchedule throws, then recovers without duplicates on next retry', async () => {
  const events: string[] = [];
  const dependencies = makeDependencies(events);
  const now = new Date(2030, 0, 2, 10, 0, 0);
  let current: Reminder = {
    ...reminder,
    id: 'reminder-target-db-fail',
    targetAt: new Date(2030, 0, 4, 8, 0, 0).toISOString(),
    previousNotifyAt: new Date(2030, 0, 3, 20, 0, 0).toISOString(),
    targetNotifyAt: new Date(2030, 0, 4, 8, 0, 0).toISOString(),
    expiresAt: new Date(2030, 0, 4, 8, 0, 0).toISOString(),
    previousNotificationId: 'existing-prev',
    targetNotificationId: null,
  };
  const osScheduledIds = new Set<string>(['existing-prev']);
  let targetAttempts = 0;
  let shouldThrowOnPersist = true;

  dependencies.reminders.listActive = async () => [{ ...current }];
  dependencies.reminders.updateTargetSchedule = async (_id, update) => {
    events.push(`update-target:${update.targetNotificationId ?? 'null'}`);
    if (shouldThrowOnPersist) {
      shouldThrowOnPersist = false;
      throw new Error('database busy');
    }
    current = { ...current, ...update };
    return { ...current };
  };
  dependencies.notifications.getScheduledNotificationIds = async () => new Set(osScheduledIds);
  dependencies.notifications.scheduleTarget = async () => {
    targetAttempts += 1;
    const id = `new-target-${targetAttempts}`;
    osScheduledIds.add(id);
    events.push(`schedule-target:${id}`);
    return { status: 'scheduled', notificationId: id };
  };
  dependencies.notifications.cancelOne = async (notificationId) => {
    events.push(`cancel-one:${notificationId ?? 'null'}`);
    if (notificationId) {
      osScheduledIds.delete(notificationId);
    }
  };

  const useCases = createReminderUseCases(dependencies);
  const firstResult = await useCases.retryPendingNotifications(now);

  assert.deepEqual(firstResult, { scheduled: 0, remaining: 1 });
  assert.equal(current.targetNotificationId, null);
  assert.deepEqual([...osScheduledIds], ['existing-prev']);
  assert.deepEqual(events, [
    'schedule-target:new-target-1',
    'update-target:new-target-1',
    'cancel-one:new-target-1',
  ]);

  events.length = 0;
  const secondResult = await useCases.retryPendingNotifications(now);

  assert.deepEqual(secondResult, { scheduled: 1, remaining: 0 });
  assert.equal(current.targetNotificationId, 'new-target-2');
  assert.equal(current.previousNotificationId, 'existing-prev');
  assert.deepEqual([...osScheduledIds].sort(), ['existing-prev', 'new-target-2']);
  assert.deepEqual(events, ['schedule-target:new-target-2', 'update-target:new-target-2']);

  events.length = 0;
  assert.deepEqual(await useCases.retryPendingNotifications(now), { scheduled: 0, remaining: 0 });
  assert.deepEqual(events, []);
});

test('retryPendingNotifications still schedules pending future previous notification when target DB persistence throws, then recovers target without duplicates', async () => {
  const events: string[] = [];
  const dependencies = makeDependencies(events);
  const now = new Date(2030, 0, 2, 10, 0, 0);
  let current: Reminder = {
    ...reminder,
    id: 'reminder-target-fail-previous-ok',
    targetAt: new Date(2030, 0, 4, 8, 0, 0).toISOString(),
    previousNotifyAt: new Date(2030, 0, 3, 20, 0, 0).toISOString(),
    targetNotifyAt: new Date(2030, 0, 4, 8, 0, 0).toISOString(),
    expiresAt: new Date(2030, 0, 4, 8, 0, 0).toISOString(),
    previousNotificationId: null,
    targetNotificationId: null,
  };
  const osScheduledIds = new Set<string>();
  let targetAttempts = 0;
  let previousAttempts = 0;
  let shouldThrowOnTargetPersist = true;

  dependencies.reminders.listActive = async () => [{ ...current }];
  dependencies.reminders.updateTargetSchedule = async (_id, update) => {
    events.push(`update-target:${update.targetNotificationId ?? 'null'}`);
    if (shouldThrowOnTargetPersist) {
      shouldThrowOnTargetPersist = false;
      throw new Error('target DB busy');
    }
    current = { ...current, ...update };
    return { ...current };
  };
  dependencies.reminders.updatePreviousSchedule = async (_id, update) => {
    events.push(`update-previous:${update.previousNotificationId ?? 'null'}`);
    current = { ...current, ...update };
    return { ...current };
  };
  dependencies.notifications.getScheduledNotificationIds = async () => new Set(osScheduledIds);
  dependencies.notifications.scheduleTarget = async () => {
    targetAttempts += 1;
    const id = `new-target-${targetAttempts}`;
    osScheduledIds.add(id);
    events.push(`schedule-target:${id}`);
    return { status: 'scheduled', notificationId: id };
  };
  dependencies.notifications.schedulePrevious = async () => {
    previousAttempts += 1;
    const id = `new-prev-${previousAttempts}`;
    osScheduledIds.add(id);
    events.push(`schedule-previous:${id}`);
    return { status: 'scheduled', notificationId: id };
  };
  dependencies.notifications.cancelOne = async (notificationId) => {
    events.push(`cancel-one:${notificationId ?? 'null'}`);
    if (notificationId) {
      osScheduledIds.delete(notificationId);
    }
  };

  const useCases = createReminderUseCases(dependencies);
  const firstResult = await useCases.retryPendingNotifications(now);

  assert.deepEqual(firstResult, { scheduled: 1, remaining: 1 });
  assert.equal(current.targetNotificationId, null);
  assert.equal(current.previousNotificationId, 'new-prev-1');
  assert.deepEqual([...osScheduledIds], ['new-prev-1']);
  assert.deepEqual(events, [
    'schedule-target:new-target-1',
    'update-target:new-target-1',
    'cancel-one:new-target-1',
    'schedule-previous:new-prev-1',
    'update-previous:new-prev-1',
  ]);

  events.length = 0;
  const secondResult = await useCases.retryPendingNotifications(now);

  assert.deepEqual(secondResult, { scheduled: 1, remaining: 0 });
  assert.equal(current.targetNotificationId, 'new-target-2');
  assert.equal(current.previousNotificationId, 'new-prev-1');
  assert.deepEqual([...osScheduledIds].sort(), ['new-prev-1', 'new-target-2']);
  assert.deepEqual(events, ['schedule-target:new-target-2', 'update-target:new-target-2']);

  events.length = 0;
  assert.deepEqual(await useCases.retryPendingNotifications(now), { scheduled: 0, remaining: 0 });
  assert.deepEqual(events, []);
});

test('retryPendingNotifications cancels newly scheduled previous notification when updatePreviousSchedule throws, then recovers without duplicates on next retry', async () => {
  const events: string[] = [];
  const dependencies = makeDependencies(events);
  const now = new Date(2030, 0, 2, 10, 0, 0);
  let current: Reminder = {
    ...reminder,
    id: 'reminder-previous-db-fail',
    targetAt: new Date(2030, 0, 4, 8, 0, 0).toISOString(),
    previousNotifyAt: new Date(2030, 0, 3, 20, 0, 0).toISOString(),
    targetNotifyAt: new Date(2030, 0, 4, 8, 0, 0).toISOString(),
    expiresAt: new Date(2030, 0, 4, 8, 0, 0).toISOString(),
    previousNotificationId: null,
    targetNotificationId: 'existing-target',
  };
  const osScheduledIds = new Set<string>(['existing-target']);
  let previousAttempts = 0;
  let shouldThrowOnPersist = true;

  dependencies.reminders.listActive = async () => [{ ...current }];
  dependencies.reminders.updatePreviousSchedule = async (_id, update) => {
    events.push(`update-previous:${update.previousNotificationId ?? 'null'}`);
    if (shouldThrowOnPersist) {
      shouldThrowOnPersist = false;
      throw new Error('database busy');
    }
    current = { ...current, ...update };
    return { ...current };
  };
  dependencies.notifications.getScheduledNotificationIds = async () => new Set(osScheduledIds);
  dependencies.notifications.schedulePrevious = async () => {
    previousAttempts += 1;
    const id = `new-prev-${previousAttempts}`;
    osScheduledIds.add(id);
    events.push(`schedule-previous:${id}`);
    return { status: 'scheduled', notificationId: id };
  };
  dependencies.notifications.cancelOne = async (notificationId) => {
    events.push(`cancel-one:${notificationId ?? 'null'}`);
    if (notificationId) {
      osScheduledIds.delete(notificationId);
    }
  };

  const useCases = createReminderUseCases(dependencies);
  const firstResult = await useCases.retryPendingNotifications(now);

  assert.deepEqual(firstResult, { scheduled: 0, remaining: 1 });
  assert.equal(current.previousNotificationId, null);
  assert.deepEqual([...osScheduledIds], ['existing-target']);
  assert.deepEqual(events, [
    'schedule-previous:new-prev-1',
    'update-previous:new-prev-1',
    'cancel-one:new-prev-1',
  ]);

  events.length = 0;
  const secondResult = await useCases.retryPendingNotifications(now);

  assert.deepEqual(secondResult, { scheduled: 1, remaining: 0 });
  assert.equal(current.previousNotificationId, 'new-prev-2');
  assert.equal(current.targetNotificationId, 'existing-target');
  assert.deepEqual([...osScheduledIds].sort(), ['existing-target', 'new-prev-2']);
  assert.deepEqual(events, ['schedule-previous:new-prev-2', 'update-previous:new-prev-2']);

  events.length = 0;
  assert.deepEqual(await useCases.retryPendingNotifications(now), { scheduled: 0, remaining: 0 });
  assert.deepEqual(events, []);
});

test('retryPendingNotifications keeps counting remaining and continues other reminders when compensation cancelOne fails after DB error', async () => {
  const events: string[] = [];
  const dependencies = makeDependencies(events);
  const now = new Date(2030, 0, 2, 10, 0, 0);
  const store = new Map<string, Reminder>([
    [
      'reminder-target-fail',
      {
        ...reminder,
        id: 'reminder-target-fail',
        targetAt: new Date(2030, 0, 4, 8, 0, 0).toISOString(),
        previousNotifyAt: new Date(2030, 0, 3, 20, 0, 0).toISOString(),
        targetNotifyAt: new Date(2030, 0, 4, 8, 0, 0).toISOString(),
        expiresAt: new Date(2030, 0, 4, 8, 0, 0).toISOString(),
        previousNotificationId: 'prev-1',
        targetNotificationId: null,
      },
    ],
    [
      'reminder-previous-fail',
      {
        ...reminder,
        id: 'reminder-previous-fail',
        targetAt: new Date(2030, 0, 5, 8, 0, 0).toISOString(),
        previousNotifyAt: new Date(2030, 0, 4, 20, 0, 0).toISOString(),
        targetNotifyAt: new Date(2030, 0, 5, 8, 0, 0).toISOString(),
        expiresAt: new Date(2030, 0, 5, 8, 0, 0).toISOString(),
        previousNotificationId: null,
        targetNotificationId: 'target-2',
      },
    ],
    [
      'reminder-ok',
      {
        ...reminder,
        id: 'reminder-ok',
        targetAt: new Date(2030, 0, 6, 8, 0, 0).toISOString(),
        previousNotifyAt: new Date(2030, 0, 5, 20, 0, 0).toISOString(),
        targetNotifyAt: new Date(2030, 0, 6, 8, 0, 0).toISOString(),
        expiresAt: new Date(2030, 0, 6, 8, 0, 0).toISOString(),
        previousNotificationId: 'prev-3',
        targetNotificationId: null,
      },
    ],
  ]);

  dependencies.reminders.listActive = async () => [...store.values()].map((item) => ({ ...item }));
  dependencies.reminders.updateTargetSchedule = async (id, update) => {
    events.push(`update-target:${id}:${update.targetNotificationId ?? 'null'}`);
    if (id === 'reminder-target-fail') {
      throw new Error('target DB error');
    }
    const current = store.get(id);
    if (!current) return null;
    const updated = { ...current, ...update };
    store.set(id, updated);
    return { ...updated };
  };
  dependencies.reminders.updatePreviousSchedule = async (id, update) => {
    events.push(`update-previous:${id}:${update.previousNotificationId ?? 'null'}`);
    if (id === 'reminder-previous-fail') {
      throw new Error('previous DB error');
    }
    const current = store.get(id);
    if (!current) return null;
    const updated = { ...current, ...update };
    store.set(id, updated);
    return { ...updated };
  };
  dependencies.notifications.scheduleTarget = async (candidate) => {
    const id = `scheduled-target:${candidate.id}`;
    events.push(`schedule-target:${candidate.id}`);
    return { status: 'scheduled', notificationId: id };
  };
  dependencies.notifications.schedulePrevious = async (candidate) => {
    const id = `scheduled-previous:${candidate.id}`;
    events.push(`schedule-previous:${candidate.id}`);
    return { status: 'scheduled', notificationId: id };
  };
  dependencies.notifications.cancelOne = async (notificationId) => {
    events.push(`cancel-one:${notificationId ?? 'null'}`);
    throw new Error('compensation cancel failed');
  };

  const result = await createReminderUseCases(dependencies).retryPendingNotifications(now);

  assert.deepEqual(result, { scheduled: 1, remaining: 2 });
  assert.equal(store.get('reminder-target-fail')?.targetNotificationId, null);
  assert.equal(store.get('reminder-previous-fail')?.previousNotificationId, null);
  assert.equal(store.get('reminder-ok')?.targetNotificationId, 'scheduled-target:reminder-ok');
  assert.deepEqual(events, [
    'schedule-target:reminder-target-fail',
    'update-target:reminder-target-fail:scheduled-target:reminder-target-fail',
    'cancel-one:scheduled-target:reminder-target-fail',
    'schedule-previous:reminder-previous-fail',
    'update-previous:reminder-previous-fail:scheduled-previous:reminder-previous-fail',
    'cancel-one:scheduled-previous:reminder-previous-fail',
    'schedule-target:reminder-ok',
    'update-target:reminder-ok:scheduled-target:reminder-ok',
  ]);
});

test('create rejects past target times', async () => {
  const dependencies = makeDependencies([]);
  const useCases = createReminderUseCases(dependencies);

  await assert.rejects(
    () =>
      useCases.create(
        {
          title: 'Past task',
          dateOffset: 0,
          targetTime: '08:00',
        },
        { now: new Date(2030, 0, 1, 9, 0, 0) },
      ),
    /Reminder target time must be in the future/,
  );
});
