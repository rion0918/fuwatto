import { act, fireEvent, render, waitFor, within } from '@testing-library/react-native';
import {
  AccessibilityInfo,
  Alert,
  AppState,
  BackHandler,
  Linking,
  Platform,
  StyleSheet,
  type AppStateStatus,
} from 'react-native';

import type { Reminder, ReminderDepartureNotice } from '../domain/reminder';
import { MAX_BUBBLE_FONT_SCALE } from '../utils/reminderBubbleVisuals';
import { REMINDER_SAVE_FEEDBACK_PILL_DURATION_MS } from '../utils/reminderSaveFeedback';
import { useReminderUiStore as mockUseReminderUiStore } from '../stores/reminderUiStore';
import type { AppSettings, UpdateAppSettingsInput } from '../../settings/domain/appSettings';
import { FREE_ACTIVE_REMINDER_LIMIT } from '../../purchases/domain/proAccess';

const mockRouter = {
  push: jest.fn(),
  replace: jest.fn(),
  back: jest.fn(),
  canGoBack: jest.fn(() => true),
};
let mockRouteParams: { action?: string; id?: string; intent?: string } = {};
let mockFocusCallbacks: (() => undefined | (() => void))[] = [];
let mockAppStateListeners = new Set<(state: AppStateStatus) => void>();
let mockBackListeners = new Set<() => boolean | null | undefined>();

let mockAnalyticsConfigured = true;
const mockSetCaptureEnabled = jest.fn(async () => true);
const mockCaptureScreen = jest.fn();
const mockRaiseToSpeakPrepare = jest.fn();
const mockRefreshReminders = jest.fn(async () => ({ data: mockReminders, error: null }));
const mockCreateReminder = jest.fn();
const mockDeleteReminder = jest.fn();
const mockDeleteReminders = jest.fn();
const mockRemoveReminder = jest.fn();
const mockRemoveReminders = jest.fn();
const mockRecordQuickAddCompleted = jest.fn(async () => false);
const mockRecordBubbleCompleted = jest.fn(async () => false);
const mockEnsureFirstSeen = jest.fn(async () => {});

let mockReminders: Reminder[] = [];
let mockBoardReminders: Reminder[] = [];
let mockBoardOnDeleteMotionComplete: ((id: string, phase: string) => void) | null = null;
let mockBoardVisibleReminderIds: string[] | null = null;
let mockBoardDeleteMotion: { reminderId: string; phase: string } | null = null;
let mockBoardFreezeLayout = false;
let mockBoardRecentlyAddedIds: ReadonlySet<string> | undefined;
let mockInputSheetOnSave: ((title: string) => Promise<unknown>) | null = null;
let mockDetailSheetOnDelete: ((reminder: Reminder) => Promise<void>) | null = null;
let mockDepartureNotices: ReminderDepartureNotice[] = [];
let mockDepartureSheetVisible = false;
let mockSettingsState: AppSettings | undefined;
let mockSettingsUpdateImpl: ((patch: UpdateAppSettingsInput) => Promise<void>) | null = null;
const mockSettingsUpdate = jest.fn();
const mockUpdateAnalyticsConsent = jest.fn();

const mockSettingsListeners = new Set<(next: AppSettings | undefined) => void>();

let mockRaiseGestureOptions: {
  enabled: boolean;
  blocked: boolean;
  trackTiltProgress?: boolean;
  onStart: () => void | Promise<void>;
  onStop: (reason: 'portrait' | 'interrupted') => void;
} | null = null;
let mockSensorStatus: 'inactive' | 'waiting' | 'starting' | 'active' | 'unavailable' = 'active';
let mockSensorFailureReason:
  'sensor-unavailable' | 'subscription-error' | 'no-valid-sample' | null = null;
let mockTiltProgress: number | null = 0;
const mockRetrySensor = jest.fn();

let mockOpenedDetailReminderId: string | null = null;

function makeSettings(overrides: Partial<AppSettings> = {}): AppSettings {
  return {
    id: 'default',
    homeViewMode: 'bubble',
    previousNotifyTime: '20:00',
    allDayNotifyTime: '09:00',
    defaultTargetTime: '08:00',
    noonTargetTime: '12:00',
    eveningTargetTime: '18:00',
    nightTargetTime: '20:00',
    autoDeleteEnabled: true,
    notificationPermissionIntroSeen: true,
    raiseToSpeakEnabled: false,
    raiseToSpeakIntroSeen: false,
    raiseToSpeakOnboardingCompleted: false,
    analyticsConsent: 'denied',
    theme: 'lavender',
    ...overrides,
  };
}

function mockSetSettingsState(next: AppSettings | undefined) {
  mockSettingsState = next;
  for (const listener of mockSettingsListeners) {
    listener(next);
  }
}

jest.mock('expo-router', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    useRouter: () => mockRouter,
    usePathname: () => '/',
    useLocalSearchParams: () => mockRouteParams,
    useFocusEffect: (callback: () => undefined | (() => void)) => {
      React.useEffect(() => {
        mockFocusCallbacks.push(callback);
        return callback();
      }, [callback]);
    },
  };
});

jest.mock('expo-haptics', () => ({
  NotificationFeedbackType: { Success: 'success' },
  notificationAsync: jest.fn(async () => {}),
  selectionAsync: jest.fn(async () => {}),
}));

jest.mock('react-native-reanimated', () => ({
  ...jest.requireActual('react-native-reanimated/mock'),
  useReducedMotion: () => true,
}));

jest.mock('expo-linear-gradient', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    LinearGradient: ({ children, ...props }: { children?: React.ReactNode }) =>
      React.createElement(View, props, children),
  };
});

jest.mock('../../../bootstrap/appServicesContext', () => ({
  useAppServices: () => ({
    analytics: {
      configured: mockAnalyticsConfigured,
      setCaptureEnabled: mockSetCaptureEnabled,
      captureScreen: mockCaptureScreen,
      captureQuickAddOpened: jest.fn(),
      captureQuickAddSubmitted: jest.fn(),
      captureQuickAddClosed: jest.fn(),
      captureReminderCreated: jest.fn(),
      captureReminderCreationFailed: jest.fn(),
      captureReminderDeleted: jest.fn(),
      captureReminderEdited: jest.fn(),
      captureNotificationPermissionUpdated: jest.fn(),
      captureProGateReached: jest.fn(),
      captureProPaywallRequested: jest.fn(),
      captureProPaywallResult: jest.fn(),
    },
    notificationSettings: {
      getNotificationPermissionStatus: jest.fn(async () => ({
        status: 'granted',
        label: '許可済み',
        canAskAgain: false,
      })),
      requestNotificationPermissions: jest.fn(),
    },
    purchases: {
      getProAccessState: jest.fn(async () => 'free'),
      presentProPaywallIfNeeded: jest.fn(async () => 'cancelled'),
    },
    raiseToSpeak: {
      prepare: (...args: unknown[]) => mockRaiseToSpeakPrepare(...args),
    },
    storeReview: {
      ensureFirstSeen: mockEnsureFirstSeen,
      recordQuickAddCompleted: mockRecordQuickAddCompleted,
      recordBubbleCompleted: mockRecordBubbleCompleted,
    },
  }),
}));

jest.mock('../../settings/presentation/useAppSettingsQuery', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    useAppSettingsQuery: () => {
      const [settings, setSettings] = React.useState<AppSettings | undefined>(mockSettingsState);

      React.useEffect(() => {
        mockSettingsListeners.add(setSettings);
        setSettings(mockSettingsState);
        return () => {
          mockSettingsListeners.delete(setSettings);
        };
      }, []);

      const update = React.useCallback(async (patch: UpdateAppSettingsInput) => {
        mockSettingsUpdate(patch);
        if (mockSettingsUpdateImpl) {
          await mockSettingsUpdateImpl(patch);
        }
        const next = mockSettingsState ? { ...mockSettingsState, ...patch } : undefined;
        mockSetSettingsState(next);
        return next;
      }, []);

      const updateAnalyticsConsent = React.useCallback(
        async (analyticsConsent: AppSettings['analyticsConsent']) => {
          mockUpdateAnalyticsConsent(analyticsConsent);
          return update({ analyticsConsent });
        },
        [update],
      );

      return {
        settings,
        loading: settings === undefined,
        refresh: jest.fn(async () => ({ data: mockSettingsState })),
        update,
        updateAnalyticsConsent,
      };
    },
  };
});

jest.mock('../presentation/useRemindersQuery', () => ({
  useRemindersQuery: () => ({
    departureNotices: mockDepartureNotices,
    departureNoticeError: null,
    refreshDepartureNotices: jest.fn(),
    acknowledgeDepartureNotices: jest.fn(),
    isAcknowledgingDepartures: false,
    reminders: mockReminders,
    loading: false,
    error: null,
    refresh: mockRefreshReminders,
    removeReminder: mockRemoveReminder,
    removeReminders: mockRemoveReminders,
    createReminder: mockCreateReminder,
    deleteReminder: mockDeleteReminder,
    deleteReminders: mockDeleteReminders,
    updateReminderTitle: jest.fn(),
    updateReminderSchedule: jest.fn(),
    isCreating: false,
    isDeletingReminders: false,
  }),
}));

jest.mock('../stores/notificationDevStore', () => ({
  useNotificationDevStore: (
    selector: (state: { isNotificationTestModeEnabled: boolean }) => unknown,
  ) => selector({ isNotificationTestModeEnabled: false }),
}));

jest.mock('../hooks/useRaiseToSpeakGesture', () => ({
  useRaiseToSpeakGesture: (options: typeof mockRaiseGestureOptions) => {
    mockRaiseGestureOptions = options;
    return {
      sensorStatus: mockSensorStatus,
      sensorFailureReason: mockSensorFailureReason,
      retrySensor: mockRetrySensor,
      tiltProgress: mockTiltProgress,
    };
  },
}));

jest.mock('../../../shared/components/AppScreen', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    AppScreen: ({ children }: { children: React.ReactNode }) =>
      React.createElement(View, null, children),
  };
});

jest.mock('../components/ReminderBubbleBoard', () => ({
  ReminderBubbleBoard: ({
    reminders,
    deleteMotion,
    freezeLayout,
    recentlyAddedIds,
    onDeleteMotionComplete,
    onVisibleReminderIdsChange,
  }: {
    reminders: Reminder[];
    deleteMotion?: { reminderId: string; phase: string } | null;
    freezeLayout?: boolean;
    recentlyAddedIds?: ReadonlySet<string>;
    onDeleteMotionComplete?: (id: string, phase: string) => void;
    onVisibleReminderIdsChange?: (ids: string[]) => void;
  }) => {
    const React = jest.requireActual<typeof import('react')>('react');
    const visibleIdsKey = (
      mockBoardVisibleReminderIds ?? reminders.slice(0, 12).map(({ id }) => id)
    ).join('\n');
    mockBoardReminders = reminders;
    mockBoardDeleteMotion = deleteMotion ?? null;
    mockBoardFreezeLayout = Boolean(freezeLayout);
    mockBoardRecentlyAddedIds = recentlyAddedIds;
    mockBoardOnDeleteMotionComplete = onDeleteMotionComplete ?? null;
    React.useEffect(() => {
      onVisibleReminderIdsChange?.(visibleIdsKey ? visibleIdsKey.split('\n') : []);
    }, [onVisibleReminderIdsChange, visibleIdsKey]);
    return null;
  },
}));

jest.mock('../components/ReminderDepartureSheet', () => ({
  ReminderDepartureSheet: ({ visible }: { visible: boolean }) => {
    mockDepartureSheetVisible = visible;
    return null;
  },
}));

jest.mock('../components/ReminderInputSheet', () => ({
  ReminderInputSheet: ({ onSave }: { onSave?: (title: string) => Promise<void> }) => {
    const React = jest.requireActual<typeof import('react')>('react');
    const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
    mockInputSheetOnSave = onSave ?? null;
    const isOpen = mockUseReminderUiStore((state) => state.isQuickAddOpen);
    const inputMode = mockUseReminderUiStore((state) => state.quickAddInputMode);
    return isOpen ? React.createElement(Text, { testID: 'quick-add-open' }, inputMode) : null;
  },
}));

jest.mock('../components/ReminderDetailSheet', () => ({
  ReminderDetailSheet: ({
    reminder,
    onDelete,
  }: {
    reminder: Reminder | null;
    onDelete?: (reminder: Reminder) => Promise<void>;
  }) => {
    const React = jest.requireActual<typeof import('react')>('react');
    const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
    mockOpenedDetailReminderId = reminder?.id ?? null;
    mockDetailSheetOnDelete = onDelete ?? null;
    return reminder ? React.createElement(Text, { testID: 'detail-open' }, reminder.id) : null;
  },
}));

jest.mock('../components/NotificationPermissionIntroModal', () => ({
  NotificationPermissionIntroModal: () => null,
}));

const { HomeScreen } =
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('./HomeScreen') as typeof import('./HomeScreen');
const { AnalyticsConsentGate } =
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('../../settings/components/AnalyticsConsentGate') as typeof import('../../settings/components/AnalyticsConsentGate');

describe('HomeScreen first-run raise-to-speak onboarding', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRouteParams = {};
    mockFocusCallbacks = [];
    mockAppStateListeners = new Set();
    mockBackListeners = new Set();
    mockAnalyticsConfigured = true;
    mockReminders = [];
    mockBoardOnDeleteMotionComplete = null;
    mockBoardVisibleReminderIds = null;
    mockBoardDeleteMotion = null;
    mockBoardFreezeLayout = false;
    mockBoardRecentlyAddedIds = undefined;
    mockInputSheetOnSave = null;
    mockDetailSheetOnDelete = null;
    mockDepartureNotices = [];
    mockDepartureSheetVisible = false;
    mockSettingsState = makeSettings();
    mockSettingsUpdateImpl = null;
    mockRaiseGestureOptions = null;
    mockSensorStatus = 'active';
    mockSensorFailureReason = null;
    mockTiltProgress = 0;
    mockOpenedDetailReminderId = null;
    mockRaiseToSpeakPrepare.mockResolvedValue({ status: 'ready' });
    mockCreateReminder.mockResolvedValue({ notification: { status: 'scheduled' } });
    mockDeleteReminder.mockResolvedValue(true);
    mockUseReminderUiStore.getState().closeQuickAdd();

    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
      mockAppStateListeners.add(listener);
      return {
        remove: () => {
          mockAppStateListeners.delete(listener);
        },
      };
    });
    jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_event, listener) => {
      mockBackListeners.add(listener);
      return {
        remove: () => {
          mockBackListeners.delete(listener);
        },
      };
    });
    jest.spyOn(Linking, 'openSettings').mockResolvedValue();
  });

  afterEach(() => {
    mockSettingsListeners.clear();
    jest.restoreAllMocks();
  });

  it('shows AnalyticsConsentGate before raise-to-speak onboarding and opens onboarding even when analytics is denied', async () => {
    mockSetSettingsState(
      makeSettings({
        analyticsConsent: 'unknown',
        raiseToSpeakOnboardingCompleted: false,
      }),
    );

    const view = await render(
      <AnalyticsConsentGate>
        <HomeScreen />
      </AnalyticsConsentGate>,
    );

    expect(view.getByText('匿名の利用状況を共有しますか？')).toBeOnTheScreen();
    expect(view.queryByText('傾けて、声でメモ')).toBeNull();

    await fireEvent.press(view.getByLabelText('匿名の利用状況を共有しない'));

    await waitFor(() => {
      expect(mockUpdateAnalyticsConsent).toHaveBeenCalledWith('denied');
      expect(view.getByText('傾けて、声でメモ')).toBeOnTheScreen();
    });
  });

  it('skips directly to raise-to-speak onboarding when analytics is not configured', async () => {
    mockAnalyticsConfigured = false;
    mockSetSettingsState(
      makeSettings({
        analyticsConsent: 'unknown',
        raiseToSpeakOnboardingCompleted: false,
      }),
    );

    const view = await render(
      <AnalyticsConsentGate>
        <HomeScreen />
      </AnalyticsConsentGate>,
    );

    expect(view.queryByText('匿名の利用状況を共有しますか？')).toBeNull();
    expect(view.getByText('傾けて、声でメモ')).toBeOnTheScreen();
  });

  it('persists skipped onboarding on オフのままはじめる and allows in-screen retry if saving fails', async () => {
    mockSettingsUpdateImpl = async () => {
      throw new Error('disk full');
    };
    const view = await render(<HomeScreen />);

    await fireEvent.press(view.getByText('オフのままはじめる'));

    await waitFor(() => {
      expect(view.getByText('傾けて、声でメモ')).toBeOnTheScreen();
      expect(view.getByText(/保存できませんでした/)).toBeOnTheScreen();
    });

    mockSettingsUpdateImpl = null;
    await fireEvent.press(view.getByText('オフのままはじめる'));

    await waitFor(() => {
      expect(mockSettingsUpdate).toHaveBeenLastCalledWith({
        raiseToSpeakEnabled: false,
        raiseToSpeakOnboardingCompleted: true,
      });
      expect(view.queryByText('傾けて、声でメモ')).toBeNull();
    });
  });

  it('completes practice, keeps Home voice input blocked during 準備できました, and closes only on はじめる', async () => {
    jest.useFakeTimers();
    try {
      const view = await render(<HomeScreen />);

      expect(mockRaiseGestureOptions?.blocked).toBe(true);

      await fireEvent.press(view.getByText('オンにして試す'));
      await waitFor(() => expect(mockRaiseToSpeakPrepare).toHaveBeenCalledTimes(1));
      await waitFor(() =>
        expect(view.getByText('動きを練習します。声は出さなくて大丈夫です')).toBeOnTheScreen(),
      );
      expect(mockRaiseGestureOptions?.enabled).toBe(true);
      expect(mockRaiseGestureOptions?.blocked).toBe(false);

      await act(async () => {
        await mockRaiseGestureOptions?.onStart();
      });
      expect(view.queryByTestId('quick-add-open')).toBeNull();
      expect(view.getByText('開始の動きを確認できました')).toBeOnTheScreen();

      await act(async () => {
        mockRaiseGestureOptions?.onStop('portrait');
      });

      await waitFor(() => {
        expect(mockSettingsUpdate).toHaveBeenCalledWith({
          raiseToSpeakEnabled: true,
          raiseToSpeakIntroSeen: true,
          raiseToSpeakOnboardingCompleted: true,
        });
        expect(view.getByText('準備できました')).toBeOnTheScreen();
      });
      expect(mockRaiseGestureOptions?.blocked).toBe(true);

      await act(async () => {
        jest.advanceTimersByTime(3_000);
      });
      expect(view.getByText('準備できました')).toBeOnTheScreen();

      await fireEvent.press(view.getByText('はじめる'));
      await waitFor(() => {
        expect(view.queryByText('準備できました')).toBeNull();
        expect(mockRaiseGestureOptions?.blocked).toBe(false);
      });
    } finally {
      jest.useRealTimers();
    }
  });

  it('shows settings link when permission is permanently denied and keeps raise-to-speak off', async () => {
    mockRaiseToSpeakPrepare.mockResolvedValue({
      status: 'permission-denied',
      canAskAgain: false,
    });
    const view = await render(<HomeScreen />);

    await fireEvent.press(view.getByText('オンにして試す'));

    await waitFor(() => {
      expect(view.getByText('端末の設定を開く')).toBeOnTheScreen();
      expect(view.getByText('もう一度試す')).toBeOnTheScreen();
      expect(view.getByText('オフのままはじめる')).toBeOnTheScreen();
    });
    expect(mockSettingsUpdate).not.toHaveBeenCalled();

    await fireEvent.press(view.getByText('端末の設定を開く'));
    expect(Linking.openSettings).toHaveBeenCalledTimes(1);
  });

  it('returns to intro when practice is cancelled or backed out, and skips on intro Android back', async () => {
    const view = await render(<HomeScreen />);

    await fireEvent.press(view.getByText('オンにして試す'));
    await waitFor(() => expect(mockRaiseGestureOptions?.enabled).toBe(true));

    await fireEvent.press(view.getByLabelText('左右に傾けて音声入力の設定をキャンセル'));
    await waitFor(() => {
      expect(view.getByText('傾けて、声でメモ')).toBeOnTheScreen();
    });
    expect(mockSettingsUpdate).not.toHaveBeenCalled();

    const [backHandler] = [...mockBackListeners];
    expect(backHandler).toBeDefined();
    await act(async () => {
      backHandler();
    });

    await waitFor(() => {
      expect(mockSettingsUpdate).toHaveBeenCalledWith({
        raiseToSpeakEnabled: false,
        raiseToSpeakOnboardingCompleted: true,
      });
    });
  });

  it('resets practice phase to awaiting-tilt when backgrounded', async () => {
    const view = await render(<HomeScreen />);

    await fireEvent.press(view.getByText('オンにして試す'));
    await waitFor(() => expect(mockRaiseGestureOptions?.enabled).toBe(true));
    await act(async () => {
      await mockRaiseGestureOptions?.onStart();
    });
    expect(view.getByText('開始の動きを確認できました')).toBeOnTheScreen();

    await act(async () => {
      for (const listener of mockAppStateListeners) {
        listener('background');
      }
    });

    await waitFor(() => {
      expect(view.getByText('左右どちらかへ傾けてください')).toBeOnTheScreen();
    });
  });

  it.each(['bubble', 'list'] as const)(
    'defers widget add until %s home onboarding closes',
    async (homeViewMode) => {
      mockSettingsState = makeSettings({ homeViewMode });
      mockRouteParams = { action: 'add', intent: '1' };
      const view = await render(<HomeScreen />);

      expect(view.queryByTestId('quick-add-open')).toBeNull();

      await fireEvent.press(view.getByText('オフのままはじめる'));
      await waitFor(() => {
        expect(view.getByTestId('quick-add-open')).toBeOnTheScreen();
      });
    },
  );

  it('keeps past reminders outside the floating board and opens them through their own entry', async () => {
    mockSettingsState = makeSettings({
      autoDeleteEnabled: false,
      raiseToSpeakOnboardingCompleted: true,
    });
    const future: Reminder = {
      id: 'future',
      title: 'これからの予定',
      targetAt: '2035-05-13T10:00:00.000Z',
      expiresAt: '2035-05-13T10:00:00.000Z',
      previousNotifyAt: '2035-05-12T20:00:00.000Z',
      targetNotifyAt: '2035-05-13T10:00:00.000Z',
      previousNotificationId: null,
      targetNotificationId: null,
      status: 'active',
      createdAt: '',
      updatedAt: '',
    };
    mockReminders = [
      future,
      { ...future, id: 'past', title: '過去の予定', status: 'expired' },
      {
        ...future,
        id: 'crossed',
        title: '時刻を過ぎた予定',
        expiresAt: '2000-01-01T00:00:00.000Z',
      },
    ];
    const view = await render(<HomeScreen />);
    expect(mockBoardReminders.map((item) => item.id)).toEqual(['future']);
    expect(view.getByText('過ぎた予定 2件')).toBeOnTheScreen();
    expect(view.queryByText('時刻を過ぎた泡を見返す')).toBeNull();
    await fireEvent.press(view.getByLabelText('過ぎた予定、2件を開く'));
    expect(mockRouter.push).toHaveBeenCalledWith({
      pathname: '/reminders-list',
      params: { filter: 'past' },
    });
  });

  it('does not promote an expired reminder into the next reminder card when there are no upcoming plans', async () => {
    mockSettingsState = makeSettings({
      autoDeleteEnabled: false,
      raiseToSpeakOnboardingCompleted: true,
    });
    mockReminders = [
      {
        id: 'past',
        title: '過去の予定',
        targetAt: '2000-01-01T10:00:00.000Z',
        expiresAt: '2000-01-01T10:00:00.000Z',
        previousNotifyAt: '',
        targetNotifyAt: '',
        previousNotificationId: null,
        targetNotificationId: null,
        status: 'expired',
        createdAt: '',
        updatedAt: '',
      },
    ];
    const view = await render(<HomeScreen />);
    expect(mockBoardReminders).toEqual([]);
    expect(view.queryByText('次のリマインド')).toBeNull();
    expect(view.queryByText('期限済み')).toBeNull();
    expect(view.getByLabelText('過ぎた予定、1件を開く')).toBeOnTheScreen();
  });

  it('explains departed titles on the first home screen and opens their confirmation without blocking add', async () => {
    mockSettingsState = makeSettings({ raiseToSpeakOnboardingCompleted: true });
    mockDepartureNotices = [
      { id: 'first', title: '観葉植物に水をあげる', targetAt: '2000-01-01T10:00:00.000Z' },
      { id: 'second', title: '映画のチケットを取る', targetAt: '2000-01-01T09:00:00.000Z' },
    ];
    const view = await render(<HomeScreen />);
    expect(view.getByText('空へかえった泡')).toBeOnTheScreen();
    expect(view.getByText('観葉植物に水をあげる ほか1件')).toBeOnTheScreen();
    expect(mockDepartureSheetVisible).toBe(false);
    await fireEvent.press(view.getByLabelText('空へかえった泡、2件を開く'));
    expect(mockDepartureSheetVisible).toBe(true);
    expect(mockRaiseGestureOptions?.blocked).toBe(true);
  });

  it('opens the past reminder view from a widget only after onboarding completes', async () => {
    mockRouteParams = { action: 'past', intent: 'past-1' };
    const view = await render(<HomeScreen />);
    expect(mockRouter.push).not.toHaveBeenCalled();
    await fireEvent.press(view.getByText('オフのままはじめる'));
    await waitFor(() =>
      expect(mockRouter.push).toHaveBeenCalledWith({
        pathname: '/reminders-list',
        params: { filter: 'past' },
      }),
    );
  });

  it.each(['bubble', 'list'] as const)(
    'defers widget view until %s home onboarding closes',
    async (homeViewMode) => {
      mockSettingsState = makeSettings({ homeViewMode });
      const reminder: Reminder = {
        id: 'rem-1',
        title: '牛乳を買う',
        allDay: false,
        targetAt: '2026-11-16T08:00:00.000Z',
        previousNotifyAt: '2026-11-15T20:00:00.000Z',
        targetNotifyAt: '2026-11-16T08:00:00.000Z',
        expiresAt: '2026-11-16T23:59:59.999Z',
        previousNotificationId: null,
        targetNotificationId: null,
        status: 'active',
        createdAt: '2026-11-15T10:00:00.000Z',
        updatedAt: '2026-11-15T10:00:00.000Z',
      };
      mockReminders = [reminder];
      mockRouteParams = { action: 'view', id: 'rem-1', intent: '2' };
      const view = await render(<HomeScreen />);

      expect(mockRefreshReminders).toHaveBeenCalledTimes(1);
      expect(mockOpenedDetailReminderId).toBeNull();

      await fireEvent.press(view.getByText('オフのままはじめる'));
      await waitFor(() => {
        expect(mockRefreshReminders).toHaveBeenCalledTimes(2);
        expect(view.getByTestId('detail-open')).toHaveTextContent('rem-1');
      });
    },
  );

  it('opens quick add and tilt voice input on a list home containing only past plans', async () => {
    const reactNative = jest.requireActual<typeof import('react-native')>('react-native');
    jest.spyOn(reactNative, 'useWindowDimensions').mockReturnValue({
      width: 320,
      height: 640,
      scale: 2,
      fontScale: 1,
    });
    mockSettingsState = makeSettings({
      homeViewMode: 'list',
      raiseToSpeakOnboardingCompleted: true,
      raiseToSpeakEnabled: true,
      raiseToSpeakIntroSeen: true,
    });
    mockReminders = [
      {
        id: 'past-only',
        title: '昨日の予定',
        targetAt: '2000-01-01T10:00:00.000Z',
        expiresAt: '2000-01-01T10:00:00.000Z',
        previousNotifyAt: '',
        targetNotifyAt: '',
        previousNotificationId: null,
        targetNotificationId: null,
        status: 'expired',
        createdAt: '',
        updatedAt: '',
      },
    ];
    const view = await render(<HomeScreen />);
    expect(view.queryByText('昨日の予定')).toBeNull();
    expect(view.getByText('これからの予定はありません')).toBeOnTheScreen();
    expect(view.queryByLabelText(/^シャボン玉の色/)).toBeNull();
    const controls = within(view.getByTestId('home-bottom-controls'));
    const boardStyle = StyleSheet.flatten(
      view.getByTestId('home-bubble-board-container').props.style,
    );
    expect(boardStyle.paddingBottom).toBe(0);
    expect(
      StyleSheet.flatten(view.getByTestId('home-bottom-controls').props.style).position,
    ).toBeUndefined();
    await fireEvent.press(controls.getByLabelText('過ぎた予定、1件を開く'));
    expect(mockRouter.push).toHaveBeenCalledWith({
      pathname: '/reminders-list',
      params: { filter: 'past' },
    });

    mockReminders = [];
    await view.rerender(<HomeScreen />);
    expect(controls.queryByLabelText(/^過ぎた予定、/)).toBeNull();

    await fireEvent.press(controls.getByLabelText('リマインダーを追加'));
    expect(view.getByTestId('quick-add-open')).toBeOnTheScreen();
    await act(async () => {
      mockUseReminderUiStore.getState().closeQuickAdd();
    });
    expect(mockRaiseGestureOptions?.blocked).toBe(false);
    await act(async () => {
      await mockRaiseGestureOptions?.onStart();
    });
    expect(view.getByTestId('quick-add-open')).toHaveTextContent('voice');
  });

  it('records clean quick add completions for store review when the sheet closes', async () => {
    mockSettingsState = makeSettings({
      raiseToSpeakOnboardingCompleted: true,
      notificationPermissionIntroSeen: true,
    });
    mockReminders = [
      {
        id: 'existing-1',
        title: '既存のリマインダー',
        allDay: false,
        targetAt: '2035-05-13T10:00:00.000Z',
        previousNotifyAt: '2035-05-12T20:00:00.000Z',
        targetNotifyAt: '2035-05-13T10:00:00.000Z',
        expiresAt: '2035-05-13T10:00:00.000Z',
        previousNotificationId: null,
        targetNotificationId: null,
        status: 'active',
        createdAt: '',
        updatedAt: '',
      },
    ];
    const view = await render(<HomeScreen />);

    await fireEvent.press(view.getByLabelText('リマインダーを追加'));
    await waitFor(() => expect(view.getByTestId('quick-add-open')).toBeOnTheScreen());

    await act(async () => {
      await mockInputSheetOnSave?.('牛乳を買う');
    });
    await act(async () => {
      mockUseReminderUiStore.getState().closeQuickAdd();
    });

    await waitFor(() => {
      expect(mockRecordQuickAddCompleted).toHaveBeenCalledWith(1, { eligibleToPrompt: true });
    });
  });

  it('marks quick add store review ineligible when saving triggered a notification alert', async () => {
    jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    mockSettingsState = makeSettings({
      raiseToSpeakOnboardingCompleted: true,
      notificationPermissionIntroSeen: true,
    });
    mockReminders = [
      {
        id: 'existing-1',
        title: '既存のリマインダー',
        allDay: false,
        targetAt: '2035-05-13T10:00:00.000Z',
        previousNotifyAt: '2035-05-12T20:00:00.000Z',
        targetNotifyAt: '2035-05-13T10:00:00.000Z',
        expiresAt: '2035-05-13T10:00:00.000Z',
        previousNotificationId: null,
        targetNotificationId: null,
        status: 'active',
        createdAt: '',
        updatedAt: '',
      },
    ];
    mockCreateReminder.mockResolvedValueOnce({
      notification: { status: 'not-scheduled', reason: 'notification-permission-denied' },
    });
    const view = await render(<HomeScreen />);

    await fireEvent.press(view.getByLabelText('リマインダーを追加'));
    await waitFor(() => expect(view.getByTestId('quick-add-open')).toBeOnTheScreen());

    await act(async () => {
      await mockInputSheetOnSave?.('ごみ出し');
    });
    await act(async () => {
      mockUseReminderUiStore.getState().closeQuickAdd();
    });

    await waitFor(() => {
      expect(mockRecordQuickAddCompleted).toHaveBeenCalledWith(1, { eligibleToPrompt: false });
    });
  });

  it('records active bubble deletion for store review and ignores expired reminder deletion', async () => {
    mockSettingsState = makeSettings({
      raiseToSpeakOnboardingCompleted: true,
      notificationPermissionIntroSeen: true,
    });
    const activeReminder: Reminder = {
      id: 'rem-active',
      title: '買い物',
      allDay: false,
      targetAt: '2035-05-13T10:00:00.000Z',
      previousNotifyAt: '2035-05-12T20:00:00.000Z',
      targetNotifyAt: '2035-05-13T10:00:00.000Z',
      expiresAt: '2035-05-13T10:00:00.000Z',
      previousNotificationId: null,
      targetNotificationId: null,
      status: 'active',
      createdAt: '',
      updatedAt: '',
    };
    const expiredReminder: Reminder = {
      ...activeReminder,
      id: 'rem-past',
      status: 'expired',
      targetAt: '2000-01-01T10:00:00.000Z',
      expiresAt: '2000-01-01T10:00:00.000Z',
    };
    mockReminders = [activeReminder, expiredReminder];
    await render(<HomeScreen />);

    await act(async () => {
      await mockDetailSheetOnDelete?.(expiredReminder);
    });
    expect(mockDeleteReminder).toHaveBeenCalledWith('rem-past');
    expect(mockRecordBubbleCompleted).not.toHaveBeenCalled();

    let deletePromise: Promise<void> | undefined;
    await act(async () => {
      deletePromise = mockDetailSheetOnDelete?.(activeReminder);
    });
    await act(async () => {
      mockBoardOnDeleteMotionComplete?.('rem-active', 'bursting');
      await deletePromise;
    });

    await waitFor(() => {
      expect(mockDeleteReminder).toHaveBeenCalledWith('rem-active', { deferCache: true });
      expect(mockRecordBubbleCompleted).toHaveBeenCalledTimes(1);
    });
  });

  it.each([
    ['active', 'bubble'],
    ['expired', 'bubble'],
    ['active', 'list'],
  ] as const)(
    'keeps the notification target open after deleting a different %s reminder in %s mode',
    async (status, homeViewMode) => {
      mockSettingsState = makeSettings({
        homeViewMode,
        raiseToSpeakOnboardingCompleted: true,
        notificationPermissionIntroSeen: true,
      });
      const notifiedReminder: Reminder = {
        id: 'rem-notified',
        title: '通知で開く予定',
        allDay: false,
        targetAt: '2035-05-13T10:00:00.000Z',
        previousNotifyAt: '2035-05-12T20:00:00.000Z',
        targetNotifyAt: '2035-05-13T10:00:00.000Z',
        expiresAt: '2035-05-13T10:00:00.000Z',
        previousNotificationId: null,
        targetNotificationId: null,
        status: 'active',
        createdAt: '',
        updatedAt: '',
      };
      const deletedReminder: Reminder = {
        ...notifiedReminder,
        id: 'rem-deleting',
        title: '削除する予定',
        status,
        expiresAt: status === 'expired' ? '2000-01-01T10:00:00.000Z' : notifiedReminder.expiresAt,
      };
      mockReminders = [deletedReminder, notifiedReminder];
      mockRouteParams = { action: 'view', id: deletedReminder.id, intent: 'notif-before-delete' };
      const view = await render(<HomeScreen />);
      expect(view.getByTestId('detail-open')).toHaveTextContent(deletedReminder.id);

      let completeDelete!: (deleted: boolean) => void;
      mockDeleteReminder.mockReturnValueOnce(
        new Promise<boolean>((resolve) => {
          completeDelete = resolve;
        }),
      );
      let deletion: Promise<void> | undefined;
      await act(async () => {
        deletion = mockDetailSheetOnDelete?.(deletedReminder);
      });
      expect(mockDeleteReminder).toHaveBeenCalledTimes(1);

      mockRouteParams = { action: 'view', id: notifiedReminder.id, intent: 'notif-during-delete' };
      await view.rerender(<HomeScreen />);
      expect(view.getByTestId('detail-open')).toHaveTextContent(notifiedReminder.id);

      await act(async () => {
        mockBoardOnDeleteMotionComplete?.(deletedReminder.id, 'bursting');
        completeDelete(true);
        await deletion;
      });
      expect(view.getByTestId('detail-open')).toHaveTextContent(notifiedReminder.id);
    },
  );

  describe('single reminder deletion from the detail sheet', () => {
    function makeActiveReminder(id: string): Reminder {
      return {
        id,
        title: `予定 ${id}`,
        allDay: false,
        targetAt: '2035-05-13T10:00:00.000Z',
        previousNotifyAt: '2035-05-12T20:00:00.000Z',
        targetNotifyAt: '2035-05-13T10:00:00.000Z',
        expiresAt: '2035-05-13T10:00:00.000Z',
        previousNotificationId: null,
        targetNotificationId: null,
        status: 'active',
        createdAt: '',
        updatedAt: '',
      };
    }

    function pressHardwareBack() {
      return [...mockBackListeners].some((listener) => Boolean(listener()));
    }

    function startDeletion(reminder: Reminder) {
      const state = { settled: false, error: undefined as unknown };
      const promise = (mockDetailSheetOnDelete?.(reminder) ?? Promise.resolve())
        .catch((error: unknown) => {
          state.error = error;
        })
        .finally(() => {
          state.settled = true;
        });
      return { state, promise };
    }

    function expectDeletionLocksReleased() {
      expect(mockBoardDeleteMotion).toBeNull();
      expect(mockBoardFreezeLayout).toBe(false);
      expect(pressHardwareBack()).toBe(false);
    }

    const visibleReminder = makeActiveReminder('rem-visible');
    const hiddenReminder = makeActiveReminder('rem-hidden');
    const laterReminder = makeActiveReminder('rem-later');

    beforeEach(() => {
      mockSettingsState = makeSettings({
        raiseToSpeakOnboardingCompleted: true,
        notificationPermissionIntroSeen: true,
      });
      mockReminders = [visibleReminder, hiddenReminder, laterReminder];
      jest.spyOn(console, 'warn').mockImplementation(() => {});
    });

    it.each([
      ['beyond the rendered bubble capacity', ['rem-visible']],
      ['before the bubble board renders any bubble', []],
    ])(
      'deletes an active reminder %s without waiting for a burst that can never finish',
      async (_label, visibleIds) => {
        mockBoardVisibleReminderIds = visibleIds;
        await render(<HomeScreen />);

        let deletion!: ReturnType<typeof startDeletion>;
        await act(async () => {
          deletion = startDeletion(hiddenReminder);
        });

        expect(deletion.state).toEqual({ settled: true, error: undefined });
        expect(mockDeleteReminder).toHaveBeenCalledWith('rem-hidden', { deferCache: true });
        expect(mockRemoveReminder).toHaveBeenCalledWith('rem-hidden');
        expect(mockRefreshReminders).toHaveBeenCalledWith({ silent: true });
        expect(mockRecordBubbleCompleted).toHaveBeenCalledTimes(1);
        expectDeletionLocksReleased();

        let nextDeletion!: ReturnType<typeof startDeletion>;
        await act(async () => {
          nextDeletion = startDeletion(laterReminder);
        });
        expect(nextDeletion.state.settled).toBe(true);
        expect(mockDeleteReminder).toHaveBeenCalledWith('rem-later', { deferCache: true });
        expect(mockRemoveReminder).toHaveBeenCalledWith('rem-later');
      },
    );

    it('keeps the burst animation path for a reminder whose bubble is rendered', async () => {
      mockBoardVisibleReminderIds = ['rem-visible'];
      await render(<HomeScreen />);

      let deletion!: ReturnType<typeof startDeletion>;
      await act(async () => {
        deletion = startDeletion(visibleReminder);
      });

      expect(mockBoardDeleteMotion).toEqual({ reminderId: 'rem-visible', phase: 'bursting' });
      expect(mockBoardFreezeLayout).toBe(true);
      expect(mockDeleteReminder).toHaveBeenCalledWith('rem-visible', { deferCache: true });
      expect(deletion.state.settled).toBe(false);
      expect(mockRemoveReminder).not.toHaveBeenCalled();
      expect(pressHardwareBack()).toBe(true);

      await act(async () => {
        mockBoardOnDeleteMotionComplete?.('rem-visible', 'bursting');
        await deletion.promise;
      });

      expect(deletion.state).toEqual({ settled: true, error: undefined });
      expect(mockRemoveReminder).toHaveBeenCalledWith('rem-visible');
      expect(mockRefreshReminders).toHaveBeenCalledWith({ silent: true });
      expectDeletionLocksReleased();
    });

    it('releases a pending burst on switch to list and deletes list rows without waiting', async () => {
      mockBoardVisibleReminderIds = [visibleReminder.id, hiddenReminder.id];
      const view = await render(<HomeScreen />);
      expect(view.getByLabelText(/^シャボン玉の色/)).toBeOnTheScreen();
      let bubbleDeletion!: ReturnType<typeof startDeletion>;
      await act(async () => {
        bubbleDeletion = startDeletion(visibleReminder);
      });
      expect(bubbleDeletion.state.settled).toBe(false);

      mockReminders = [hiddenReminder, laterReminder];
      await act(async () => {
        mockSetSettingsState({ ...makeSettings(), homeViewMode: 'list' });
      });
      expect(bubbleDeletion.state.settled).toBe(true);
      expect(mockRecordBubbleCompleted).toHaveBeenCalledTimes(1);
      expect(view.queryByLabelText(/^シャボン玉の色/)).toBeNull();
      const row = view.getByLabelText(`${hiddenReminder.title}の詳細を開く`);
      await fireEvent.press(row);
      expect(view.getByTestId('detail-open')).toHaveTextContent(hiddenReminder.id);

      let listDeletion!: ReturnType<typeof startDeletion>;
      await act(async () => {
        listDeletion = startDeletion(hiddenReminder);
      });
      expect(listDeletion.state.settled).toBe(true);
      expect(mockRemoveReminder).toHaveBeenCalledWith(hiddenReminder.id);
      expect(mockRecordBubbleCompleted).toHaveBeenCalledTimes(1);

      mockBoardVisibleReminderIds = [laterReminder.id];
      await act(async () => {
        mockSetSettingsState(makeSettings());
      });
      expect(view.getByLabelText(/^シャボン玉の色/)).toBeOnTheScreen();
      let nextBubbleDeletion!: ReturnType<typeof startDeletion>;
      await act(async () => {
        nextBubbleDeletion = startDeletion(laterReminder);
      });
      expect(nextBubbleDeletion.state.settled).toBe(false);
      await act(async () => {
        mockBoardOnDeleteMotionComplete?.(laterReminder.id, 'bursting');
      });
      expect(nextBubbleDeletion.state.settled).toBe(true);
      expect(mockRecordBubbleCompleted).toHaveBeenCalledTimes(2);
    });

    it('bulk deletes selected list rows after switching from visible bubbles', async () => {
      const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
      mockDeleteReminders.mockResolvedValueOnce([visibleReminder.id, hiddenReminder.id]);
      mockBoardVisibleReminderIds = [visibleReminder.id, hiddenReminder.id];
      const view = await render(<HomeScreen />);
      await act(async () => {
        mockSetSettingsState(makeSettings({ homeViewMode: 'list' }));
      });

      await fireEvent(view.getByLabelText(`${visibleReminder.title}の詳細を開く`), 'longPress');
      expect(
        view.getByRole('checkbox', { name: `${visibleReminder.title}を選択解除` }),
      ).toBeOnTheScreen();
      await fireEvent.press(view.getByRole('checkbox', { name: `${hiddenReminder.title}を選択` }));
      await fireEvent.press(view.getByLabelText('2件を削除'));

      await act(async () => {
        alert.mock.lastCall?.[2]?.find((button) => button.style === 'destructive')?.onPress?.();
      });
      expect(mockDeleteReminders).toHaveBeenCalledWith([visibleReminder.id, hiddenReminder.id], {
        deferCache: true,
      });
      expect(mockRemoveReminders).toHaveBeenCalledWith([visibleReminder.id, hiddenReminder.id]);
      expect(mockRecordBubbleCompleted).not.toHaveBeenCalled();
      expect(view.queryByRole('checkbox')).toBeNull();
    });

    it('finishes the burst wait when the bubble stops rendering mid-motion', async () => {
      mockBoardVisibleReminderIds = ['rem-visible'];
      const view = await render(<HomeScreen />);

      let deletion!: ReturnType<typeof startDeletion>;
      await act(async () => {
        deletion = startDeletion(visibleReminder);
      });
      expect(mockBoardDeleteMotion).toEqual({ reminderId: 'rem-visible', phase: 'bursting' });
      expect(deletion.state.settled).toBe(false);

      mockBoardVisibleReminderIds = [];
      await view.rerender(<HomeScreen />);
      await act(async () => {
        await deletion.promise;
      });

      expect(deletion.state).toEqual({ settled: true, error: undefined });
      expect(mockRemoveReminder).toHaveBeenCalledWith('rem-visible');
      expectDeletionLocksReleased();
    });

    it('restores a rendered bubble and releases every deletion lock when deletion fails', async () => {
      mockBoardVisibleReminderIds = ['rem-visible'];
      mockDeleteReminder.mockRejectedValueOnce(new Error('db failed'));
      await render(<HomeScreen />);

      let deletion!: ReturnType<typeof startDeletion>;
      await act(async () => {
        deletion = startDeletion(visibleReminder);
      });
      await act(async () => {
        mockBoardOnDeleteMotionComplete?.('rem-visible', 'bursting');
      });
      expect(mockBoardDeleteMotion).toEqual({ reminderId: 'rem-visible', phase: 'restoring' });
      expect(deletion.state.settled).toBe(false);

      await act(async () => {
        mockBoardOnDeleteMotionComplete?.('rem-visible', 'restoring');
        await deletion.promise;
      });

      expect(deletion.state.settled).toBe(true);
      expect(deletion.state.error).toEqual(new Error('db failed'));
      expect(mockRemoveReminder).not.toHaveBeenCalled();
      expectDeletionLocksReleased();

      await act(async () => {
        startDeletion(visibleReminder);
      });
      expect(mockDeleteReminder).toHaveBeenCalledTimes(2);
      expect(mockBoardDeleteMotion).toEqual({ reminderId: 'rem-visible', phase: 'bursting' });
    });

    it.each([
      ['rejects', () => mockDeleteReminder.mockRejectedValueOnce(new Error('db failed'))],
      ['finds no row', () => mockDeleteReminder.mockResolvedValueOnce(false)],
    ])(
      'rejects without a motion and releases every deletion lock when hidden deletion %s',
      async (_label, arrangeFailure) => {
        mockBoardVisibleReminderIds = ['rem-visible'];
        arrangeFailure();
        await render(<HomeScreen />);

        let deletion!: ReturnType<typeof startDeletion>;
        await act(async () => {
          deletion = startDeletion(hiddenReminder);
        });

        expect(deletion.state.settled).toBe(true);
        expect(deletion.state.error).toBeInstanceOf(Error);
        expect(mockRemoveReminder).not.toHaveBeenCalled();
        expect(mockRecordBubbleCompleted).not.toHaveBeenCalled();
        expectDeletionLocksReleased();

        let retry!: ReturnType<typeof startDeletion>;
        await act(async () => {
          retry = startDeletion(hiddenReminder);
        });
        expect(retry.state).toEqual({ settled: true, error: undefined });
        expect(mockRemoveReminder).toHaveBeenCalledWith('rem-hidden');
      },
    );
  });

  it('opens an expired reminder detail sheet from a view intent after onboarding closes', async () => {
    const expiredReminder: Reminder = {
      id: 'rem-past-notif',
      title: '昨日の薬',
      allDay: false,
      targetAt: '2026-11-16T08:00:00.000Z',
      previousNotifyAt: '2026-11-15T20:00:00.000Z',
      targetNotifyAt: '2026-11-16T08:00:00.000Z',
      expiresAt: '2026-11-16T08:00:00.000Z',
      previousNotificationId: null,
      targetNotificationId: null,
      status: 'expired',
      createdAt: '2026-11-15T10:00:00.000Z',
      updatedAt: '2026-11-15T10:00:00.000Z',
    };
    mockReminders = [expiredReminder];
    mockRouteParams = { action: 'view', id: 'rem-past-notif', intent: 'notif-past-1' };
    const view = await render(<HomeScreen />);

    expect(mockOpenedDetailReminderId).toBeNull();

    await fireEvent.press(view.getByText('オフのままはじめる'));
    await waitFor(() => {
      expect(view.getByTestId('detail-open')).toHaveTextContent('rem-past-notif');
    });
  });

  it('alerts once without 自動消滅 when a view intent targets a deleted reminder and does not re-fire on rerender', async () => {
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    mockSettingsState = makeSettings({ raiseToSpeakOnboardingCompleted: true });
    mockReminders = [];
    mockRouteParams = { action: 'view', id: 'rem-deleted', intent: 'notif-deleted-1' };

    const view = await render(<HomeScreen />);
    await waitFor(() => {
      expect(alertSpy).toHaveBeenCalledTimes(1);
    });
    expect(alertSpy).toHaveBeenCalledWith(
      'リマインダーが見つかりません',
      'この予定はすでに削除されています。',
    );
    const alertMessage = alertSpy.mock.calls[0]?.[1];
    expect(typeof alertMessage === 'string' && alertMessage.includes('自動消滅')).toBe(false);

    await view.rerender(<HomeScreen />);
    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(mockOpenedDetailReminderId).toBeNull();
  });

  it('renders the slim one-line next reminder pill with preserved accessibility label and opens detail on press', async () => {
    mockSettingsState = makeSettings({ raiseToSpeakOnboardingCompleted: true });
    mockReminders = [
      {
        id: 'rem-next',
        title: '歯医者の予約をする',
        allDay: false,
        targetAt: '2035-05-13T10:00:00.000Z',
        previousNotifyAt: '2035-05-12T20:00:00.000Z',
        targetNotifyAt: '2035-05-13T10:00:00.000Z',
        expiresAt: '2035-05-13T10:00:00.000Z',
        previousNotificationId: null,
        targetNotificationId: null,
        status: 'active',
        createdAt: '',
        updatedAt: '',
      },
    ];

    const view = await render(<HomeScreen />);
    const nextPill = view.getByLabelText(/^次のリマインド、歯医者の予約をする、/);
    expect(nextPill).toBeOnTheScreen();
    expect(view.getByText('歯医者の予約をする').props.numberOfLines).toBe(1);

    await fireEvent.press(nextPill);
    expect(view.getByTestId('detail-open')).toHaveTextContent('rem-next');
  });

  it('protects next reminder title width and prevents datetime overflow on 320dp narrow screens with large OS font scale and next-year date', async () => {
    const reactNative = jest.requireActual<typeof import('react-native')>('react-native');
    jest.spyOn(reactNative, 'useWindowDimensions').mockReturnValue({
      width: 320,
      height: 640,
      scale: 2,
      fontScale: 1.6,
    });
    mockSettingsState = makeSettings({ raiseToSpeakOnboardingCompleted: true });
    const nextYearTarget = new Date(2035, 11, 31, 23, 59, 0, 0).toISOString();
    mockReminders = [
      {
        id: 'rem-next-year',
        title: '年末の買い物リストを確認する',
        allDay: false,
        targetAt: nextYearTarget,
        previousNotifyAt: new Date(2035, 11, 30, 20, 0, 0, 0).toISOString(),
        targetNotifyAt: nextYearTarget,
        expiresAt: nextYearTarget,
        previousNotificationId: null,
        targetNotificationId: null,
        status: 'active',
        createdAt: '',
        updatedAt: '',
      },
    ];

    const view = await render(<HomeScreen />);
    const nextPill = view.getByLabelText(/^次のリマインド、年末の買い物リストを確認する、/);
    const kickerText = view.getByText('次');
    const titleText = view.getByText('年末の買い物リストを確認する');
    const dateTimeText = view.getByText(/^2035\/12\/31（.） 23:59$/);

    const pillStyle = StyleSheet.flatten(nextPill.props.style);
    const titleStyle = StyleSheet.flatten(titleText.props.style);
    const dateTimeStyle = StyleSheet.flatten(dateTimeText.props.style);

    expect(pillStyle.overflow).toBe('hidden');
    expect(Number(pillStyle.paddingHorizontal)).toBeLessThanOrEqual(10);
    expect(Number(pillStyle.gap)).toBeLessThanOrEqual(6);

    expect(kickerText.props.numberOfLines).toBe(1);
    expect(kickerText.props.maxFontSizeMultiplier).toBe(MAX_BUBBLE_FONT_SCALE);

    expect(titleText.props.numberOfLines).toBe(1);
    expect(titleText.props.ellipsizeMode).toBe('tail');
    expect(titleText.props.maxFontSizeMultiplier).toBe(MAX_BUBBLE_FONT_SCALE);
    expect(titleStyle.flex).toBe(1);
    expect(titleStyle.minWidth).toBe(0);

    expect(dateTimeText.props.numberOfLines).toBe(1);
    expect(dateTimeText.props.ellipsizeMode).toBe('tail');
    expect(dateTimeText.props.maxFontSizeMultiplier).toBe(MAX_BUBBLE_FONT_SCALE);
    expect(dateTimeStyle.flexShrink).toBe(1);
    expect(dateTimeStyle.maxWidth).toBe('45%');

    await fireEvent.press(nextPill);
    expect(view.getByTestId('detail-open')).toHaveTextContent('rem-next-year');
  });

  it('keeps the home add button circular and opens Quick Add beside the four legend items at 320dp', async () => {
    const reactNative = jest.requireActual<typeof import('react-native')>('react-native');
    jest.spyOn(reactNative, 'useWindowDimensions').mockReturnValue({
      width: 320,
      height: 640,
      scale: 2,
      fontScale: 1,
    });
    mockSettingsState = makeSettings({ raiseToSpeakOnboardingCompleted: true });
    const nextYearTarget = new Date(2035, 11, 31, 23, 59, 0, 0).toISOString();
    mockReminders = [
      {
        id: 'rem-next-year',
        title: '年末の買い物リストを確認する',
        allDay: false,
        targetAt: nextYearTarget,
        previousNotifyAt: new Date(2035, 11, 30, 20, 0, 0, 0).toISOString(),
        targetNotifyAt: nextYearTarget,
        expiresAt: nextYearTarget,
        previousNotificationId: null,
        targetNotificationId: null,
        status: 'active',
        createdAt: '',
        updatedAt: '',
      },
    ];

    const view = await render(<HomeScreen />);
    const controls = view.getByTestId('home-bottom-controls');
    const addButton = view.getByLabelText('リマインダーを追加');
    const style = StyleSheet.flatten(addButton.props.style);
    expect(Number(style.width)).toBeGreaterThanOrEqual(48);
    expect(style.height).toBe(style.width);
    expect(style.borderRadius).toBe(Number(style.width) / 2);
    expect(style.flexShrink).toBe(0);
    for (const label of ['今日', '明日', '2-3日', '4日+']) {
      expect(within(controls).getByText(label)).toBeOnTheScreen();
    }

    await fireEvent.press(addButton);
    expect(view.getByTestId('quick-add-open')).toBeOnTheScreen();
  });

  it('keeps the ADR 0008 past-reminders one-line entry (>=44dp) clear of the floating bottom bar and hidden when zero', async () => {
    mockSettingsState = makeSettings({ raiseToSpeakOnboardingCompleted: true });
    const upcoming: Reminder = {
      id: 'rem-upcoming',
      title: '牛乳を買う',
      allDay: false,
      targetAt: '2035-05-13T10:00:00.000Z',
      previousNotifyAt: '2035-05-12T20:00:00.000Z',
      targetNotifyAt: '2035-05-13T10:00:00.000Z',
      expiresAt: '2035-05-13T10:00:00.000Z',
      previousNotificationId: null,
      targetNotificationId: null,
      status: 'active',
      createdAt: '',
      updatedAt: '',
    };
    const past: Reminder = {
      ...upcoming,
      id: 'rem-past',
      title: '昨日の買い物',
      status: 'expired',
      targetAt: '2000-01-01T10:00:00.000Z',
      expiresAt: '2000-01-01T10:00:00.000Z',
    };

    mockReminders = [upcoming];
    const view = await render(<HomeScreen />);
    expect(view.queryByLabelText(/^過ぎた予定、/)).toBeNull();

    mockReminders = [upcoming, past];
    await view.rerender(<HomeScreen />);

    const boardContainerStyle = StyleSheet.flatten(
      view.getByTestId('home-bubble-board-container').props.style,
    );
    const bottomControlsStyle = StyleSheet.flatten(
      view.getByTestId('home-bottom-controls').props.style,
    );
    const addButtonStyle = StyleSheet.flatten(
      view.getByLabelText('リマインダーを追加').props.style,
    );
    const pastEntryButton = view.getByLabelText('過ぎた予定、1件を開く');
    const pastEntryStyle = StyleSheet.flatten(pastEntryButton.props.style);

    const bottomBarTop =
      Number(bottomControlsStyle.bottom ?? 0) + Number(addButtonStyle.height ?? 0);
    expect(Number(boardContainerStyle.paddingBottom ?? 0)).toBeGreaterThan(bottomBarTop);
    expect(Number(pastEntryStyle.minHeight ?? 0)).toBeGreaterThanOrEqual(44);
    expect(view.getByTestId('home-past-reminders-entry-container')).toBeOnTheScreen();
  });

  it('tracks recentlyAddedIds, returns showSuccessFeedback=true, and preserves ADR 0009 store-review timing on normal saves', async () => {
    jest.useFakeTimers();
    try {
      mockSettingsState = makeSettings({ raiseToSpeakOnboardingCompleted: true });
      mockCreateReminder.mockResolvedValueOnce({
        reminder: {
          id: 'rem-new-1',
          title: '牛乳を買う',
          allDay: false,
          targetAt: '2035-05-13T10:00:00.000Z',
          previousNotifyAt: '2035-05-12T20:00:00.000Z',
          targetNotifyAt: '2035-05-13T10:00:00.000Z',
          expiresAt: '2035-05-13T10:00:00.000Z',
          previousNotificationId: null,
          targetNotificationId: null,
          status: 'active',
          createdAt: '',
          updatedAt: '',
        },
        notification: { status: 'scheduled' },
      });

      await render(<HomeScreen />);
      await act(async () => {
        mockUseReminderUiStore.getState().openQuickAdd('18:00');
      });

      let outcome: unknown;
      await act(async () => {
        outcome = await mockInputSheetOnSave?.('牛乳を買う');
      });

      expect(outcome).toEqual({ showSuccessFeedback: true });
      expect(mockBoardRecentlyAddedIds?.has('rem-new-1')).toBe(true);
      expect(mockRecordQuickAddCompleted).not.toHaveBeenCalled();

      await act(async () => {
        mockUseReminderUiStore.getState().closeQuickAdd();
      });
      expect(mockRecordQuickAddCompleted).toHaveBeenCalledTimes(1);
      expect(mockRecordQuickAddCompleted).toHaveBeenCalledWith(1, { eligibleToPrompt: true });
      expect(mockBoardRecentlyAddedIds?.has('rem-new-1')).toBe(true);

      await act(async () => {
        jest.advanceTimersByTime(1200);
      });
      expect(mockBoardRecentlyAddedIds?.size).toBe(0);
    } finally {
      jest.useRealTimers();
    }
  });

  it.each(['scheduled', 'partial'] as const)(
    'closes quick add at the free limit after a %s notification result',
    async (notificationStatus) => {
      jest.useFakeTimers();
      try {
        const announce = jest
          .spyOn(AccessibilityInfo, 'announceForAccessibility')
          .mockImplementation(() => {});
        const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
        mockSettingsState = makeSettings({ raiseToSpeakOnboardingCompleted: true });
        mockReminders = Array.from({ length: FREE_ACTIVE_REMINDER_LIMIT - 1 }, (_, index) => ({
          id: `existing-${index}`,
          title: '既存のリマインダー',
          allDay: false,
          targetAt: '2035-05-13T10:00:00.000Z',
          previousNotifyAt: '2035-05-12T20:00:00.000Z',
          targetNotifyAt: '2035-05-13T10:00:00.000Z',
          expiresAt: '2035-05-13T10:00:00.000Z',
          previousNotificationId: null,
          targetNotificationId: null,
          status: 'active',
          createdAt: '',
          updatedAt: '',
        }));
        mockCreateReminder.mockResolvedValueOnce({ notification: { status: notificationStatus } });
        const view = await render(<HomeScreen />);

        await fireEvent.press(view.getByLabelText('リマインダーを追加'));
        expect(view.getByTestId('quick-add-open')).toBeOnTheScreen();
        expect(mockRecordQuickAddCompleted).not.toHaveBeenCalled();

        await act(async () => {
          await mockInputSheetOnSave?.('牛乳を買う');
        });

        expect(view.queryByTestId('quick-add-open')).toBeNull();
        expect(mockRecordQuickAddCompleted).toHaveBeenCalledTimes(1);
        expect(mockRecordQuickAddCompleted).toHaveBeenCalledWith(1, {
          eligibleToPrompt: notificationStatus === 'scheduled',
        });
        if (notificationStatus === 'partial') {
          expect(alert).toHaveBeenCalledTimes(1);
          expect(view.queryByTestId('reminder-save-feedback-pill')).toBeNull();
          expect(announce).not.toHaveBeenCalled();
          return;
        }

        expect(alert).not.toHaveBeenCalled();
        expect(view.getByTestId('reminder-save-feedback-pill')).toBeOnTheScreen();
        expect(announce).toHaveBeenCalledTimes(1);
        expect(announce).toHaveBeenCalledWith('追加しました');
        await act(async () => {
          jest.advanceTimersByTime(REMINDER_SAVE_FEEDBACK_PILL_DURATION_MS - 1);
        });
        expect(view.getByTestId('reminder-save-feedback-pill')).toBeOnTheScreen();
        await act(async () => {
          jest.advanceTimersByTime(1);
        });
        expect(view.queryByTestId('reminder-save-feedback-pill')).toBeNull();
      } finally {
        jest.useRealTimers();
      }
    },
  );

  it('returns showSuccessFeedback=false and omits recentlyAddedIds when a notification-warning alert is shown', async () => {
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    mockSettingsState = makeSettings({ raiseToSpeakOnboardingCompleted: true });
    mockCreateReminder.mockResolvedValueOnce({
      reminder: {
        id: 'rem-warn-1',
        title: '通知なし予定',
        allDay: false,
        targetAt: '2035-05-13T10:00:00.000Z',
        previousNotifyAt: '2035-05-12T20:00:00.000Z',
        targetNotifyAt: '2035-05-13T10:00:00.000Z',
        expiresAt: '2035-05-13T10:00:00.000Z',
        previousNotificationId: null,
        targetNotificationId: null,
        status: 'active',
        createdAt: '',
        updatedAt: '',
      },
      notification: { status: 'partial' },
    });

    await render(<HomeScreen />);
    await act(async () => {
      mockUseReminderUiStore.getState().openQuickAdd('18:00');
    });

    let outcome: unknown;
    await act(async () => {
      outcome = await mockInputSheetOnSave?.('通知なし予定');
    });

    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(outcome).toEqual({ showSuccessFeedback: false });
    expect(mockBoardRecentlyAddedIds?.has('rem-warn-1')).toBe(false);
  });
});
