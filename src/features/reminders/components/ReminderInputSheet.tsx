import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ComponentProps } from 'react';
import {
  AccessibilityInfo,
  Alert,
  AppState,
  Keyboard,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import type { DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { addDays, format, set, startOfDay } from 'date-fns';
import { BottomSheetBackdrop, BottomSheetModal, BottomSheetScrollView } from '@gorhom/bottom-sheet';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';

import { PrimaryButton } from '../../../shared/components/PrimaryButton';
import { TimePickerModal } from '../../../shared/components/TimePickerModal';
import { TimeSelector } from '../../../shared/components/TimeSelector';
import { DEFAULT_TIME_PRESETS, type TimePreset } from '../../../shared/utils/timePresets';
import { palette, type AppTheme } from '../../../constants/colors';
import {
  selectIsTimeValid,
  selectFormattedTime,
  useReminderUiStore,
} from '../stores/reminderUiStore';
import { REMINDER_TITLE_MAX_LENGTH } from '../schemas/reminderSchema';
import { formatReminderInputDate } from '../utils/reminderDateFormat';
import { getNextAvailableTimeForToday } from '../utils/reminderTimePresets';
import { DateChips } from './DateChips';
import { ReminderAllDaySlider } from './ReminderAllDaySlider';
import { ReminderQuickAddButton } from './ReminderQuickAddButton';
import { ReminderSaveFeedbackPill } from './ReminderSaveFeedbackPill';
import {
  ImeSafeReminderTitleInput,
  type ImeSafeReminderTitleInputHandle,
} from './ImeSafeReminderTitleInput';
import {
  REMINDER_SAVE_FEEDBACK_PILL_DURATION_MS,
  triggerReminderSaveSuccessHaptic,
  type ReminderSaveOutcome,
} from '../utils/reminderSaveFeedback';
import { useAppServices } from '../../../bootstrap/appServicesContext';
import { parseVoiceReminder } from '../domain/voiceReminderParser';
import { getVoiceReminderSchedulePatch } from '../presentation/voiceReminderSchedule';

type VoiceInputStatus = 'idle' | 'starting' | 'listening' | 'stopping';

export type ReminderInputSheetProps = {
  defaultTargetTime?: string;
  defaultDateOffset?: 0 | 1 | 2;
  allDayNotifyTime?: string;
  presets?: TimePreset[];
  isSaving?: boolean;
  theme?: AppTheme;
  onSave?: (
    title: string,
    targetDate?: string,
  ) => Promise<ReminderSaveOutcome> | Promise<void> | ReminderSaveOutcome | void;
};

const QUICK_ADD_BOTTOM_CLEARANCE = 24;
// Android Moonshine runs one final offline inference after recording stops. Keep the sheet in
// the "文字にしています…" state long enough for that inference to return; iOS keeps its
// existing shorter escape hatch.
const VOICE_STOP_FALLBACK_MS = Platform.OS === 'android' ? 20_000 : 5_000;
const VOICE_METER_SPRING = {
  damping: 22,
  stiffness: 260,
  mass: 0.8,
  overshootClamping: true,
} as const;
const datePickerDisplay = Platform.select({
  ios: 'spinner',
  android: 'default',
  default: 'default',
} as const);

function buildTargetDateTime(targetDate: Date, time: string) {
  const [hoursText, minutesText] = time.split(':');

  return set(targetDate, {
    hours: Number(hoursText),
    minutes: Number(minutesText),
    seconds: 0,
    milliseconds: 0,
  });
}

function normalizeVoiceText(value: string) {
  return value.replace(/\s+/g, ' ').trim();
}

function joinVoiceText(...values: string[]) {
  return values.map(normalizeVoiceText).filter(Boolean).join(' ');
}

function voiceErrorMessage(error: string) {
  if (error === 'no-speech' || error === 'speech-timeout') {
    return '音声を聞き取れませんでした。もう一度お試しください。';
  }
  if (error === 'interrupted') return '通話やアラームにより音声入力が中断されました。';
  if (error === 'not-allowed') return 'マイクの使用が許可されていません。';
  if (error === 'model-unavailable') {
    return '音声モデルを読み込めません。アプリを再起動するか、手入力を利用してください。';
  }
  return '音声入力を完了できませんでした。手入力をお試しください。';
}

export function ReminderInputSheet({
  defaultTargetTime = '08:00',
  defaultDateOffset = 0,
  allDayNotifyTime = '09:00',
  presets = DEFAULT_TIME_PRESETS,
  isSaving = false,
  theme = 'lavender',
  onSave,
}: ReminderInputSheetProps) {
  const voiceInput = useAppServices().voiceInput;
  const analytics = useAppServices().analytics;
  const safeAreaInsets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const sheetRef = useRef<BottomSheetModal>(null);
  const titleInputRef = useRef<ImeSafeReminderTitleInputHandle>(null);
  const draftTitleRef = useRef('');
  const isPresentedRef = useRef(false);
  const isClosingRef = useRef(false);
  const isSaveRequestedRef = useRef(false);
  const pendingVoiceStartAfterEndEditingRef = useRef(false);
  const titleFocusRequestIdRef = useRef(0);
  const pendingTitleFocusRequestIdRef = useRef<number | null>(null);
  const handledVoiceInputRequestIdRef = useRef(0);
  const handledVoiceInputStopRequestIdRef = useRef(0);
  const voiceOperationIdRef = useRef(0);
  const voiceStatusRef = useRef<VoiceInputStatus>('idle');
  const voiceBaselineTitleRef = useRef('');
  const voiceCommittedTranscriptRef = useRef('');
  const voiceReceivedTextRef = useRef(false);
  const voiceVisibleTranscriptRef = useRef('');
  const explicitVoiceAbortRef = useRef(false);
  const voiceStopFallbackRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saveFeedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const beginVoiceInputRef = useRef<() => void>(() => {});
  const stopVoiceInputRef = useRef<() => void>(() => {});
  const isOpenRef = useRef(false);
  const [isDatePickerOpen, setIsDatePickerOpen] = useState(false);
  const [isTimePickerOpen, setIsTimePickerOpen] = useState(false);
  const [titleNotice, setTitleNotice] = useState<string | null>(null);
  const [saveFeedback, setSaveFeedback] = useState({ visible: false, key: 0 });
  const [voiceStatus, setVoiceStatus] = useState<VoiceInputStatus>('idle');
  const [voiceVolume, setVoiceVolume] = useState(0);
  const [reduceMotionEnabled, setReduceMotionEnabled] = useState(false);
  const [dismissalVersion, setDismissalVersion] = useState(0);
  const voiceMeterScale = useSharedValue(1);
  const voiceMeterAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: voiceMeterScale.value }],
  }));
  const sheetTopInset = safeAreaInsets.top + 8;
  const quickAddMaxDynamicContentSize = useMemo(
    () =>
      Math.max(
        1,
        windowHeight - sheetTopInset - safeAreaInsets.bottom - QUICK_ADD_BOTTOM_CLEARANCE,
      ),
    [safeAreaInsets.bottom, sheetTopInset, windowHeight],
  );
  const quickAddContentBottomPadding = useMemo(
    () => 18 + safeAreaInsets.bottom,
    [safeAreaInsets.bottom],
  );
  const [referenceDate, setReferenceDate] = useState(() => startOfDay(new Date()));
  const refreshReferenceDate = useCallback(() => {
    const nextReferenceDate = startOfDay(new Date());
    setReferenceDate((prev) =>
      prev.getTime() === nextReferenceDate.getTime() ? prev : nextReferenceDate,
    );
    return nextReferenceDate;
  }, []);
  const minCustomDate = referenceDate;

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextAppState) => {
      if (nextAppState === 'active') {
        refreshReferenceDate();
      }
    });

    return () => {
      subscription.remove();
    };
  }, [refreshReferenceDate]);

  const isOpen = useReminderUiStore((state) => state.isQuickAddOpen);
  const shouldFocusTitleOnOpen = useReminderUiStore((state) => state.shouldFocusTitleOnOpen);
  const quickAddInputMode = useReminderUiStore((state) => state.quickAddInputMode);
  const voiceInputRequestId = useReminderUiStore((state) => state.voiceInputRequestId);
  const voiceInputStopRequestId = useReminderUiStore((state) => state.voiceInputStopRequestId);
  const dateOffset = useReminderUiStore((state) => state.dateOffset);
  const datePreset = useReminderUiStore((state) => state.datePreset);
  const customTargetDate = useReminderUiStore((state) => state.customTargetDate);
  const allDay = useReminderUiStore((state) => state.allDay);
  const time = useReminderUiStore(selectFormattedTime);
  const timeTouched = useReminderUiStore((state) => state.timeTouched);
  const isTimeValid = useReminderUiStore(selectIsTimeValid);
  const closeQuickAdd = useReminderUiStore((state) => state.closeQuickAdd);
  const completeVoiceInput = useReminderUiStore((state) => state.completeVoiceInput);
  const setQuickAddPickerOpen = useReminderUiStore((state) => state.setQuickAddPickerOpen);
  const setTitle = useReminderUiStore((state) => state.setTitle);
  const resetTitle = useReminderUiStore((state) => state.resetTitle);
  const setDateOffset = useReminderUiStore((state) => state.setDateOffset);
  const setPresetTargetDate = useReminderUiStore((state) => state.setPresetTargetDate);
  const setCustomTargetDate = useReminderUiStore((state) => state.setCustomTargetDate);
  const setTargetTime = useReminderUiStore((state) => state.setTargetTime);
  const setAutomaticTargetTime = useReminderUiStore((state) => state.setAutomaticTargetTime);
  const setAllDay = useReminderUiStore((state) => state.setAllDay);
  const resetInput = useReminderUiStore((state) => state.resetInput);
  isOpenRef.current = isOpen;

  useEffect(() => {
    if (isOpen) {
      refreshReferenceDate();
    }
  }, [customTargetDate, dateOffset, isOpen, refreshReferenceDate]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    const now = new Date();
    const nextMidnight = addDays(startOfDay(now), 1);
    const msUntilMidnight = Math.max(1, nextMidnight.getTime() - now.getTime());
    const timerId = setTimeout(() => {
      refreshReferenceDate();
    }, msUntilMidnight);

    return () => {
      clearTimeout(timerId);
    };
  }, [isOpen, referenceDate, refreshReferenceDate]);

  const selectedTargetDate = useMemo(() => {
    if (customTargetDate) {
      return new Date(`${customTargetDate}T00:00:00`);
    }

    return addDays(referenceDate, dateOffset);
  }, [customTargetDate, dateOffset, referenceDate]);

  const datePickerInitialValue = useMemo(() => {
    const candidate = new Date(`${format(selectedTargetDate, 'yyyy-MM-dd')}T12:00:00`);
    return candidate < minCustomDate ? minCustomDate : candidate;
  }, [minCustomDate, selectedTargetDate]);

  const [draftDate, setDraftDate] = useState<Date | null>(null);
  const wasDatePickerOpenRef = useRef(false);

  useEffect(() => {
    if (isDatePickerOpen && !wasDatePickerOpenRef.current) {
      setDraftDate(datePickerInitialValue);
    } else if (!isDatePickerOpen && wasDatePickerOpenRef.current) {
      setDraftDate(null);
    }
    wasDatePickerOpenRef.current = isDatePickerOpen;
  }, [datePickerInitialValue, isDatePickerOpen]);

  useEffect(() => {
    if (!isDatePickerOpen) {
      return;
    }

    setDraftDate((current) => (current && current < minCustomDate ? minCustomDate : current));
  }, [isDatePickerOpen, minCustomDate]);

  const datePickerValue =
    Platform.OS === 'ios' ? (draftDate ?? datePickerInitialValue) : datePickerInitialValue;

  const currentUiDateRef = useRef('');
  const currentUiTimeRef = useRef(time);
  currentUiDateRef.current = format(selectedTargetDate, 'yyyy-MM-dd');
  currentUiTimeRef.current = time;

  const selectedDateLabel = useMemo(
    () => formatReminderInputDate(selectedTargetDate),
    [selectedTargetDate],
  );

  const targetAt = useMemo(() => {
    return buildTargetDateTime(selectedTargetDate, time);
  }, [selectedTargetDate, time]);

  const endOfTargetDay = set(targetAt, {
    hours: 23,
    minutes: 59,
    seconds: 59,
    milliseconds: 999,
  });
  const isTargetFuture = allDay
    ? endOfTargetDay.getTime() > Date.now()
    : targetAt.getTime() > Date.now();
  const disabledPresetTimes = presets
    .filter(
      (preset) => buildTargetDateTime(selectedTargetDate, preset.time).getTime() <= Date.now(),
    )
    .map((preset) => preset.time);

  const handleDraftTitleChange = useCallback((text: string) => {
    draftTitleRef.current = text;
  }, []);

  const resetDraftTitle = useCallback((focusAfterReset = false) => {
    draftTitleRef.current = '';
    pendingVoiceStartAfterEndEditingRef.current = false;
    if (focusAfterReset) {
      titleInputRef.current?.clearAndFocus();
    } else {
      titleInputRef.current?.clear();
    }
  }, []);

  const replaceDraftTitle = useCallback((text: string) => {
    draftTitleRef.current = text;
    titleInputRef.current?.replaceText(text);
  }, []);

  const invalidateTitleFocusRequest = useCallback(() => {
    titleFocusRequestIdRef.current += 1;
    pendingTitleFocusRequestIdRef.current = null;
  }, []);

  const renderBackdrop = useCallback(
    (props: ComponentProps<typeof BottomSheetBackdrop>) => (
      <BottomSheetBackdrop {...props} appearsOnIndex={0} disappearsOnIndex={-1} opacity={0.18} />
    ),
    [],
  );

  const setVoiceStatusValue = useCallback((status: VoiceInputStatus) => {
    voiceStatusRef.current = status;
    setVoiceStatus(status);
  }, []);

  const clearVoiceStopFallback = useCallback(() => {
    if (voiceStopFallbackRef.current === null) return;
    clearTimeout(voiceStopFallbackRef.current);
    voiceStopFallbackRef.current = null;
  }, []);

  const clearSaveFeedback = useCallback(() => {
    if (saveFeedbackTimerRef.current !== null) {
      clearTimeout(saveFeedbackTimerRef.current);
      saveFeedbackTimerRef.current = null;
    }
    setSaveFeedback((current) => (current.visible ? { ...current, visible: false } : current));
  }, []);

  const showSaveFeedback = useCallback(() => {
    if (saveFeedbackTimerRef.current !== null) {
      clearTimeout(saveFeedbackTimerRef.current);
      saveFeedbackTimerRef.current = null;
    }
    setSaveFeedback((current) => ({ visible: true, key: current.key + 1 }));
    AccessibilityInfo.announceForAccessibility('追加しました');
    saveFeedbackTimerRef.current = setTimeout(() => {
      saveFeedbackTimerRef.current = null;
      setSaveFeedback((current) => (current.visible ? { ...current, visible: false } : current));
    }, REMINDER_SAVE_FEEDBACK_PILL_DURATION_MS);
  }, []);

  const cancelVoiceInput = useCallback(
    (restoreBaseline: boolean) => {
      clearVoiceStopFallback();
      pendingVoiceStartAfterEndEditingRef.current = false;
      voiceOperationIdRef.current += 1;
      explicitVoiceAbortRef.current = true;
      if (voiceStatusRef.current !== 'idle') {
        analytics.captureVoiceInputResult({ outcome: 'cancelled' });
        voiceInput.abort();
      }
      if (restoreBaseline) replaceDraftTitle(voiceBaselineTitleRef.current);
      voiceCommittedTranscriptRef.current = '';
      voiceReceivedTextRef.current = false;
      voiceVisibleTranscriptRef.current = '';
      setVoiceVolume(0);
      setVoiceStatusValue('idle');
      completeVoiceInput();
    },
    [
      analytics,
      clearVoiceStopFallback,
      completeVoiceInput,
      replaceDraftTitle,
      setVoiceStatusValue,
      voiceInput,
    ],
  );

  const stopVoiceInput = useCallback(() => {
    if (voiceStatusRef.current === 'idle' || voiceStatusRef.current === 'stopping') return;

    clearVoiceStopFallback();
    if (voiceStatusRef.current === 'starting') {
      analytics.captureVoiceInputResult({ outcome: 'cancelled' });
      voiceOperationIdRef.current += 1;
      explicitVoiceAbortRef.current = true;
      voiceInput.abort();
      setVoiceStatusValue('idle');
      completeVoiceInput();
      return;
    }

    setVoiceStatusValue('stopping');
    setVoiceVolume(0);
    voiceInput.stop();
    voiceStopFallbackRef.current = setTimeout(() => {
      voiceStopFallbackRef.current = null;
      if (voiceStatusRef.current !== 'stopping') return;

      analytics.captureVoiceInputResult({ outcome: 'timeout' });
      explicitVoiceAbortRef.current = true;
      voiceInput.abort();
      setVoiceVolume(0);
      setVoiceStatusValue('idle');
      completeVoiceInput();
      void Haptics.selectionAsync().catch(() => {});
      AccessibilityInfo.announceForAccessibility('音声入力を終了しました。内容を確認してください');
    }, VOICE_STOP_FALLBACK_MS);
  }, [analytics, clearVoiceStopFallback, completeVoiceInput, setVoiceStatusValue, voiceInput]);

  const beginVoiceInput = useCallback(async () => {
    if (voiceStatusRef.current !== 'idle') return;

    if (titleInputRef.current?.isFocused()) {
      pendingVoiceStartAfterEndEditingRef.current = true;
      titleInputRef.current.blur();
      return;
    }

    pendingVoiceStartAfterEndEditingRef.current = false;
    clearVoiceStopFallback();
    const operationId = voiceOperationIdRef.current + 1;
    voiceOperationIdRef.current = operationId;
    voiceBaselineTitleRef.current = draftTitleRef.current;
    voiceCommittedTranscriptRef.current = '';
    voiceReceivedTextRef.current = false;
    voiceVisibleTranscriptRef.current = '';
    explicitVoiceAbortRef.current = false;
    clearSaveFeedback();
    setTitleNotice(null);
    invalidateTitleFocusRequest();
    Keyboard.dismiss();
    setVoiceStatusValue('starting');
    analytics.captureVoiceInputStarted();

    try {
      let availability = await voiceInput.getAvailability();
      if (availability.status === 'permission-required') {
        const permission = await voiceInput.requestMicrophonePermission();
        if (!permission.granted) {
          availability = {
            status: 'permission-denied',
            canAskAgain: permission.canAskAgain,
          };
        } else {
          availability = await voiceInput.getAvailability();
        }
      }

      if (voiceOperationIdRef.current !== operationId) return;
      if (!isOpenRef.current || isClosingRef.current) {
        cancelVoiceInput(false);
        return;
      }

      if (availability.status === 'model-unavailable') {
        analytics.captureVoiceInputResult({ outcome: 'unavailable' });
        setTitleNotice(
          '音声モデルを読み込めません。アプリを再起動するか、手入力を利用してください。',
        );
        setVoiceStatusValue('idle');
        completeVoiceInput();
        return;
      }

      if (availability.status === 'permission-denied') {
        analytics.captureVoiceInputResult({ outcome: 'permission-denied' });
        setVoiceStatusValue('idle');
        completeVoiceInput();
        Alert.alert('マイクを利用できません', '端末の設定でマイクを許可してください。', [
          { text: 'あとで', style: 'cancel' },
          ...(availability.canAskAgain
            ? []
            : [{ text: '設定を開く', onPress: () => void Linking.openSettings() }]),
        ]);
        return;
      }

      if (availability.status !== 'ready') {
        analytics.captureVoiceInputResult({ outcome: 'unavailable' });
        setTitleNotice('この端末では日本語の音声認識を利用できません。');
        setVoiceStatusValue('idle');
        completeVoiceInput();
        return;
      }

      await voiceInput.start();
      if (voiceOperationIdRef.current !== operationId && voiceStatusRef.current === 'idle') {
        voiceInput.abort();
      }
    } catch {
      if (voiceOperationIdRef.current !== operationId) return;
      analytics.captureVoiceInputResult({ outcome: 'error' });
      setTitleNotice('音声入力を開始できませんでした。手入力をお試しください。');
      setVoiceStatusValue('idle');
      completeVoiceInput();
    }
  }, [
    analytics,
    cancelVoiceInput,
    clearSaveFeedback,
    clearVoiceStopFallback,
    completeVoiceInput,
    invalidateTitleFocusRequest,
    setVoiceStatusValue,
    voiceInput,
  ]);

  beginVoiceInputRef.current = () => void beginVoiceInput();
  stopVoiceInputRef.current = stopVoiceInput;

  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotionEnabled);
    const subscription = AccessibilityInfo.addEventListener(
      'reduceMotionChanged',
      setReduceMotionEnabled,
    );
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    const targetScale = voiceStatus === 'listening' ? 1 + Math.max(0.04, voiceVolume * 0.2) : 1;
    voiceMeterScale.value = reduceMotionEnabled ? 1 : withSpring(targetScale, VOICE_METER_SPRING);
  }, [reduceMotionEnabled, voiceMeterScale, voiceStatus, voiceVolume]);

  useEffect(() => {
    const subscription = voiceInput.subscribe((event) => {
      if (event.type === 'start') {
        if (voiceStatusRef.current === 'idle') {
          voiceInput.abort();
          return;
        }
        if (voiceStatusRef.current !== 'starting' || explicitVoiceAbortRef.current) return;
        if (!isOpenRef.current || isClosingRef.current) {
          cancelVoiceInput(false);
          return;
        }
        setVoiceStatusValue('listening');
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {});
        AccessibilityInfo.announceForAccessibility('音声入力を開始しました');
        return;
      }

      if (event.type === 'result') {
        const transcript = normalizeVoiceText(event.transcript);
        if (!transcript) return;
        voiceReceivedTextRef.current = true;
        if (event.isFinal) {
          voiceCommittedTranscriptRef.current = joinVoiceText(
            voiceCommittedTranscriptRef.current,
            transcript,
          );
        }
        const currentTranscript = event.isFinal
          ? voiceCommittedTranscriptRef.current
          : joinVoiceText(voiceCommittedTranscriptRef.current, transcript);
        voiceVisibleTranscriptRef.current = currentTranscript;
        replaceDraftTitle(
          Platform.OS === 'android'
            ? currentTranscript
            : joinVoiceText(voiceBaselineTitleRef.current, currentTranscript),
        );
        return;
      }

      if (event.type === 'volume') {
        if (voiceStatusRef.current === 'listening') {
          setVoiceVolume(Math.max(0, Math.min(1, (event.value + 2) / 12)));
        }
        return;
      }

      if (event.type === 'nomatch') {
        setTitleNotice('音声を聞き取れませんでした。もう一度お試しください。');
        return;
      }

      if (event.type === 'error') {
        clearVoiceStopFallback();
        const wasExplicitAbort = explicitVoiceAbortRef.current && event.error === 'aborted';
        analytics.captureVoiceInputResult({ outcome: wasExplicitAbort ? 'cancelled' : 'error' });
        explicitVoiceAbortRef.current = false;
        setVoiceVolume(0);
        setVoiceStatusValue('idle');
        completeVoiceInput();
        if (!wasExplicitAbort) {
          setTitleNotice(voiceErrorMessage(event.error));
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
        }
        return;
      }

      if (event.type === 'end') {
        clearVoiceStopFallback();
        const shouldConfirmEnd = voiceStatusRef.current !== 'idle';
        const completedTranscript = voiceVisibleTranscriptRef.current;
        if (shouldConfirmEnd && completedTranscript) {
          try {
            const parseNow = new Date();
            const parsed = parseVoiceReminder({
              text: completedTranscript,
              currentDateTime: parseNow,
              currentUiDate: currentUiDateRef.current,
              currentUiTime: currentUiTimeRef.current,
            });
            replaceDraftTitle(
              Platform.OS === 'android'
                ? parsed.title.value
                : joinVoiceText(voiceBaselineTitleRef.current, parsed.title.value),
            );
            const schedulePatch = getVoiceReminderSchedulePatch(parsed, parseNow);
            if (schedulePatch.dateOffset !== null) setDateOffset(schedulePatch.dateOffset);
            if (schedulePatch.customTargetDate !== null) {
              setCustomTargetDate(schedulePatch.customTargetDate);
            }
            if (schedulePatch.allDay !== null) setAllDay(schedulePatch.allDay);
            if (schedulePatch.targetTime !== null) setTargetTime(schedulePatch.targetTime);
          } catch {
            // Keep the raw transcript and existing schedule if parsing unexpectedly fails.
          }
        }
        explicitVoiceAbortRef.current = false;
        setVoiceVolume(0);
        setVoiceStatusValue('idle');
        completeVoiceInput();
        if (shouldConfirmEnd) {
          analytics.captureVoiceInputResult({
            outcome: voiceReceivedTextRef.current ? 'success' : 'empty',
          });
          void Haptics.selectionAsync().catch(() => {});
          AccessibilityInfo.announceForAccessibility(
            voiceReceivedTextRef.current
              ? '音声入力を終了しました。内容を確認してください'
              : '音声入力を終了しました',
          );
        }
      }
    });

    return () => {
      pendingVoiceStartAfterEndEditingRef.current = false;
      clearVoiceStopFallback();
      subscription.remove();
      if (voiceStatusRef.current !== 'idle') {
        analytics.captureVoiceInputResult({ outcome: 'cancelled' });
        voiceInput.abort();
      }
    };
  }, [
    analytics,
    cancelVoiceInput,
    clearVoiceStopFallback,
    completeVoiceInput,
    setVoiceStatusValue,
    replaceDraftTitle,
    setCustomTargetDate,
    setDateOffset,
    setAllDay,
    setTargetTime,
    voiceInput,
  ]);

  const handleSheetChange = useCallback(
    (index: number) => {
      if (index < 0) {
        invalidateTitleFocusRequest();
        Keyboard.dismiss();
        return;
      }

      if (
        quickAddInputMode === 'voice' &&
        handledVoiceInputRequestIdRef.current !== voiceInputRequestId
      ) {
        handledVoiceInputRequestIdRef.current = voiceInputRequestId;
        beginVoiceInputRef.current();
        return;
      }

      const pendingRequestId = pendingTitleFocusRequestIdRef.current;
      if (
        pendingRequestId === null ||
        pendingRequestId !== titleFocusRequestIdRef.current ||
        isClosingRef.current ||
        !isOpenRef.current
      ) {
        return;
      }

      pendingTitleFocusRequestIdRef.current = null;
      titleInputRef.current?.focus();
    },
    [invalidateTitleFocusRequest, quickAddInputMode, voiceInputRequestId],
  );

  useEffect(() => {
    if (
      !isOpen ||
      !isPresentedRef.current ||
      isClosingRef.current ||
      quickAddInputMode !== 'voice' ||
      handledVoiceInputRequestIdRef.current === voiceInputRequestId
    ) {
      return;
    }

    handledVoiceInputRequestIdRef.current = voiceInputRequestId;
    beginVoiceInputRef.current();
  }, [isOpen, quickAddInputMode, voiceInputRequestId]);

  useEffect(() => {
    if (handledVoiceInputStopRequestIdRef.current === voiceInputStopRequestId) return;
    handledVoiceInputStopRequestIdRef.current = voiceInputStopRequestId;
    stopVoiceInputRef.current();
  }, [voiceInputStopRequestId]);

  useEffect(() => {
    if (!isOpen) {
      clearSaveFeedback();
      if (
        isPresentedRef.current ||
        isClosingRef.current ||
        pendingTitleFocusRequestIdRef.current !== null
      ) {
        invalidateTitleFocusRequest();
      }
      if (isPresentedRef.current) {
        isClosingRef.current = true;
        Keyboard.dismiss();
        sheetRef.current?.dismiss();
        return;
      }

      isClosingRef.current = false;
      return;
    }

    refreshReferenceDate();

    if (!isPresentedRef.current && !isClosingRef.current) {
      isPresentedRef.current = true;
      isClosingRef.current = false;
      isSaveRequestedRef.current = false;
      resetDraftTitle();
      setTitleNotice(null);
      resetInput(defaultTargetTime, defaultDateOffset);
      const focusRequestId = titleFocusRequestIdRef.current + 1;
      titleFocusRequestIdRef.current = focusRequestId;
      pendingTitleFocusRequestIdRef.current = shouldFocusTitleOnOpen ? focusRequestId : null;
      sheetRef.current?.present();
      if (
        quickAddInputMode === 'voice' &&
        handledVoiceInputRequestIdRef.current !== voiceInputRequestId
      ) {
        handledVoiceInputRequestIdRef.current = voiceInputRequestId;
        beginVoiceInputRef.current();
      }
    }
  }, [
    clearSaveFeedback,
    defaultDateOffset,
    defaultTargetTime,
    dismissalVersion,
    invalidateTitleFocusRequest,
    isOpen,
    quickAddInputMode,
    refreshReferenceDate,
    resetDraftTitle,
    resetInput,
    shouldFocusTitleOnOpen,
    voiceInputRequestId,
  ]);

  useEffect(() => {
    return () => {
      clearSaveFeedback();
      pendingVoiceStartAfterEndEditingRef.current = false;
      invalidateTitleFocusRequest();
      Keyboard.dismiss();
    };
  }, [clearSaveFeedback, invalidateTitleFocusRequest]);

  const closeDatePicker = useCallback(() => {
    setIsDatePickerOpen(false);
    setQuickAddPickerOpen(false);
  }, [setQuickAddPickerOpen]);

  const closeTimePicker = useCallback(() => {
    setIsTimePickerOpen(false);
    setQuickAddPickerOpen(false);
  }, [setQuickAddPickerOpen]);

  const requestClose = useCallback(() => {
    isClosingRef.current = true;
    clearSaveFeedback();
    pendingVoiceStartAfterEndEditingRef.current = false;
    cancelVoiceInput(false);
    invalidateTitleFocusRequest();
    Keyboard.dismiss();
    closeQuickAdd();
    closeDatePicker();
    closeTimePicker();
    sheetRef.current?.dismiss();
  }, [
    cancelVoiceInput,
    clearSaveFeedback,
    closeDatePicker,
    closeQuickAdd,
    closeTimePicker,
    invalidateTitleFocusRequest,
  ]);

  const handleClosePress = useCallback(() => {
    requestClose();
  }, [requestClose]);

  const handleDismiss = useCallback(() => {
    const shouldReopen = isClosingRef.current && isOpenRef.current;

    isClosingRef.current = false;
    clearSaveFeedback();
    invalidateTitleFocusRequest();
    Keyboard.dismiss();
    isPresentedRef.current = false;
    isSaveRequestedRef.current = false;
    pendingVoiceStartAfterEndEditingRef.current = false;
    cancelVoiceInput(false);
    closeDatePicker();
    closeTimePicker();
    resetDraftTitle();
    setTitleNotice(null);

    if (shouldReopen) {
      setDismissalVersion((version) => version + 1);
    } else {
      closeQuickAdd();
    }
  }, [
    cancelVoiceInput,
    clearSaveFeedback,
    closeDatePicker,
    closeQuickAdd,
    closeTimePicker,
    invalidateTitleFocusRequest,
    resetDraftTitle,
  ]);

  const openDatePicker = useCallback(() => {
    pendingVoiceStartAfterEndEditingRef.current = false;
    stopVoiceInput();
    invalidateTitleFocusRequest();
    Keyboard.dismiss();
    setQuickAddPickerOpen(true);
    setIsDatePickerOpen(true);
  }, [invalidateTitleFocusRequest, setQuickAddPickerOpen, stopVoiceInput]);

  const openTimePicker = useCallback(() => {
    pendingVoiceStartAfterEndEditingRef.current = false;
    stopVoiceInput();
    invalidateTitleFocusRequest();
    Keyboard.dismiss();
    setQuickAddPickerOpen(true);
    setIsTimePickerOpen(true);
  }, [invalidateTitleFocusRequest, setQuickAddPickerOpen, stopVoiceInput]);

  const commitSave = useCallback(
    async (text: string) => {
      if (isSaving || isSaveRequestedRef.current || isClosingRef.current || !isOpenRef.current) {
        return;
      }

      const normalizedTitle = text.replace(/\n/g, ' ').trim();

      if (normalizedTitle.length === 0) {
        clearSaveFeedback();
        setTitleNotice('タイトルを入力してください');
        titleInputRef.current?.focus();
        return;
      }

      if (normalizedTitle.length > REMINDER_TITLE_MAX_LENGTH) {
        clearSaveFeedback();
        setTitleNotice('タイトルは40文字以内で保存できます');
        titleInputRef.current?.focus();
        return;
      }

      const now = new Date();
      const currentTargetAt = buildTargetDateTime(selectedTargetDate, time);
      const currentEndOfTargetDay = set(currentTargetAt, {
        hours: 23,
        minutes: 59,
        seconds: 59,
        milliseconds: 999,
      });
      const isCurrentTargetFuture = allDay
        ? currentEndOfTargetDay.getTime() > now.getTime()
        : currentTargetAt.getTime() > now.getTime();
      if (!isCurrentTargetFuture) {
        clearSaveFeedback();
        refreshReferenceDate();
        setTitleNotice('過去の日時は選べません。お知らせを受け取る未来の日時を選んでください。');
        return;
      }

      const resolvedTargetDate = format(selectedTargetDate, 'yyyy-MM-dd');
      setTitleNotice(null);
      setTitle(normalizedTitle);
      isSaveRequestedRef.current = true;
      try {
        const saveResult = await onSave?.(normalizedTitle, resolvedTargetDate);
        const shouldShowSuccessFeedback = saveResult?.showSuccessFeedback ?? true;
        resetTitle();
        if (isOpenRef.current && !isClosingRef.current) {
          resetDraftTitle(true);
        } else {
          resetDraftTitle();
        }
        if (shouldShowSuccessFeedback) {
          void triggerReminderSaveSuccessHaptic();
          if (!saveResult?.closedQuickAdd && isOpenRef.current && !isClosingRef.current) {
            showSaveFeedback();
          }
        } else {
          clearSaveFeedback();
        }
        isSaveRequestedRef.current = false;
      } catch {
        // HomeScreen shows the user-facing error. Keep the sheet open so the title is not lost.
        clearSaveFeedback();
        isSaveRequestedRef.current = false;
        if (isOpenRef.current && !isClosingRef.current) {
          titleInputRef.current?.focus();
        }
      }
    },
    [
      allDay,
      clearSaveFeedback,
      isSaving,
      onSave,
      refreshReferenceDate,
      resetDraftTitle,
      resetTitle,
      selectedTargetDate,
      setTitle,
      showSaveFeedback,
      time,
    ],
  );

  const handleTitleEndEditing = useCallback((text: string) => {
    draftTitleRef.current = text;

    if (pendingVoiceStartAfterEndEditingRef.current) {
      pendingVoiceStartAfterEndEditingRef.current = false;
      beginVoiceInputRef.current();
      return;
    }
  }, []);

  const handleSave = useCallback(() => {
    if (isSaving || isSaveRequestedRef.current) {
      return;
    }

    if (titleInputRef.current?.isFocused()) {
      void commitSave(draftTitleRef.current);
      return;
    }

    void commitSave(draftTitleRef.current);
  }, [commitSave, isSaving]);

  const applySelectedDate = useCallback(
    (selectedDate: Date) => {
      const nextDate = selectedDate < minCustomDate ? minCustomDate : selectedDate;
      const nextTime = getNextAvailableTimeForToday(nextDate, presets);

      if (!timeTouched && nextTime && buildTargetDateTime(nextDate, time).getTime() <= Date.now()) {
        setAutomaticTargetTime(nextTime);
      }

      setCustomTargetDate(format(nextDate, 'yyyy-MM-dd'));
    },
    [minCustomDate, presets, setAutomaticTargetTime, setCustomTargetDate, time, timeTouched],
  );

  const handleDatePickerChange = useCallback(
    (event: DateTimePickerEvent, selectedDate?: Date) => {
      if (event.type === 'dismissed') {
        closeDatePicker();
        return;
      }

      if (!selectedDate) {
        return;
      }

      const nextDate = selectedDate < minCustomDate ? minCustomDate : selectedDate;

      if (Platform.OS === 'android') {
        applySelectedDate(nextDate);
        closeDatePicker();
        return;
      }

      setDraftDate(nextDate);
    },
    [applySelectedDate, closeDatePicker, minCustomDate],
  );

  const handleConfirmDatePicker = useCallback(() => {
    applySelectedDate(draftDate ?? datePickerInitialValue);
    closeDatePicker();
  }, [applySelectedDate, closeDatePicker, datePickerInitialValue, draftDate]);

  const handleDateOffsetChange = useCallback(
    (nextDateOffset: typeof dateOffset) => {
      const nextDate = addDays(new Date(), nextDateOffset);
      const nextTime = getNextAvailableTimeForToday(nextDate, presets);

      if (!timeTouched && nextTime && buildTargetDateTime(nextDate, time).getTime() <= Date.now()) {
        setAutomaticTargetTime(nextTime);
      }

      setDateOffset(nextDateOffset);
    },
    [presets, setDateOffset, setAutomaticTargetTime, time, timeTouched],
  );

  const handlePresetDateChange = useCallback(
    (nextPreset: Parameters<typeof setPresetTargetDate>[0], nextDateText: string) => {
      const nextDate = new Date(`${nextDateText}T00:00:00`);
      const nextTime = getNextAvailableTimeForToday(nextDate, presets);

      if (!timeTouched && nextTime && buildTargetDateTime(nextDate, time).getTime() <= Date.now()) {
        setAutomaticTargetTime(nextTime);
      }

      setPresetTargetDate(nextPreset, nextDateText);
    },
    [presets, setPresetTargetDate, setAutomaticTargetTime, time, timeTouched],
  );

  const handleTargetTimeChange = useCallback(
    (nextTime: string) => {
      setTargetTime(nextTime);
    },
    [setTargetTime],
  );

  return (
    <>
      <BottomSheetModal
        name="quick-reminder-input"
        ref={sheetRef}
        stackBehavior="replace"
        enableDismissOnClose
        enableDynamicSizing
        enablePanDownToClose
        maxDynamicContentSize={quickAddMaxDynamicContentSize}
        onChange={handleSheetChange}
        onDismiss={handleDismiss}
        keyboardBehavior="interactive"
        keyboardBlurBehavior="restore"
        android_keyboardInputMode="adjustPan"
        topInset={sheetTopInset}
        bottomInset={safeAreaInsets.bottom}
        backdropComponent={renderBackdrop}
        handleIndicatorStyle={styles.handle}
        backgroundStyle={styles.sheetBackground}
      >
        <BottomSheetScrollView
          contentContainerStyle={[styles.content, { paddingBottom: quickAddContentBottomPadding }]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <ReminderSaveFeedbackPill
            visible={saveFeedback.visible}
            feedbackKey={saveFeedback.key}
            placement="inline"
          />
          <View style={styles.inputHeader}>
            <ImeSafeReminderTitleInput
              ref={titleInputRef}
              accessibilityLabel="リマインダーのタイトル"
              label="タイトル"
              initialValue=""
              placeholder="例: 牛乳を買う"
              editable={voiceStatus === 'idle'}
              containerStyle={styles.inputField}
              onTextChange={handleDraftTitleChange}
              onEndEditing={handleTitleEndEditing}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="入力を閉じる"
              hitSlop={6}
              onPress={handleClosePress}
              style={styles.closeButton}
            >
              <Ionicons name="close" size={20} color={palette.ink} />
            </Pressable>
          </View>

          {voiceStatus !== 'idle' ? (
            <View style={styles.voiceStatusPanel}>
              <Animated.View style={[styles.voiceMeter, voiceMeterAnimatedStyle]}>
                <Ionicons
                  name={
                    voiceStatus === 'stopping'
                      ? 'text-outline'
                      : voiceStatus === 'starting'
                        ? 'hourglass-outline'
                        : 'mic'
                  }
                  size={18}
                  color={palette.white}
                />
              </Animated.View>
              <View style={styles.voiceStatusCopy}>
                <Text accessibilityLiveRegion="polite" style={styles.voiceStatusTitle}>
                  {voiceStatus === 'listening'
                    ? '聞いています…'
                    : voiceStatus === 'stopping'
                      ? '文字にしています…'
                      : '準備しています…'}
                </Text>
                <Text style={styles.voiceStatusHint}>
                  {voiceStatus === 'stopping'
                    ? '認識結果を待っています…'
                    : voiceStatus === 'starting'
                      ? '準備ができるまでお待ちください'
                      : 'スマホを縦に戻すと終了します'}
                </Text>
              </View>
              <View style={styles.voiceStatusActions}>
                {voiceStatus !== 'stopping' ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="音声入力をキャンセル"
                    accessibilityHint="音声入力を取り消して元のタイトルに戻します"
                    hitSlop={6}
                    pressRetentionOffset={12}
                    onPress={() => cancelVoiceInput(true)}
                    style={({ pressed }) => [
                      styles.voiceCancelButton,
                      pressed ? styles.voiceButtonPressed : null,
                    ]}
                  >
                    <Text style={styles.voiceCancelText}>キャンセル</Text>
                  </Pressable>
                ) : null}
              </View>
            </View>
          ) : null}

          {titleNotice ? <Text style={styles.titleNoticeText}>{titleNotice}</Text> : null}

          <DateChips
            preset={datePreset}
            customDate={customTargetDate}
            onChange={handleDateOffsetChange}
            onSelectPresetDate={handlePresetDateChange}
            onSelectCustomDate={openDatePicker}
          />

          {!allDay ? (
            <TimeSelector
              value={time}
              onChange={handleTargetTimeChange}
              onSelectCustomTime={openTimePicker}
              presets={presets}
              disabledTimes={disabledPresetTimes}
              variant="compact"
              style={styles.timeSelector}
            />
          ) : null}

          {!allDay && !isTargetFuture ? (
            <Text style={styles.timingNoticeText}>
              過去の日時は選べません。お知らせを受け取る未来の日時を選んでください。
            </Text>
          ) : null}
          <View style={styles.actionRow}>
            <ReminderAllDaySlider
              allDay={allDay}
              dateLabel={selectedDateLabel}
              time={time}
              allDayNotifyTime={allDayNotifyTime}
              disabled={isSaving || voiceStatus !== 'idle'}
              reduceMotion={reduceMotionEnabled}
              theme={theme}
              onChange={setAllDay}
            />
            <ReminderQuickAddButton
              label={isSaving ? '追加中' : '追加'}
              icon="cloud-outline"
              onPress={handleSave}
              disabled={
                isSaving || voiceStatus !== 'idle' || (!allDay && !isTimeValid) || !isTargetFuture
              }
              reduceMotion={reduceMotionEnabled}
              theme={theme}
              style={styles.saveButton}
            />
          </View>
        </BottomSheetScrollView>
      </BottomSheetModal>

      {isDatePickerOpen && Platform.OS === 'android' && (
        <DateTimePicker
          value={datePickerValue}
          mode="date"
          display={datePickerDisplay}
          minimumDate={minCustomDate}
          locale="ja-JP"
          onChange={handleDatePickerChange}
        />
      )}

      {Platform.OS === 'ios' && (
        <Modal
          visible={isDatePickerOpen}
          transparent
          animationType="fade"
          statusBarTranslucent
          navigationBarTranslucent
          onRequestClose={closeDatePicker}
        >
          <View
            style={[
              styles.modalOverlay,
              {
                paddingTop: Math.max(18, safeAreaInsets.top + 12),
                paddingBottom: Math.max(18, safeAreaInsets.bottom + 12),
                paddingLeft: Math.max(18, safeAreaInsets.left + 12),
                paddingRight: Math.max(18, safeAreaInsets.right + 12),
              },
            ]}
          >
            <Pressable
              testID="date-picker-backdrop"
              accessibilityRole="button"
              accessibilityLabel="日付選択の背景を閉じる"
              onPress={closeDatePicker}
              style={styles.backdrop}
            />
            <View accessibilityViewIsModal style={styles.pickerPanel}>
              <ScrollView bounces={false} showsVerticalScrollIndicator={false}>
                <View style={styles.pickerHeader}>
                  <Text style={styles.calendarTitle}>日付を選択</Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="日付選択を閉じる"
                    hitSlop={6}
                    onPress={closeDatePicker}
                    style={styles.pickerCloseButton}
                  >
                    <Ionicons name="close" size={20} color={palette.ink} />
                  </Pressable>
                </View>
                <DateTimePicker
                  value={datePickerValue}
                  mode="date"
                  display={datePickerDisplay}
                  minimumDate={minCustomDate}
                  locale="ja-JP"
                  themeVariant="light"
                  onChange={handleDatePickerChange}
                />
                <Text style={styles.calendarHint}>今日以降の日付を選べます</Text>
                <PrimaryButton
                  label="この日付にする"
                  icon="calendar-outline"
                  onPress={handleConfirmDatePicker}
                  style={styles.pickerButton}
                />
              </ScrollView>
            </View>
          </View>
        </Modal>
      )}

      <TimePickerModal
        visible={isTimePickerOpen}
        value={time}
        hint="選んだ時刻に当日のお知らせが届きます"
        onConfirm={handleTargetTimeChange}
        onClose={closeTimePicker}
      />
    </>
  );
}

const styles = StyleSheet.create({
  sheetBackground: {
    backgroundColor: palette.white,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
  },
  handle: {
    width: 48,
    backgroundColor: '#C6D0E4',
  },
  content: {
    paddingHorizontal: 16,
  },
  inputHeader: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    marginBottom: 10,
  },
  inputField: {
    flex: 1,
  },
  closeButton: {
    width: 48,
    height: 48,
    marginBottom: 4,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: palette.line,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: palette.cloud,
  },
  pickerCloseButton: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: palette.line,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: palette.cloud,
  },
  voiceButtonPressed: {
    opacity: 0.7,
    transform: [{ scale: 0.96 }],
  },
  voiceStatusPanel: {
    minHeight: 58,
    marginBottom: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 16,
    backgroundColor: palette.white,
    borderWidth: 1,
    borderColor: palette.line,
  },
  voiceMeter: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: palette.lavenderDeep,
  },
  voiceStatusCopy: {
    minWidth: 0,
    flex: 1,
  },
  voiceStatusTitle: {
    color: palette.ink,
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '700',
  },
  voiceStatusHint: {
    marginTop: 2,
    color: palette.inkSecondary,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '500',
  },
  voiceCancelButton: {
    minHeight: 48,
    justifyContent: 'center',
    paddingHorizontal: 10,
  },
  voiceStatusActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  voiceCancelText: {
    color: palette.ink,
    fontSize: 13,
    fontWeight: '600',
  },
  titleNoticeText: {
    color: palette.warningText,
    fontSize: 13,
    lineHeight: 19,
    fontWeight: '600',
    marginBottom: 8,
    textAlign: 'center',
  },
  timeSelector: {
    marginTop: 10,
  },
  timingNoticeText: {
    color: palette.dangerText,
    fontSize: 13,
    fontWeight: '600',
    marginTop: 8,
    textAlign: 'center',
    lineHeight: 19,
  },
  saveButton: {
    flexShrink: 0,
    minWidth: 114,
    minHeight: 54,
    borderRadius: 16,
    paddingHorizontal: 16,
  },
  actionRow: {
    minHeight: 54,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 12,
  },
  modalOverlay: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(38,49,81,0.22)',
  },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
  },
  pickerPanel: {
    width: '100%',
    maxWidth: 420,
    maxHeight: '100%',
    borderRadius: 24,
    padding: 20,
    borderWidth: 1,
    borderColor: palette.line,
    backgroundColor: palette.white,
    shadowColor: palette.ink,
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.1,
    shadowRadius: 20,
    elevation: 6,
  },
  pickerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  calendarTitle: {
    color: palette.ink,
    fontSize: 18,
    lineHeight: 26,
    fontWeight: '700',
  },
  calendarHint: {
    color: palette.inkSecondary,
    fontSize: 13,
    lineHeight: 20,
    fontWeight: '500',
    textAlign: 'center',
    marginTop: 10,
  },
  pickerButton: {
    marginTop: 16,
  },
});
