import { AppState, Text } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { activeRemindersQueryKey } from '../features/reminders/presentation/reminderQueryMutations';
import { act, render, waitFor } from '@testing-library/react-native';

const mockServices = {
  settings: {
    get: jest.fn(async () => ({ analyticsConsent: 'denied' })),
    update: jest.fn(),
    updateAnalyticsConsent: jest.fn(),
  },
  analytics: {
    configured: true,
    setCaptureEnabled: jest.fn(async () => false),
    captureScreen: jest.fn(),
    captureAppActive: jest.fn(),
  },
  reminders: {
    cleanup: jest.fn(async () => 0),
    migrateLegacyNotificationChannels: jest.fn(async () => undefined),
    listVisible: jest.fn(async () => ['first']),
    retryPendingNotifications: jest.fn(async () => undefined),
  },
};

function createDeferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function emitAppState(listeners: ReadonlySet<(state: string) => void>, nextState: string) {
  for (const listener of listeners) {
    listener(nextState);
  }
}

jest.mock('expo-router', () => ({
  usePathname: () => '/settings',
}));

jest.mock('./appServices', () => ({
  appServices: mockServices,
}));

const { AppProviders } =
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('./AppProviders') as typeof import('./AppProviders');

describe('AppProviders', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('provides the shared settings query to the feature-owned consent gate', async () => {
    const view = await render(<AppProviders>{null}</AppProviders>);

    await waitFor(() => expect(mockServices.settings.get).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(mockServices.analytics.setCaptureEnabled).toHaveBeenCalledWith(false),
    );
    view.unmount();
  });
});

function ReminderList() {
  const { data } = useQuery({
    queryKey: activeRemindersQueryKey,
    queryFn: mockServices.reminders.listVisible,
  });
  return <Text>{data?.join(',') || 'empty'}</Text>;
}

test('returning from a widget deletion refreshes the cached reminder list', async () => {
  const subscribe = jest.spyOn(AppState, 'addEventListener');
  subscribe.mockClear();
  const events: string[] = [];
  mockServices.reminders.cleanup.mockImplementation(async () => {
    events.push('cleanup');
    return 0;
  });
  mockServices.reminders.listVisible.mockImplementation(async () => {
    events.push('list');
    return events.includes('resumed') ? [] : ['first'];
  });
  const view = await render(
    <AppProviders>
      <ReminderList />
    </AppProviders>,
  );
  await waitFor(() => expect(view.getByText('first')).toBeTruthy());
  events.splice(0);
  await act(async () => {
    for (const [event, listener] of subscribe.mock.calls) {
      if (event === 'change') listener('background');
    }
    for (const [event, listener] of subscribe.mock.calls) {
      if (event === 'change') {
        events.push('resumed');
        listener('active');
      }
    }
  });
  await waitFor(() => expect(mockServices.reminders.cleanup).toHaveBeenCalled());
  await waitFor(() => expect(view.getByText('empty')).toBeTruthy());
  expect(mockServices.analytics.captureAppActive).toHaveBeenCalledWith({ source: 'resume' });
  expect(mockServices.analytics.captureAppActive).toHaveBeenCalledTimes(1);
  await act(async () => {
    for (const [event, listener] of subscribe.mock.calls) {
      if (event === 'change') {
        listener('inactive');
        listener('active');
        listener('active');
      }
    }
  });
  expect(mockServices.analytics.captureAppActive).toHaveBeenCalledTimes(1);
  expect(events.indexOf('cleanup')).toBeLessThan(events.indexOf('list'));
  subscribe.mockRestore();
  view.unmount();
});

describe('AppProviders resume sync', () => {
  let mockAppStateListeners = new Set<(state: string) => void>();

  beforeEach(() => {
    jest.clearAllMocks();
    mockAppStateListeners = new Set();
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
      mockAppStateListeners.add(listener as (state: string) => void);
      return {
        remove: () => {
          mockAppStateListeners.delete(listener as (state: string) => void);
        },
      } as ReturnType<typeof AppState.addEventListener>;
    });
    mockServices.reminders.cleanup.mockImplementation(async () => 0);
    mockServices.reminders.migrateLegacyNotificationChannels.mockImplementation(
      async () => undefined,
    );
    mockServices.reminders.listVisible.mockImplementation(async () => ['first']);
    mockServices.reminders.retryPendingNotifications.mockImplementation(async () => undefined);
  });

  afterEach(() => {
    mockAppStateListeners.clear();
    jest.restoreAllMocks();
    jest.spyOn(AppState, 'addEventListener').mockImplementation(() => ({
      remove: jest.fn(),
    }));
  });

  it('runs cleanup, channel migration, retryPendingNotifications, and query invalidation in strict order', async () => {
    const events: string[] = [];
    const cleanupDeferred = createDeferred<number>();
    const migrateDeferred = createDeferred<void>();
    const retryDeferred = createDeferred<void>();
    let retryCompleted = false;

    mockServices.reminders.cleanup.mockImplementation(async () => {
      events.push('cleanup:start');
      const result = await cleanupDeferred.promise;
      events.push('cleanup:end');
      return result;
    });
    mockServices.reminders.migrateLegacyNotificationChannels.mockImplementation(async () => {
      events.push('migrate:start');
      await migrateDeferred.promise;
      events.push('migrate:end');
    });
    mockServices.reminders.retryPendingNotifications.mockImplementation(async () => {
      events.push('retry:start');
      await retryDeferred.promise;
      retryCompleted = true;
      events.push('retry:end');
    });
    mockServices.reminders.listVisible.mockImplementation(async () => {
      events.push('list');
      return retryCompleted ? ['updated-after-retry'] : ['first'];
    });

    const view = await render(
      <AppProviders>
        <ReminderList />
      </AppProviders>,
    );
    await waitFor(() => expect(view.getByText('first')).toBeTruthy());
    events.splice(0);

    await act(async () => {
      emitAppState(mockAppStateListeners, 'background');
      emitAppState(mockAppStateListeners, 'active');
    });

    await waitFor(() => expect(mockServices.reminders.cleanup).toHaveBeenCalledTimes(1));
    expect(mockServices.reminders.migrateLegacyNotificationChannels).not.toHaveBeenCalled();
    expect(mockServices.reminders.retryPendingNotifications).not.toHaveBeenCalled();
    expect(events).toEqual(['cleanup:start']);

    await act(async () => {
      cleanupDeferred.resolve(0);
      await Promise.resolve();
      await Promise.resolve();
    });

    await waitFor(() =>
      expect(mockServices.reminders.migrateLegacyNotificationChannels).toHaveBeenCalledTimes(1),
    );
    expect(mockServices.reminders.retryPendingNotifications).not.toHaveBeenCalled();
    expect(events).toEqual(['cleanup:start', 'cleanup:end', 'migrate:start']);
    expect(view.getByText('first')).toBeTruthy();

    await act(async () => {
      migrateDeferred.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    await waitFor(() =>
      expect(mockServices.reminders.retryPendingNotifications).toHaveBeenCalledTimes(1),
    );
    expect(events).toEqual([
      'cleanup:start',
      'cleanup:end',
      'migrate:start',
      'migrate:end',
      'retry:start',
    ]);
    expect(view.getByText('first')).toBeTruthy();

    await act(async () => {
      retryDeferred.resolve();
    });

    await waitFor(() => expect(view.getByText('updated-after-retry')).toBeTruthy());
    expect(events).toEqual([
      'cleanup:start',
      'cleanup:end',
      'migrate:start',
      'migrate:end',
      'retry:start',
      'retry:end',
      'list',
    ]);
    view.unmount();
  });

  it('continues later resume steps and refreshes cache when an earlier step fails', async () => {
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const events: string[] = [];
    let shouldRefresh = false;

    mockServices.reminders.cleanup.mockImplementation(async () => {
      events.push('cleanup');
      throw new Error('cleanup failed');
    });
    mockServices.reminders.migrateLegacyNotificationChannels.mockImplementation(async () => {
      events.push('migrate');
      throw new Error('migrate failed');
    });
    mockServices.reminders.retryPendingNotifications.mockImplementation(async () => {
      events.push('retry');
      shouldRefresh = true;
      throw new Error('retry failed');
    });
    mockServices.reminders.listVisible.mockImplementation(async () => {
      events.push('list');
      return shouldRefresh ? ['refreshed'] : ['first'];
    });

    const view = await render(
      <AppProviders>
        <ReminderList />
      </AppProviders>,
    );
    await waitFor(() => expect(view.getByText('first')).toBeTruthy());
    events.splice(0);

    await act(async () => {
      emitAppState(mockAppStateListeners, 'background');
      emitAppState(mockAppStateListeners, 'active');
    });

    await waitFor(() => expect(view.getByText('refreshed')).toBeTruthy());
    expect(events).toEqual(['cleanup', 'migrate', 'retry', 'list']);
    expect(warnSpy).toHaveBeenCalledWith(
      'Failed to clean up expired reminders after app resume',
      expect.any(Error),
    );
    expect(warnSpy).toHaveBeenCalledWith(
      'Failed to migrate legacy notification channels after app resume',
      expect.any(Error),
    );
    expect(warnSpy).toHaveBeenCalledWith(
      'Failed to retry pending reminder notifications after app resume',
      expect.any(Error),
    );
    view.unmount();
  });

  it('aborts remaining resume steps if backgrounded mid-sync and coalesces rapid active events', async () => {
    const events: string[] = [];
    let cleanupDeferred = createDeferred<number>();
    let retryCompleted = false;

    mockServices.reminders.cleanup.mockImplementation(async () => {
      events.push('cleanup');
      return cleanupDeferred.promise;
    });
    mockServices.reminders.migrateLegacyNotificationChannels.mockImplementation(async () => {
      events.push('migrate');
    });
    mockServices.reminders.retryPendingNotifications.mockImplementation(async () => {
      events.push('retry');
      retryCompleted = true;
    });
    mockServices.reminders.listVisible.mockImplementation(async () => {
      events.push('list');
      return retryCompleted ? ['after-second-active'] : ['first'];
    });

    const view = await render(
      <AppProviders>
        <ReminderList />
      </AppProviders>,
    );
    await waitFor(() => expect(view.getByText('first')).toBeTruthy());
    events.splice(0);

    await act(async () => {
      emitAppState(mockAppStateListeners, 'background');
      emitAppState(mockAppStateListeners, 'active');
    });

    await waitFor(() => expect(mockServices.reminders.cleanup).toHaveBeenCalledTimes(1));

    await act(async () => {
      emitAppState(mockAppStateListeners, 'background');
      cleanupDeferred.resolve(0);
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(mockServices.reminders.migrateLegacyNotificationChannels).not.toHaveBeenCalled();
    expect(mockServices.reminders.retryPendingNotifications).not.toHaveBeenCalled();
    expect(events).toEqual(['cleanup']);

    cleanupDeferred = createDeferred<number>();
    events.splice(0);

    await act(async () => {
      emitAppState(mockAppStateListeners, 'active');
      emitAppState(mockAppStateListeners, 'active');
    });

    await waitFor(() => expect(mockServices.reminders.cleanup).toHaveBeenCalledTimes(2));

    await act(async () => {
      cleanupDeferred.resolve(0);
    });

    await waitFor(() => expect(view.getByText('after-second-active')).toBeTruthy());
    expect(events).toEqual(['cleanup', 'migrate', 'retry', 'list']);
    view.unmount();
  });
});
