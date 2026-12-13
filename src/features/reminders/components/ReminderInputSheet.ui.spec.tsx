import { act, cleanup, fireEvent, render } from '@testing-library/react-native';
import * as Haptics from 'expo-haptics';
import { AccessibilityInfo, Platform } from 'react-native';

import { useAppServices } from '../../../bootstrap/appServicesContext';
import type {
  VoiceInputAvailability,
  VoiceInputEvent,
} from '../../../lib/voice-input/voiceInputTypes';
import { useReminderUiStore } from '../stores/reminderUiStore';
import { REMINDER_SAVE_FEEDBACK_PILL_DURATION_MS } from '../utils/reminderSaveFeedback';
import { ReminderInputSheet } from './ReminderInputSheet';

let mockReducedMotion = false;
const mockWithSpring = jest.fn((value: number, _config?: unknown) => value);
const mockWithTiming = jest.fn((value: number, _config?: unknown) => value);

jest.mock('react-native-reanimated', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    __esModule: true,
    default: { View },
    Easing: {
      cubic: (value: number) => value,
      out: (fn: (value: number) => number) => fn,
    },
    useReducedMotion: () => mockReducedMotion,
    useSharedValue: (value: unknown) => React.useRef({ value }).current,
    useAnimatedStyle: (callback: () => unknown) => callback(),
    cancelAnimation: jest.fn(),
    runOnJS: (callback: unknown) => callback,
    withSpring: (value: number, config?: unknown) => mockWithSpring(value, config),
    withTiming: (value: number, config?: unknown) => mockWithTiming(value, config),
  };
});

jest.mock('react-native-gesture-handler', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  const createGesture = () => {
    const gesture: Record<string, unknown> = {};
    for (const name of [
      'enabled',
      'minDistance',
      'activeOffsetX',
      'failOffsetY',
      'maxDuration',
      'maxDistance',
      'onBegin',
      'onStart',
      'onUpdate',
      'onEnd',
      'onFinalize',
    ]) {
      gesture[name] = () => gesture;
    }
    return gesture;
  };
  return {
    Gesture: {
      Pan: createGesture,
      Tap: createGesture,
      Simultaneous: () => ({}),
    },
    GestureDetector: ({ children }: { children: React.ReactNode }) =>
      React.createElement(View, null, children),
  };
});

jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn(() => Promise.resolve()),
  selectionAsync: jest.fn(() => Promise.resolve()),
  notificationAsync: jest.fn(() => Promise.resolve()),
  ImpactFeedbackStyle: { Light: 'light', Medium: 'medium', Heavy: 'heavy' },
  NotificationFeedbackType: { Success: 'success', Error: 'error' },
}));

jest.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
  SafeAreaInsetsContext: null,
}));

jest.mock('@react-native-community/datetimepicker', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return function MockDateTimePicker(props: Record<string, unknown>) {
    return React.createElement(View, { testID: 'date-time-picker', ...props });
  };
});

jest.mock('../../../bootstrap/appServicesContext', () => {
  const voiceInput = {
    abort: jest.fn(),
    getAvailability: jest.fn(),
    start: jest.fn(),
    subscribe: jest.fn(() => ({ remove: jest.fn() })),
  };
  const analytics = {
    captureVoiceInputStarted: jest.fn(),
    captureVoiceInputResult: jest.fn(),
  };
  return { useAppServices: () => ({ voiceInput, analytics }) };
});

describe('ReminderInputSheet voice input startup', () => {
  const voiceInput = jest.mocked(useAppServices().voiceInput);
  let emit: (event: VoiceInputEvent) => void;

  beforeEach(() => {
    jest.clearAllMocks();
    useReminderUiStore.getState().closeQuickAdd();
    voiceInput.getAvailability.mockResolvedValue({ status: 'ready', canAskAgain: true });
    voiceInput.start.mockResolvedValue(undefined);
    voiceInput.subscribe.mockImplementation((listener) => {
      emit = listener;
      return { remove: jest.fn() };
    });
    useReminderUiStore.getState().openQuickAdd('18:00', { inputMode: 'voice' });
  });

  afterEach(() => {
    cleanup();
    useReminderUiStore.getState().closeQuickAdd();
  });

  it('aborts again when start resolves after the user cancelled the operation', async () => {
    const start = Promise.withResolvers<void>();
    voiceInput.start.mockReturnValue(start.promise);
    const view = await render(<ReminderInputSheet defaultTargetTime="18:00" />);
    expect(voiceInput.start).toHaveBeenCalledTimes(1);
    expect(view.getByText('準備しています…')).toBeOnTheScreen();

    await fireEvent.press(view.getByRole('button', { name: '音声入力をキャンセル' }));
    expect(voiceInput.abort).toHaveBeenCalledTimes(1);

    await act(async () => start.resolve());
    expect(voiceInput.abort).toHaveBeenCalledTimes(2);
    expect(view.queryByText('聞いています…')).toBeNull();
    expect(Haptics.impactAsync).not.toHaveBeenCalledWith(Haptics.ImpactFeedbackStyle.Heavy);
  });

  it('does not enter listening or vibrate when start arrives after the sheet closes', async () => {
    const view = await render(<ReminderInputSheet defaultTargetTime="18:00" />);
    expect(view.getByText('準備しています…')).toBeOnTheScreen();

    await act(async () => useReminderUiStore.getState().closeQuickAdd());
    await act(async () => emit({ type: 'start' }));

    expect(voiceInput.abort).toHaveBeenCalledTimes(1);
    expect(view.queryByText('聞いています…')).toBeNull();
    expect(Haptics.impactAsync).not.toHaveBeenCalledWith(Haptics.ImpactFeedbackStyle.Heavy);
  });

  it('does not call start when availability resolves after the sheet closes', async () => {
    const availability = Promise.withResolvers<VoiceInputAvailability>();
    voiceInput.getAvailability.mockReturnValue(availability.promise);
    const view = await render(<ReminderInputSheet defaultTargetTime="18:00" />);
    expect(view.getByText('準備しています…')).toBeOnTheScreen();

    await act(async () => useReminderUiStore.getState().closeQuickAdd());
    await act(async () => availability.resolve({ status: 'ready', canAskAgain: true }));

    expect(voiceInput.start).not.toHaveBeenCalled();
    expect(view.queryByText('準備しています…')).toBeNull();
    expect(Haptics.impactAsync).not.toHaveBeenCalledWith(Haptics.ImpactFeedbackStyle.Heavy);
  });

  it('aborts a late start event after the phone returns upright during startup', async () => {
    const view = await render(<ReminderInputSheet defaultTargetTime="18:00" />);
    expect(view.getByText('準備しています…')).toBeOnTheScreen();

    await act(async () => useReminderUiStore.getState().requestVoiceInputStop());
    await act(async () => emit({ type: 'start' }));

    expect(voiceInput.abort).toHaveBeenCalledTimes(2);
    expect(view.queryByText('聞いています…')).toBeNull();
    expect(Haptics.impactAsync).not.toHaveBeenCalledWith(Haptics.ImpactFeedbackStyle.Heavy);
  });
});

jest.mock('@gorhom/bottom-sheet', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const { View, TextInput } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    BottomSheetModal: React.forwardRef(function MockBottomSheetModal(
      { children }: { children: React.ReactNode },
      ref,
    ) {
      React.useImperativeHandle(ref, () => ({ present: jest.fn(), dismiss: jest.fn() }));
      return React.createElement(View, null, children);
    }),
    BottomSheetScrollView: View,
    BottomSheetBackdrop: View,
    BottomSheetTextInput: TextInput,
  };
});

describe('ReminderInputSheet custom time selection', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date(2030, 4, 12, 13, 37));
    useReminderUiStore.getState().closeQuickAdd();
    useReminderUiStore.getState().resetInput('18:00');
  });

  afterEach(() => {
    cleanup();
    useReminderUiStore.getState().closeQuickAdd();
    jest.useRealTimers();
  });

  it('keeps an explicitly chosen earlier custom time instead of snapping back to 18:00, and lets the user switch to tomorrow to add it', async () => {
    await act(async () => {
      useReminderUiStore.getState().openQuickAdd('18:00');
    });

    const onSave = jest.fn(async () => {});
    const view = await render(<ReminderInputSheet defaultTargetTime="18:00" onSave={onSave} />);

    // Open custom time picker while Today is still selected (default time is 18:00).
    await fireEvent.press(view.getByText('時刻'));
    await fireEvent(
      view.getByTestId('date-time-picker'),
      'change',
      { type: 'set' },
      new Date(2030, 4, 12, 9, 15),
    );
    await fireEvent.press(view.getByText('この時刻にする'));

    // Chosen custom time must remain 09:15 (not overwritten back to 18:00).
    expect(useReminderUiStore.getState().timeDigits).toBe('0915');
    expect(view.getAllByText('09:15').length).toBeGreaterThanOrEqual(1);
    expect(
      view.getByText('過去の日時は選べません。お知らせを受け取る未来の日時を選んでください。'),
    ).toBeOnTheScreen();
    expect(view.getByRole('button', { name: '追加' })).toBeDisabled();

    // Switching to Tomorrow keeps 09:15 and enables adding.
    await fireEvent.press(view.getByText('明日'));
    expect(useReminderUiStore.getState().timeDigits).toBe('0915');
    expect(
      view.queryByText('過去の日時は選べません。お知らせを受け取る未来の日時を選んでください。'),
    ).toBeNull();
    expect(view.getByRole('button', { name: '追加' })).not.toBeDisabled();

    // Even switching back to Today preserves the user-chosen 09:15 instead of overwriting with 18:00.
    await fireEvent.press(view.getByText('今日'));
    expect(useReminderUiStore.getState().timeDigits).toBe('0915');
  });

  it('commits a future custom time for today and does not fall back to 18:00', async () => {
    await act(async () => {
      useReminderUiStore.getState().openQuickAdd('18:00');
    });

    const view = await render(<ReminderInputSheet defaultTargetTime="18:00" onSave={jest.fn()} />);

    await fireEvent.press(view.getByText('時刻'));
    await fireEvent(
      view.getByTestId('date-time-picker'),
      'change',
      { type: 'set' },
      new Date(2030, 4, 12, 14, 30),
    );
    await fireEvent.press(view.getByText('この時刻にする'));

    expect(useReminderUiStore.getState().timeDigits).toBe('1430');
    expect(view.getAllByText('14:30').length).toBeGreaterThanOrEqual(1);
    expect(view.getByRole('button', { name: '追加' })).not.toBeDisabled();
  });

  it('keeps automatically corrected times eligible for correction after time passes', async () => {
    await act(async () => {
      useReminderUiStore.getState().openQuickAdd('08:00');
    });
    const view = await render(<ReminderInputSheet defaultTargetTime="08:00" />);

    await fireEvent.press(view.getByText('明日'));
    await fireEvent.press(view.getByText('今日'));
    expect(useReminderUiStore.getState().timeDigits).toBe('1800');

    jest.setSystemTime(new Date(2030, 4, 12, 18, 1));
    await fireEvent.press(view.getByText('明日'));
    await fireEvent.press(view.getByText('今日'));

    expect(useReminderUiStore.getState().timeDigits).toBe('2000');
    expect(useReminderUiStore.getState().timeTouched).toBe(false);
    expect(view.getByRole('button', { name: '追加' })).not.toBeDisabled();
  });

  it('refreshes today reference date when reopened after midnight', async () => {
    jest.setSystemTime(new Date(2030, 4, 12, 23, 50));
    await act(async () => {
      useReminderUiStore.getState().openQuickAdd('23:55');
    });
    const view = await render(<ReminderInputSheet defaultTargetTime="23:55" />);
    expect(view.getByText('2030/5/12（日）')).toBeTruthy();

    await act(async () => {
      useReminderUiStore.getState().closeQuickAdd();
    });

    jest.setSystemTime(new Date(2030, 4, 13, 0, 5));
    await act(async () => {
      useReminderUiStore.getState().openQuickAdd('08:00');
    });

    expect(view.getByText('2030/5/13（月）')).toBeTruthy();
  });

  it('initializes to tomorrow and allows saving when defaultDateOffset is 1', async () => {
    jest.setSystemTime(new Date(2030, 4, 12, 23, 56));
    await act(async () => {
      useReminderUiStore.getState().openQuickAdd('08:00', { dateOffset: 1 });
    });
    const view = await render(
      <ReminderInputSheet defaultTargetTime="08:00" defaultDateOffset={1} />,
    );

    expect(useReminderUiStore.getState().dateOffset).toBe(1);
    expect(view.getByText('2030/5/13（月）')).toBeTruthy();
    expect(view.getByRole('button', { name: '追加' })).not.toBeDisabled();
  });

  it('blocks saving when target time passes while the sheet is open', async () => {
    const onSave = jest.fn().mockResolvedValue(undefined);
    jest.setSystemTime(new Date(2030, 4, 12, 17, 59));
    await act(async () => {
      useReminderUiStore.getState().openQuickAdd('18:00');
    });
    const view = await render(<ReminderInputSheet defaultTargetTime="18:00" onSave={onSave} />);

    await fireEvent.changeText(view.getByPlaceholderText('例: 牛乳を買う'), '牛乳を買う');

    jest.setSystemTime(new Date(2030, 4, 12, 18, 1));
    await fireEvent.press(view.getByRole('button', { name: '追加' }));

    expect(onSave).not.toHaveBeenCalled();
    expect(
      view.getAllByText('過去の日時は選べません。お知らせを受け取る未来の日時を選んでください。')
        .length,
    ).toBeGreaterThanOrEqual(1);
  });

  it('refreshes referenceDate when dateOffset changes after crossing midnight while open', async () => {
    jest.setSystemTime(new Date(2030, 4, 12, 23, 50));
    await act(async () => {
      useReminderUiStore.getState().openQuickAdd('23:55');
    });
    const view = await render(<ReminderInputSheet defaultTargetTime="23:55" />);
    expect(view.getByText('2030/5/12（日）')).toBeTruthy();

    jest.setSystemTime(new Date(2030, 4, 13, 0, 5));
    await fireEvent.press(view.getByText('明日'));

    expect(view.getByText('2030/5/14（火）')).toBeTruthy();
  });

  it('auto-refreshes referenceDate at midnight via timer while open', async () => {
    jest.setSystemTime(new Date(2030, 4, 12, 23, 59, 50));
    await act(async () => {
      useReminderUiStore.getState().openQuickAdd('23:59');
    });
    const view = await render(<ReminderInputSheet defaultTargetTime="23:59" />);
    expect(view.getByText('2030/5/12（日）')).toBeTruthy();

    await act(async () => {
      jest.advanceTimersByTime(15_000);
    });

    expect(view.getByText('2030/5/13（月）')).toBeTruthy();
  });

  it('passes locked calendar targetDate to onSave when saving tomorrow 00:01 before midnight', async () => {
    const onSave = jest.fn().mockResolvedValue(undefined);
    jest.setSystemTime(new Date(2030, 4, 12, 23, 59));
    await act(async () => {
      useReminderUiStore.getState().openQuickAdd('00:01', { dateOffset: 1 });
    });
    const view = await render(
      <ReminderInputSheet defaultTargetTime="00:01" defaultDateOffset={1} onSave={onSave} />,
    );

    await fireEvent.changeText(view.getByPlaceholderText('例: 牛乳を買う'), '深夜タスク');
    await fireEvent.press(view.getByRole('button', { name: '追加' }));

    expect(onSave).toHaveBeenCalledWith('深夜タスク', '2030-05-13');
  });

  it('uses selectedTargetDate as initial iOS date picker value and discards draft on cancel or backdrop tap', async () => {
    const originalPlatformOs = Platform.OS;
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'ios' });

    try {
      await act(async () => {
        useReminderUiStore.getState().openQuickAdd('18:00', { dateOffset: 1 });
      });

      const view = await render(
        <ReminderInputSheet defaultTargetTime="18:00" defaultDateOffset={1} />,
      );

      await fireEvent.press(view.getByText('日付'));

      const picker = view.getByTestId('date-time-picker');
      const initialValue = picker.props.value as Date;
      expect(initialValue.getFullYear()).toBe(2030);
      expect(initialValue.getMonth()).toBe(4);
      expect(initialValue.getDate()).toBe(13);

      await fireEvent(picker, 'change', { type: 'set' }, new Date(2030, 4, 20, 12, 0));
      await fireEvent.press(view.getByLabelText('日付選択を閉じる'));

      expect(useReminderUiStore.getState().customTargetDate).toBeNull();

      await fireEvent.press(view.getByText('日付'));
      await fireEvent(
        view.getByTestId('date-time-picker'),
        'change',
        { type: 'set' },
        new Date(2030, 4, 21, 12, 0),
      );
      await fireEvent.press(
        view.getByTestId('date-picker-backdrop', { includeHiddenElements: true }),
      );

      expect(useReminderUiStore.getState().customTargetDate).toBeNull();

      await fireEvent.press(view.getByText('日付'));
      await fireEvent(
        view.getByTestId('date-time-picker'),
        'change',
        { type: 'set' },
        new Date(2030, 4, 22, 12, 0),
      );
      await fireEvent.press(view.getByText('この日付にする'));

      expect(useReminderUiStore.getState().customTargetDate).toBe('2030-05-22');
    } finally {
      Object.defineProperty(Platform, 'OS', { configurable: true, value: originalPlatformOs });
    }
  });

  it('preserves valid iOS draftDate when referenceDate and minCustomDate advance across midnight', async () => {
    const originalPlatformOs = Platform.OS;
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'ios' });

    try {
      jest.setSystemTime(new Date(2030, 4, 12, 23, 59, 50));
      await act(async () => {
        useReminderUiStore.getState().openQuickAdd('18:00');
      });

      const view = await render(<ReminderInputSheet defaultTargetTime="18:00" />);

      await fireEvent.press(view.getByText('日付'));
      await fireEvent(
        view.getByTestId('date-time-picker'),
        'change',
        { type: 'set' },
        new Date(2030, 4, 20, 12, 0),
      );

      await act(async () => {
        jest.advanceTimersByTime(15_000);
      });

      const pickerValue = view.getByTestId('date-time-picker').props.value as Date;
      expect(pickerValue.getFullYear()).toBe(2030);
      expect(pickerValue.getMonth()).toBe(4);
      expect(pickerValue.getDate()).toBe(20);

      await fireEvent.press(view.getByText('この日付にする'));
      expect(useReminderUiStore.getState().customTargetDate).toBe('2030-05-20');
    } finally {
      Object.defineProperty(Platform, 'OS', { configurable: true, value: originalPlatformOs });
    }
  });
});

describe('ReminderInputSheet save success feedback', () => {
  const voiceInput = jest.mocked(useAppServices().voiceInput);
  let emit: (event: VoiceInputEvent) => void;

  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date(2030, 4, 12, 13, 37));
    jest.clearAllMocks();
    mockReducedMotion = false;
    useReminderUiStore.getState().closeQuickAdd();
    useReminderUiStore.getState().resetInput('18:00');
    voiceInput.getAvailability.mockResolvedValue({ status: 'ready', canAskAgain: true });
    voiceInput.start.mockResolvedValue(undefined);
    voiceInput.subscribe.mockImplementation((listener) => {
      emit = listener;
      return { remove: jest.fn() };
    });
  });

  afterEach(() => {
    cleanup();
    useReminderUiStore.getState().closeQuickAdd();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('accepts only one quick add save while the first request is pending', async () => {
    let finishSave: () => void = () => {};
    const onSave = jest.fn(
      () =>
        new Promise<void>((resolve) => {
          finishSave = resolve;
        }),
    );
    useReminderUiStore.getState().openQuickAdd('18:00');
    const view = await render(<ReminderInputSheet defaultTargetTime="18:00" onSave={onSave} />);
    await fireEvent.changeText(view.getByPlaceholderText('例: 牛乳を買う'), '牛乳を買う');
    const button = view.getByRole('button', { name: '追加' });

    await fireEvent.press(button);
    await fireEvent.press(button);

    expect(onSave).toHaveBeenCalledTimes(1);
    await act(async () => finishSave());
  });

  it('plays one light success haptic and shows a brief non-interactive accessible pill while keeping continuous quick add open', async () => {
    const announceSpy = jest
      .spyOn(AccessibilityInfo, 'announceForAccessibility')
      .mockImplementation(() => {});
    const onSave = jest.fn(async () => ({ showSuccessFeedback: true }));
    await act(async () => {
      useReminderUiStore.getState().openQuickAdd('18:00');
    });

    const view = await render(<ReminderInputSheet defaultTargetTime="18:00" onSave={onSave} />);
    const input = view.getByPlaceholderText('例: 牛乳を買う');
    await fireEvent.changeText(input, '牛乳を買う');
    await fireEvent.press(view.getByRole('button', { name: '追加' }));

    expect(onSave).toHaveBeenCalledWith('牛乳を買う', '2030-05-12');
    expect(Haptics.notificationAsync).toHaveBeenCalledTimes(1);
    expect(Haptics.notificationAsync).toHaveBeenCalledWith(
      Haptics.NotificationFeedbackType.Success,
    );
    expect(useReminderUiStore.getState().isQuickAddOpen).toBe(true);
    expect(useReminderUiStore.getState().title).toBe('');

    const pill = view.getByTestId('reminder-save-feedback-pill');
    expect(pill).toBeOnTheScreen();
    expect(pill.props.pointerEvents).toBe('none');
    expect(pill.props.accessibilityLiveRegion).toBe('polite');
    expect(pill.props.accessibilityLabel).toBe('追加しました');
    expect(announceSpy).toHaveBeenCalledWith('追加しました');

    await act(async () => {
      jest.advanceTimersByTime(REMINDER_SAVE_FEEDBACK_PILL_DURATION_MS - 1);
    });
    expect(view.getByTestId('reminder-save-feedback-pill')).toBeOnTheScreen();

    await act(async () => {
      jest.advanceTimersByTime(1);
    });
    expect(view.queryByTestId('reminder-save-feedback-pill')).toBeNull();
  });

  it('plays success haptic and shows the completion pill after saving raise-to-speak voice input', async () => {
    const onSave = jest.fn(async () => ({ showSuccessFeedback: true }));
    await act(async () => {
      useReminderUiStore.getState().openQuickAdd('18:00', { inputMode: 'voice' });
    });

    const view = await render(<ReminderInputSheet defaultTargetTime="18:00" onSave={onSave} />);
    await act(async () => {
      emit({ type: 'start' });
      emit({ type: 'result', transcript: '牛乳を買う', isFinal: true });
      emit({ type: 'end' });
    });

    await fireEvent.press(view.getByRole('button', { name: '追加' }));

    expect(onSave).toHaveBeenCalledWith('牛乳を買う', '2030-05-12');
    expect(Haptics.notificationAsync).toHaveBeenCalledTimes(1);
    expect(Haptics.notificationAsync).toHaveBeenCalledWith(
      Haptics.NotificationFeedbackType.Success,
    );
    expect(view.getByTestId('reminder-save-feedback-pill')).toBeOnTheScreen();
    expect(useReminderUiStore.getState().isQuickAddOpen).toBe(true);
  });

  it('shows the completion pill immediately without entrance animations when reduced motion is enabled', async () => {
    mockReducedMotion = true;
    const onSave = jest.fn(async () => ({ showSuccessFeedback: true }));
    await act(async () => {
      useReminderUiStore.getState().openQuickAdd('18:00');
    });

    const view = await render(<ReminderInputSheet defaultTargetTime="18:00" onSave={onSave} />);
    mockWithSpring.mockClear();
    mockWithTiming.mockClear();

    await fireEvent.changeText(view.getByPlaceholderText('例: 牛乳を買う'), '牛乳を買う');
    await fireEvent.press(view.getByRole('button', { name: '追加' }));

    expect(view.getByTestId('reminder-save-feedback-pill')).toBeOnTheScreen();
    expect(mockWithSpring).not.toHaveBeenCalled();
    expect(mockWithTiming).not.toHaveBeenCalled();
  });

  it('plays one success haptic and leaves the pill to Home when saving closes the sheet', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    const onSave = jest.fn(async () => {
      useReminderUiStore.getState().closeQuickAdd();
      return { showSuccessFeedback: true, closedQuickAdd: true } as const;
    });
    useReminderUiStore.getState().openQuickAdd('18:00');
    const view = await render(<ReminderInputSheet defaultTargetTime="18:00" onSave={onSave} />);

    await fireEvent.changeText(view.getByPlaceholderText('例: 牛乳を買う'), '牛乳を買う');
    await fireEvent.press(view.getByRole('button', { name: '追加' }));

    expect(useReminderUiStore.getState().isQuickAddOpen).toBe(false);
    expect(Haptics.notificationAsync).toHaveBeenCalledTimes(1);
    expect(Haptics.notificationAsync).toHaveBeenCalledWith(
      Haptics.NotificationFeedbackType.Success,
    );
    expect(announce).not.toHaveBeenCalled();
    expect(view.queryByTestId('reminder-save-feedback-pill')).toBeNull();
  });

  it('does not play success haptic or show the completion pill on validation failures, save errors, or notification warnings', async () => {
    const onSave = jest
      .fn()
      .mockRejectedValueOnce(new Error('save failed'))
      .mockResolvedValueOnce({ showSuccessFeedback: false });
    await act(async () => {
      useReminderUiStore.getState().openQuickAdd('18:00');
    });

    const view = await render(<ReminderInputSheet defaultTargetTime="18:00" onSave={onSave} />);

    // Empty title validation failure
    await fireEvent.press(view.getByRole('button', { name: '追加' }));
    expect(Haptics.notificationAsync).not.toHaveBeenCalled();
    expect(view.queryByTestId('reminder-save-feedback-pill')).toBeNull();

    // Save error
    await fireEvent.changeText(view.getByPlaceholderText('例: 牛乳を買う'), '牛乳を買う');
    await fireEvent.press(view.getByRole('button', { name: '追加' }));
    expect(Haptics.notificationAsync).not.toHaveBeenCalled();
    expect(view.queryByTestId('reminder-save-feedback-pill')).toBeNull();

    // Notification warning outcome
    await fireEvent.press(view.getByRole('button', { name: '追加' }));
    expect(Haptics.notificationAsync).not.toHaveBeenCalled();
    expect(view.queryByTestId('reminder-save-feedback-pill')).toBeNull();
  });
});
