import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  assertSourceContract,
  assertSourceIncludes,
  readSource,
} from '../../../test-utils/sourceAssertions';

const source = readSource(import.meta.url, './ReminderInputSheet.tsx');
const imeSafeTitleInputSource = readSource(import.meta.url, './ImeSafeReminderTitleInput.tsx');
const titleInputStylesSource = readSource(import.meta.url, './reminderTitleInputStyles.ts');
const reminderDomainSource = readSource(import.meta.url, '../domain/reminder.ts');
const dateChipsSource = readSource(import.meta.url, './DateChips.tsx');
const saveFeedbackSource = readSource(import.meta.url, './ReminderSaveFeedbackPill.tsx');
const rootLayoutSource = readSource(import.meta.url, '../../../app/_layout.tsx');
const timeSelectorSource = readSource(
  import.meta.url,
  '../../../shared/components/TimeSelector.tsx',
);
const reminderSchemaSource = readSource(import.meta.url, '../schemas/reminderSchema.ts');

test('quick add shows a live accessible title character count from the validation limit', () => {
  assertSourceIncludes(reminderSchemaSource, [
    /import \{ REMINDER_TITLE_MAX_LENGTH \} from '\.\.\/domain\/reminder';/,
    /\.max\(REMINDER_TITLE_MAX_LENGTH, 'タイトルは40文字以内で保存できます'\)/,
  ]);
  assertSourceIncludes(reminderDomainSource, [/export const REMINDER_TITLE_MAX_LENGTH = 40;/]);
  assertSourceIncludes(imeSafeTitleInputSource, [
    /import \{ REMINDER_TITLE_MAX_LENGTH \} from '\.\.\/schemas\/reminderSchema';/,
    /const \[titleLength, setTitleLength\] = useState/,
    /setTitleLength\(text\.length\);/,
    /const isTitleOverLimit = titleLength > REMINDER_TITLE_MAX_LENGTH;/,
    /const titleCountAccessibilityLabel = isTitleOverLimit/,
    /accessibilityLabel=\{titleCountAccessibilityLabel\}/,
    /\{titleLength\} \/ \{REMINDER_TITLE_MAX_LENGTH\}/,
  ]);
  assertSourceIncludes(source, [
    /normalizedTitle\.length > REMINDER_TITLE_MAX_LENGTH/,
    /<ImeSafeReminderTitleInput/,
  ]);
});

test('quick add keeps the title input at the standard body text size', () => {
  assertSourceIncludes(titleInputStylesSource, [
    /label: \{[\s\S]*?fontSize: 12,[\s\S]*?lineHeight: 17,[\s\S]*?fontWeight: '500',/,
    /input: \{[\s\S]*?fontSize: 15,[\s\S]*?lineHeight: 22,[\s\S]*?fontWeight: '500',/,
  ]);
});

test('quick add keeps the character count visible while the title input is focused', () => {
  assertSourceIncludes(titleInputStylesSource, [
    /inputFocused: \{[\s\S]*?borderColor: 'rgba\(121,87,213,0\.62\)',/,
    /count: \{[\s\S]*?position: 'absolute',[\s\S]*?right: 12,[\s\S]*?bottom: 7,/,
  ]);
});

test('quick add does not show a standalone voice button', () => {
  assertSourceContract(source, {
    excludes: [
      /accessibilityLabel=\{voiceStatus === 'idle' \? '音声入力を開始' : '音声入力を終了'\}/,
      /name=\{voiceStatus === 'idle' \? 'mic-outline' : 'stop'\}/,
    ],
  });
});

test('quick add supports cancellable on-device voice input without truncating the draft', () => {
  assertSourceIncludes(source, [
    /await voiceInput\.start\(\)/,
    /voiceInput\.stop\(\)/,
    /voiceInput\.abort\(\)/,
    /voiceBaselineTitleRef\.current/,
    /replaceDraftTitle\(voiceBaselineTitleRef\.current\)/,
    /joinVoiceText\(voiceBaselineTitleRef\.current, currentTranscript\)/,
    /const pendingVoiceStartAfterEndEditingRef = useRef\(false\);/,
    /if \(titleInputRef\.current\?\.isFocused\(\)\) \{[\s\S]*pendingVoiceStartAfterEndEditingRef\.current = true;[\s\S]*titleInputRef\.current\.blur\(\);[\s\S]*return;/,
    /if \(pendingVoiceStartAfterEndEditingRef\.current\) \{[\s\S]*beginVoiceInputRef\.current\(\);[\s\S]*return;/,
    /AccessibilityInfo\.isReduceMotionEnabled\(\)/,
    /reduceMotionEnabled\s*\?\s*1\s*:\s*withSpring\(targetScale, VOICE_METER_SPRING\)/,
    /const VOICE_METER_SPRING = \{/,
    /const voiceMeterScale = useSharedValue\(1\);/,
    /voiceMeterAnimatedStyle = useAnimatedStyle\(\(\) =>/,
    /withSpring\(targetScale, VOICE_METER_SPRING\)/,
    /voiceStatus === 'stopping'\s*\?\s*'text-outline'/,
    /voiceStatus === 'starting'\s*\?\s*'hourglass-outline'/,
    /accessibilityLabel="音声入力をキャンセル"/,
    /音声入力を開始しました/,
    /内容を確認してください/,
  ]);
  assertSourceContract(source, {
    excludes: [
      /slice\(0, REMINDER_TITLE_MAX_LENGTH\)/,
      /substring\(0, REMINDER_TITLE_MAX_LENGTH\)/,
      /downloadJapaneseModel/,
      /model-download-required/,
    ],
  });
});

test('voice input gives one heavy impact on the listening start event', () => {
  const startEvent = source.slice(
    source.indexOf("if (event.type === 'start')"),
    source.indexOf("if (event.type === 'result')"),
  );
  assertSourceIncludes(startEvent, [
    /setVoiceStatusValue\('listening'\);\s*void Haptics\.impactAsync\(Haptics\.ImpactFeedbackStyle\.Heavy\)\.catch\(\(\) => \{\}\);/,
  ]);
  assert.equal((startEvent.match(/Haptics\.impactAsync/g) ?? []).length, 1);
  const beginVoiceInput = source.slice(
    source.indexOf('const beginVoiceInput = useCallback'),
    source.indexOf('beginVoiceInputRef.current ='),
  );
  assert.equal(beginVoiceInput.includes('Haptics.impactAsync'), false);
});

test('voice completion parses the transcript and applies only concrete fields on both iOS and Android', () => {
  assertSourceIncludes(source, [
    /import \{ parseVoiceReminder \} from '\.\.\/domain\/voiceReminderParser';/,
    /import \{ getVoiceReminderSchedulePatch \} from '\.\.\/presentation\/voiceReminderSchedule';/,
    /if \(shouldConfirmEnd && completedTranscript\)/,
    /currentDateTime: parseNow/,
    /currentUiDate: currentUiDateRef\.current/,
    /currentUiTime: currentUiTimeRef\.current/,
    /getVoiceReminderSchedulePatch\(parsed, parseNow\)/,
    /if \(schedulePatch\.dateOffset !== null\) setDateOffset\(schedulePatch\.dateOffset\)/,
    /if \(schedulePatch\.customTargetDate !== null\)/,
    /setCustomTargetDate\(schedulePatch\.customTargetDate\)/,
    /if \(schedulePatch\.allDay !== null\) setAllDay\(schedulePatch\.allDay\)/,
    /if \(schedulePatch\.targetTime !== null\) setTargetTime\(schedulePatch\.targetTime\)/,
  ]);
  assertSourceContract(source, {
    excludes: [
      /handleTargetTimeChange\(parsed\.time\.value\)/,
      /Alert\.alert\(['"]日時の解析/,
      /onSave\(parsed/,
    ],
  });
});

test('Android voice recognition replaces the draft while iOS keeps its existing append behavior', () => {
  assertSourceIncludes(source, [
    /voiceVisibleTranscriptRef\.current = currentTranscript;/,
    /Platform\.OS === 'android'\s*\?\s*currentTranscript\s*:\s*joinVoiceText\(voiceBaselineTitleRef\.current, currentTranscript\)/,
    /Platform\.OS === 'android'\s*\?\s*parsed\.title\.value\s*:\s*joinVoiceText\(voiceBaselineTitleRef\.current, parsed\.title\.value\)/,
  ]);
});

test('voice input uses the top stop action and escapes a stuck native stop', () => {
  assertSourceIncludes(source, [
    /const VOICE_STOP_FALLBACK_MS = Platform\.OS === 'android' \? 20_000 : 5_000;/,
    /const voiceStopFallbackRef = useRef<ReturnType<typeof setTimeout> \| null>\(null\);/,
    /voiceStopFallbackRef\.current = setTimeout\(/,
    /voiceStatusRef\.current !== 'stopping'/,
    /voiceInput\.abort\(\);/,
    /voiceInput\.stop\(\);\s*voiceStopFallbackRef\.current = setTimeout\(/,
    /AccessibilityInfo\.announceForAccessibility\(\s*'音声入力を終了しました。内容を確認してください'/,
    /voiceStatus === 'stopping'\s*\?\s*'認識結果を待っています…'\s*:\s*voiceStatus === 'starting'\s*\?\s*'準備ができるまでお待ちください'\s*:\s*'スマホを縦に戻すと終了します'/,
    /accessibilityHint="音声入力を取り消して元のタイトルに戻します"/,
    /voiceStatusPanel:\s*\{[\s\S]*?backgroundColor: palette\.white,[\s\S]*?borderColor: palette\.line,/,
  ]);
  assertSourceContract(source, {
    excludes: [
      /voiceStatusPanelProcessing/,
      /voiceMeterProcessing/,
      /voiceFinishButton/,
      /voiceFinishText/,
      /accessibilityLabel="音声入力を完了"/,
      /<View\s+accessible\s+accessibilityLiveRegion="polite"/,
    ],
  });
});

test('successful quick add clears the title and keeps the input focused while the sheet remains open', () => {
  const commitSaveBlock = source.slice(
    source.indexOf('const commitSave = useCallback'),
    source.indexOf('const handleTitleEndEditing'),
  );
  const saveSuccessBlock = commitSaveBlock.slice(
    commitSaveBlock.indexOf('await onSave?.(normalizedTitle, resolvedTargetDate);'),
    commitSaveBlock.indexOf('} catch {'),
  );

  assertSourceIncludes(saveSuccessBlock, [
    /resetTitle\(\);/,
    /isOpenRef\.current && !isClosingRef\.current/,
    /resetDraftTitle\(true\)/,
  ]);
  assert.equal(saveSuccessBlock.includes('resetInput('), false);
  assertSourceIncludes(imeSafeTitleInputSource, [
    /clearAndFocus: \(\) => void;/,
    /const clearAndFocus = useCallback\(\(\) => \{[\s\S]*recordText\(''\);[\s\S]*inputRef\.current\?\.clear\(\);[\s\S]*inputRef\.current\?\.focus\(\);/,
  ]);
  assert.equal(saveSuccessBlock.includes('replaceTextAndFocus('), false);
});

test('failed quick add keeps the draft and refocuses the input while the sheet remains open', () => {
  const commitSaveBlock = source.slice(
    source.indexOf('const commitSave = useCallback'),
    source.indexOf('const handleTitleEndEditing'),
  );
  const saveFailureBlock = commitSaveBlock.slice(commitSaveBlock.indexOf('} catch {'));

  assertSourceIncludes(saveFailureBlock, [
    /isOpenRef\.current && !isClosingRef\.current/,
    /titleInputRef\.current\?\.focus\(\)/,
  ]);
  assert.equal(saveFailureBlock.includes('resetDraftTitle()'), false);
});

test('quick add keeps the title input focused while saving', () => {
  const handleSaveBlock = source.slice(
    source.indexOf('const handleSave = useCallback'),
    source.indexOf('const handleDatePickerChange'),
  );

  assertSourceIncludes(handleSaveBlock, [
    /if \(titleInputRef\.current\?\.isFocused\(\)\) \{\s*void commitSave\(draftTitleRef\.current\);\s*return;/,
  ]);
  assert.equal(handleSaveBlock.includes('.blur()'), false);
  assertSourceContract(source, {
    includes: [
      /const handleTitleEndEditing = useCallback\([\s\S]*draftTitleRef\.current = text;/,
      /onEndEditing=\{handleTitleEndEditing\}/,
    ],
    excludes: [
      /value=\{draftTitle\}/,
      /const \[draftTitle, setDraftTitleText\]/,
      /pendingSaveAfterEndEditingRef/,
    ],
  });
  assertSourceIncludes(imeSafeTitleInputSource, [/submitBehavior="blurAndSubmit"/]);
});

test('quick add keeps the past-date notice for timed reminders only', () => {
  assertSourceIncludes(source, [
    /!allDay && !isTargetFuture \?/,
    /過去の日時は選べません。お知らせを受け取る未来の日時を選んでください。/,
  ]);
  assertSourceContract(source, {
    excludes: [
      /本日のお知らせ時刻は過ぎています。今日いっぱい表示します。/,
      /allDayNotificationPassed/,
      /const allDayNotifyAt =/,
    ],
  });
});

test('widget quick add waits for the sheet to open before focusing the title input', () => {
  const openBlock = source.slice(
    source.indexOf('if (!isPresentedRef.current && !isClosingRef.current) {'),
    source.indexOf('const requestClose = useCallback'),
  );

  assertSourceIncludes(source, [
    /const shouldFocusTitleOnOpen = useReminderUiStore\(\(state\) => state\.shouldFocusTitleOnOpen\);/,
    /const titleFocusRequestIdRef = useRef\(0\);/,
    /const pendingTitleFocusRequestIdRef = useRef<number \| null>\(null\);/,
    /const handleSheetChange = useCallback\(\s*\(index: number\) => \{[\s\S]*pendingTitleFocusRequestIdRef\.current[\s\S]*titleInputRef\.current\?\.focus\(\);/,
    /onChange=\{handleSheetChange\}/,
  ]);
  assertSourceIncludes(openBlock, [
    /const focusRequestId = titleFocusRequestIdRef\.current \+ 1;[\s\S]*pendingTitleFocusRequestIdRef\.current = shouldFocusTitleOnOpen \? focusRequestId : null;[\s\S]*sheetRef\.current\?\.present\(\);/,
  ]);
  assert.equal(openBlock.includes('titleInputRef.current?.focus()'), false);
  assert.equal(openBlock.includes('setTimeout'), false);
  assert.equal(source.includes('requestAnimationFrame'), false);
});

test('quick add sheet stays compact above the keyboard on every platform', () => {
  assertSourceContract(source, {
    includes: [/keyboardBehavior="interactive"/, /android_keyboardInputMode="adjustPan"/],
    excludes: [
      /keyboardBehavior=\{Platform\.OS/,
      /'fillParent'/,
      /android_keyboardInputMode="adjustResize"/,
    ],
  });
});

test('date chips unify active selection color with time selector lavenderDeep', () => {
  assertSourceContract(dateChipsSource, {
    includes: [/border-app-lavender-deep bg-app-lavender-deep/],
    excludes: [/bg-app-sky-deep/],
  });
});

test('quick add date and time choices stay readable while honoring 1.3x system text scaling', () => {
  assertSourceIncludes(dateChipsSource, [
    /maxFontSizeMultiplier=\{1\.3\}/,
    /text-\[13px\] font-semibold/,
  ]);
  assertSourceIncludes(timeSelectorSource, [
    /maxFontSizeMultiplier=\{1\.3\}/,
    /labelCompact: \{[\s\S]*fontSize: 12,[\s\S]*lineHeight: 16,[\s\S]*fontWeight: '600'/,
    /labelRegular: \{[\s\S]*fontSize: 13,[\s\S]*lineHeight: 18,[\s\S]*fontWeight: '600'/,
    /timeText: \{[\s\S]*fontSize: 11,[\s\S]*lineHeight: 14,[\s\S]*fontWeight: '500'/,
  ]);
  assert.equal(dateChipsSource.includes('allowFontScaling={false}'), false);
  assert.equal(timeSelectorSource.includes('allowFontScaling={false}'), false);
});

test('quick add save feedback stays in flow instead of covering the title input', () => {
  assertSourceIncludes(source, [/placement="inline"/]);
  assertSourceContract(saveFeedbackSource, {
    includes: [
      /placement\?: 'overlay' \| 'inline'/,
      /placement === 'inline' \? styles\.inlineContainer : styles\.container/,
    ],
    excludes: [/inlineContainer: \{[^}]*position: 'absolute'/],
  });
});

test('quick add sheet keeps compact dynamic sizing while bounding the resized safe area', () => {
  assertSourceContract(source, {
    includes: [
      /topInset=\{sheetTopInset\}/,
      /styles\.inputHeader/,
      /variant="compact"/,
      /styles\.actionRow/,
      /BottomSheetScrollView/,
      /enableDynamicSizing/,
      /useWindowDimensions/,
      /const quickAddMaxDynamicContentSize = useMemo/,
      /windowHeight - sheetTopInset - safeAreaInsets\.bottom - QUICK_ADD_BOTTOM_CLEARANCE/,
      /const quickAddContentBottomPadding = useMemo/,
      /18 \+ safeAreaInsets\.bottom/,
      /maxDynamicContentSize=\{quickAddMaxDynamicContentSize\}/,
      /bottomInset=\{safeAreaInsets\.bottom\}/,
      /<BottomSheetScrollView[\s\S]*<ReminderAllDaySlider[\s\S]*<ReminderQuickAddButton[\s\S]*<\/BottomSheetScrollView>/,
      /paddingBottom: quickAddContentBottomPadding/,
      /keyboardShouldPersistTaps="handled"/,
    ],
    excludes: [
      /footerComponent=/,
      /enableFooterMarginAdjustment/,
      /BottomSheetKeyboardAwareScrollView/,
      /KeyboardAwareScrollView/,
      /quickAddKeyboardBottomOffset/,
      /bottomOffset=\{/,
      /snapPoints=\{snapPoints\}/,
      /const snapPoints = useMemo/,
    ],
  });
});

test('pending focus is invalidated and keyboard is dismissed on every competing close path', () => {
  assertSourceIncludes(source, [
    /const invalidateTitleFocusRequest = useCallback\(\(\) => \{[\s\S]*titleFocusRequestIdRef\.current \+= 1;[\s\S]*pendingTitleFocusRequestIdRef\.current = null;/,
    /const requestClose = useCallback\(\(\) => \{[\s\S]*invalidateTitleFocusRequest\(\);[\s\S]*Keyboard\.dismiss\(\);/,
    /const handleDismiss = useCallback\(\(\) => \{[\s\S]*invalidateTitleFocusRequest\(\);[\s\S]*Keyboard\.dismiss\(\);/,
    /return \(\) => \{[\s\S]*invalidateTitleFocusRequest\(\);/,
  ]);
});

test('date and time pickers dismiss the keyboard before opening', () => {
  assertSourceIncludes(source, [
    /const openDatePicker = useCallback\(\(\) => \{[\s\S]*invalidateTitleFocusRequest\(\);[\s\S]*Keyboard\.dismiss\(\);[\s\S]*setQuickAddPickerOpen\(true\);[\s\S]*setIsDatePickerOpen\(true\);/,
    /const openTimePicker = useCallback\(\(\) => \{[\s\S]*invalidateTitleFocusRequest\(\);[\s\S]*Keyboard\.dismiss\(\);[\s\S]*setQuickAddPickerOpen\(true\);[\s\S]*setIsTimePickerOpen\(true\);/,
    /const closeDatePicker = useCallback\(\(\) => \{[\s\S]*setQuickAddPickerOpen\(false\);/,
    /const closeTimePicker = useCallback\(\(\) => \{[\s\S]*setQuickAddPickerOpen\(false\);/,
    /onSelectCustomDate=\{openDatePicker\}/,
    /onSelectCustomTime=\{openTimePicker\}/,
  ]);
});

test('keyboard controller is not mounted around bottom sheet content', () => {
  assertSourceContract(rootLayoutSource, {
    includes: [/<BottomSheetModalProvider>[\s\S]*<\/BottomSheetModalProvider>/],
    excludes: [/KeyboardProvider/, /react-native-keyboard-controller/],
  });
});

test('custom date chip shows the selected date after picking one', () => {
  assertSourceIncludes(dateChipsSource, [
    /formatCustomDate\(customDate\)/,
    /customActive \? formatCustomDate\(customDate\) : '日付'/,
    /numberOfLines=\{1\}/,
  ]);
});

test('compact custom time chip shows the selected time after picking one', () => {
  const compactTimeSource = timeSelectorSource.slice(
    timeSelectorSource.indexOf('{isCompact ? ('),
    timeSelectorSource.indexOf(') : (') + 5,
  );

  assertSourceIncludes(compactTimeSource, [
    /name="time-outline"/,
    /color=\{!isPresetTime \? palette\.white : palette\.ink\}/,
  ]);
  assertSourceIncludes(timeSelectorSource, [
    /const customTimeLabel = isCompact && !isPresetTime \? value : '時刻';/,
    /isCompact \? customTimeLabel : '時刻を選ぶ'/,
    /numberOfLines=\{1\}/,
  ]);
});

test('quick add accepts configured presets for display and today correction', () => {
  assertSourceContract(source, {
    includes: [
      /presets\?: TimePreset\[\]/,
      /getNextAvailableTimeForToday\([^\n]*presets/,
      /<TimeSelector[\s\S]*presets=\{presets\}/,
    ],
    excludes: [/function getNextAvailableTimeForToday/],
  });
});

test('quick add disables past time presets for the selected date, including the current minute', () => {
  assertSourceIncludes(source, [
    /const disabledPresetTimes = presets\s*\.filter\(\s*\(preset\) => buildTargetDateTime\(selectedTargetDate, preset\.time\)\.getTime\(\) <= Date\.now\(\),?\s*\)\s*\.map\(\(preset\) => preset\.time\);/,
    /<TimeSelector[\s\S]*disabledTimes=\{disabledPresetTimes\}/,
  ]);
});

test('custom date picker uses platform native display styles', () => {
  assertSourceIncludes(source, [
    /import \{[\s\S]*Modal,[\s\S]*Platform,[\s\S]*Pressable,[\s\S]*StyleSheet,[\s\S]*Text,[\s\S]*View,[\s\S]*useWindowDimensions,[\s\S]*\} from 'react-native';/,
    /const datePickerDisplay = Platform\.select/,
    /ios: 'spinner'/,
    /android: 'default'/,
    /display=\{datePickerDisplay\}/,
  ]);
});

test('quick add preserves explicitly chosen time instead of falling back to a default preset', () => {
  const handleTargetTimeChangeStart = source.indexOf('const handleTargetTimeChange = useCallback');
  const handleTargetTimeChangeBlock = source.slice(
    handleTargetTimeChangeStart,
    source.indexOf('return (', handleTargetTimeChangeStart),
  );
  const dateChangeHandlersBlock = source.slice(
    source.indexOf('const handleDatePickerChange = useCallback'),
    handleTargetTimeChangeStart,
  );

  assertSourceContract(handleTargetTimeChangeBlock, {
    includes: [/setTargetTime\(nextTime\);/],
    excludes: [/getNextAvailableTimeForToday/, /fallbackTime/],
  });
  assertSourceIncludes(source, [
    /const timeTouched = useReminderUiStore\(\(state\) => state\.timeTouched\);/,
  ]);
  assertSourceIncludes(dateChangeHandlersBlock, [/!timeTouched &&/]);
});
