import { act, fireEvent, render } from '@testing-library/react-native';
import { BackHandler, Platform } from 'react-native';

import type { Reminder } from '../domain/reminder';
import type { AppSettings } from '../../settings/domain/appSettings';
import type { AppTheme } from '../../../constants/colors';

const mockRouter = {
  push: jest.fn(),
  replace: jest.fn(),
  back: jest.fn(),
  canGoBack: jest.fn(() => true),
};
let mockRouteParams: { filter?: string; query?: string } = {};
let mockBackListeners = new Set<() => boolean | null | undefined>();
let mockReminders: Reminder[] = [];
let mockIsDeletingReminders = false;
let mockOpenedDetailReminderId: string | null = null;
let mockOpenedDetailTheme: AppTheme | undefined;
const mockRefreshReminders = jest.fn(async () => ({ data: mockReminders, error: null }));
const mockRefreshSettings = jest.fn(async () => ({ data: mockSettings }));

const mockSettings: AppSettings = {
  id: 'default',
  homeViewMode: 'bubble',
  previousNotifyTime: '20:00',
  allDayNotifyTime: '09:00',
  defaultTargetTime: '08:00',
  noonTargetTime: '12:00',
  eveningTargetTime: '18:00',
  nightTargetTime: '20:00',
  autoDeleteEnabled: false,
  notificationPermissionIntroSeen: true,
  raiseToSpeakEnabled: false,
  raiseToSpeakIntroSeen: false,
  raiseToSpeakOnboardingCompleted: true,
  analyticsConsent: 'denied',
  theme: 'lavender',
};

jest.mock('expo-router', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    useRouter: () => mockRouter,
    useLocalSearchParams: () => mockRouteParams,
    useFocusEffect: (callback: () => undefined | (() => void)) => {
      React.useEffect(() => callback(), [callback]);
    },
  };
});

jest.mock('../../../bootstrap/appServicesContext', () => ({
  useAppServices: () => ({
    analytics: {
      captureReminderDeleted: jest.fn(),
      captureReminderEdited: jest.fn(),
      captureProPaywallRequested: jest.fn(),
      captureProPaywallResult: jest.fn(),
    },
    purchases: {
      getProAccessState: jest.fn(async () => 'free'),
      presentProPaywallIfNeeded: jest.fn(async () => 'cancelled'),
    },
  }),
}));

jest.mock('../../settings/presentation/useAppSettingsQuery', () => ({
  useAppSettingsQuery: () => ({
    settings: mockSettings,
    loading: false,
    refresh: mockRefreshSettings,
  }),
}));

jest.mock('../presentation/useRemindersQuery', () => ({
  useRemindersQuery: () => ({
    reminders: mockReminders,
    loading: false,
    error: null,
    refresh: mockRefreshReminders,
    deleteReminder: jest.fn(async () => true),
    deleteReminders: jest.fn(async () => []),
    isDeletingReminders: mockIsDeletingReminders,
    updateReminderTitle: jest.fn(),
    updateReminderSchedule: jest.fn(),
  }),
}));

jest.mock('../../../shared/components/AppScreen', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    AppScreen: ({ children }: { children: React.ReactNode }) =>
      React.createElement(View, null, children),
  };
});

jest.mock('../components/ReminderDetailSheet', () => ({
  ReminderDetailSheet: ({ reminder, theme }: { reminder: Reminder | null; theme?: AppTheme }) => {
    const React = jest.requireActual<typeof import('react')>('react');
    const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
    mockOpenedDetailReminderId = reminder?.id ?? null;
    mockOpenedDetailTheme = theme;
    return reminder ? React.createElement(Text, { testID: 'detail-open' }, reminder.id) : null;
  },
}));

jest.mock('../utils/reminderSelectionFeedback', () => ({
  triggerReminderSelectionHaptic: jest.fn(async () => {}),
}));

const { ReminderListScreen } =
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('./ReminderListScreen') as typeof import('./ReminderListScreen');

const upcomingReminder: Reminder = {
  id: 'upcoming-1',
  title: '牛乳を買う',
  allDay: false,
  targetAt: '2035-05-13T10:00:00.000Z',
  previousNotifyAt: '2035-05-12T20:00:00.000Z',
  targetNotifyAt: '2035-05-13T10:00:00.000Z',
  expiresAt: '2035-05-13T10:00:00.000Z',
  previousNotificationId: null,
  targetNotificationId: null,
  status: 'active',
  createdAt: '2026-11-15T10:00:00.000Z',
  updatedAt: '2026-11-15T10:00:00.000Z',
};

const expiredReminder: Reminder = {
  id: 'expired-1',
  title: 'ゴミ出し',
  allDay: false,
  targetAt: '2000-01-01T08:00:00.000Z',
  previousNotifyAt: '1999-12-31T20:00:00.000Z',
  targetNotifyAt: '2000-01-01T08:00:00.000Z',
  expiresAt: '2000-01-01T08:00:00.000Z',
  previousNotificationId: null,
  targetNotificationId: null,
  status: 'expired',
  createdAt: '1999-12-31T10:00:00.000Z',
  updatedAt: '1999-12-31T10:00:00.000Z',
};

describe('ReminderListScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRouteParams = {};
    mockBackListeners = new Set();
    mockReminders = [upcomingReminder, expiredReminder];
    mockIsDeletingReminders = false;
    mockOpenedDetailReminderId = null;
    mockOpenedDetailTheme = undefined;
    mockSettings.theme = 'lavender';

    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
    jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_event, listener) => {
      mockBackListeners.add(listener);
      return {
        remove: () => {
          mockBackListeners.delete(listener);
        },
      };
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('closes the open detail sheet on Android hardware back before navigating away', async () => {
    const view = await render(<ReminderListScreen />);

    await fireEvent.press(view.getByLabelText('牛乳を買うの詳細を開く'));
    expect(view.getByTestId('detail-open')).toHaveTextContent('upcoming-1');
    expect(mockOpenedDetailReminderId).toBe('upcoming-1');

    const [backHandler] = [...mockBackListeners];
    expect(backHandler).toBeDefined();

    let handledWhileOpen: boolean | null | undefined;
    await act(async () => {
      handledWhileOpen = backHandler();
    });

    expect(handledWhileOpen).toBe(true);
    expect(view.queryByTestId('detail-open')).toBeNull();
    expect(mockOpenedDetailReminderId).toBeNull();
    expect(mockRouter.back).not.toHaveBeenCalled();
    expect(mockRouter.replace).not.toHaveBeenCalled();

    let handledAfterClose: boolean | null | undefined;
    await act(async () => {
      handledAfterClose = backHandler();
    });

    expect(handledAfterClose).toBe(false);
  });

  it('passes the selected theme to reminder details opened from the list', async () => {
    mockSettings.theme = 'mint';
    const view = await render(<ReminderListScreen />);

    await fireEvent.press(view.getByLabelText('牛乳を買うの詳細を開く'));

    expect(mockOpenedDetailTheme).toBe('mint');
  });

  it('exits selection mode on Android back unless bulk deletion is in progress', async () => {
    const view = await render(<ReminderListScreen />);

    await fireEvent(view.getByLabelText('牛乳を買うの詳細を開く'), 'longPress');
    expect(view.getAllByText('1件選択中').length).toBeGreaterThan(0);

    const [backHandler] = [...mockBackListeners];
    expect(backHandler).toBeDefined();

    let handledSelection: boolean | null | undefined;
    await act(async () => {
      handledSelection = backHandler();
    });

    expect(handledSelection).toBe(true);
    expect(view.getByText('すべての泡')).toBeOnTheScreen();
    expect(mockRouter.back).not.toHaveBeenCalled();

    await fireEvent(view.getByLabelText('牛乳を買うの詳細を開く'), 'longPress');
    mockIsDeletingReminders = true;
    await view.rerender(<ReminderListScreen />);

    const [deletingBackHandler] = [...mockBackListeners];
    let handledWhileDeleting: boolean | null | undefined;
    await act(async () => {
      handledWhileDeleting = deletingBackHandler();
    });

    expect(handledWhileDeleting).toBe(true);
    expect(view.getAllByText('1件選択中').length).toBeGreaterThan(0);
  });

  it('does not subscribe to Android BackHandler on iOS', async () => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'ios' });

    await render(<ReminderListScreen />);

    expect(BackHandler.addEventListener).not.toHaveBeenCalled();
  });

  it('renders all reminders by default and falls back legacy query/filter params to all', async () => {
    const view = await render(<ReminderListScreen />);

    expect(view.getByText('すべての泡')).toBeOnTheScreen();
    expect(view.getByText('表示中の泡')).toBeOnTheScreen();
    expect(view.getByText('2件')).toBeOnTheScreen();
    expect(view.getByText('これからの予定')).toBeOnTheScreen();
    expect(view.getByText('過ぎた予定')).toBeOnTheScreen();
    expect(view.getByText('牛乳を買う')).toBeOnTheScreen();
    expect(view.getByText('ゴミ出し')).toBeOnTheScreen();

    mockRouteParams = { filter: 'today', query: '牛乳' };
    await view.rerender(<ReminderListScreen />);

    expect(view.getByText('すべての泡')).toBeOnTheScreen();
    expect(view.getByText('表示中の泡')).toBeOnTheScreen();
    expect(view.queryByText('検索条件に一致する泡')).toBeNull();
    expect(view.getByText('2件')).toBeOnTheScreen();
    expect(view.getByText('牛乳を買う')).toBeOnTheScreen();
    expect(view.getByText('ゴミ出し')).toBeOnTheScreen();
  });

  it('shows only expired reminders when filter is past', async () => {
    mockRouteParams = { filter: 'past' };

    const view = await render(<ReminderListScreen />);

    expect(view.getByText('過ぎた予定')).toBeOnTheScreen();
    expect(view.getByText('時刻を過ぎた予定')).toBeOnTheScreen();
    expect(view.getByText('1件')).toBeOnTheScreen();
    expect(view.queryByText('牛乳を買う')).toBeNull();
    expect(view.getByText('ゴミ出し')).toBeOnTheScreen();
  });
});
