import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  assertSourceContract,
  assertSourceIncludes,
  readSource,
} from '../../../test-utils/sourceAssertions';

const source = readSource(import.meta.url, './HomeScreen.tsx');

test('home add button is visually disabled only while saving', () => {
  assertSourceContract(source, {
    includes: [
      /const isAddButtonDisabled = isSaving;/,
      /isQuickAddOpenRef\.current \|\|[\s\S]*isSavingRef\.current \|\|[\s\S]*isQuickAddRequestPendingRef\.current/,
    ],
    excludes: [/const isAddButtonDisabled = isQuickAddOpen \|\| isSaving;/],
  });
});

test('home gates the seventh active reminder before opening quick add', () => {
  assertSourceContract(source, {
    includes: [
      /FREE_ACTIVE_REMINDER_LIMIT/,
      /activeReminderCount >= FREE_ACTIVE_REMINDER_LIMIT/,
      /const activeReminderCount = upcomingReminders\.length;/,
      /purchases\.getProAccessState\(\)/,
      /analytics\.captureProGateReached\(\{ source \}\)/,
      /purchases\.presentProPaywallIfNeeded\(\)/,
      /placement: 'active_limit'/,
      /result === 'cancelled'/,
      /result === 'error'/,
      /result === 'purchased' \|\| result === 'restored' \|\| accessState !== 'free'/,
      /accessState === 'free'/,
      /openQuickAddForSource\(source, options\)/,
      /Pro版ふわっと。なら、忘れたくないことを無制限に追加できます。/,
    ],
    excludes: [/ふわっと。Pro/],
  });
});

test('widget quick add uses the same pro gate as the home button', () => {
  assertSourceIncludes(source, [
    /void requestQuickAdd\('widget_deep_link', \{ focusTitle: true \}\);/,
    /void requestQuickAdd\('home_button', \{ focusTitle: true \}\);/,
  ]);
});

test('home asks for notification permission in context before the first reminder save', () => {
  assertSourceIncludes(source, [
    /notificationSettings\.getNotificationPermissionStatus\(\)/,
    /settings\?\.notificationPermissionIntroSeen/,
    /setIsNotificationPermissionIntroVisible\(true\)/,
    /permissionMode: 'check-only'/,
    /<NotificationPermissionIntroModal/,
    /onAllow=\{handleAllowNotificationPermission\}/,
    /onDismiss=\{handleDismissNotificationPermission\}/,
  ]);
});

test('raise-to-speak enters voice quick add only after the shared Pro gate succeeds', () => {
  const dismissIntroBlock = source.slice(
    source.indexOf('const handleDismissRaiseToSpeakIntro'),
    source.indexOf('const handlePrepareRaiseToSpeak'),
  );

  assertSourceIncludes(source, [
    /type QuickAddSource = 'home_button' \| 'widget_deep_link' \| 'raise_to_speak';/,
    /source === 'raise_to_speak' && !raiseSessionActiveRef\.current/,
    /requestQuickAdd\('raise_to_speak', \{ inputMode: 'voice' \}\)/,
    /requestVoiceInputStop\(\)/,
    /raiseToSpeakEnabled: true/,
    /raiseToSpeakIntroSeen: true/,
    /raiseToSpeakCalibrationPhase/,
    /useRaiseToSpeakCalibration\(/,
    /raiseToSpeakEnabled: false, raiseToSpeakIntroSeen: false/,
    /resetRaiseToSpeakCalibration\(\);/,
    /handleOpenRaiseToSpeakSettings/,
    /<RaiseToSpeakIntroModal/,
    /sensorStatus: raiseToSpeakSensorStatus/,
    /sensorFailureReason: raiseToSpeakSensorFailureReason/,
    /retrySensor: retryRaiseToSpeakSensor/,
    /tiltProgress: raiseToSpeakTiltProgress/,
    /sensorStatus=\{raiseToSpeakSensorStatus\}/,
    /sensorFailureReason=\{raiseToSpeakSensorFailureReason\}/,
    /tiltProgress=\{raiseToSpeakTiltProgress\}/,
    /onRetry=\{retryRaiseToSpeakSensor\}/,
    /const isQuickAddPickerOpen = useReminderUiStore\(\(state\) => state\.isQuickAddPickerOpen\);/,
    /gestureBlocked:[\s\S]*isQuickAddPickerOpen/,
    /onCalibrationSuccess: async \(\) => \{\s*await updateSettings\(\{[\s\S]*raiseToSpeakEnabled: true/,
    /visible=\{Boolean\([\s\S]*?raiseToSpeakCalibrationPhase === 'success'[\s\S]*?\)\}/,
    /onSuccessComplete=\{completeRaiseToSpeakSuccess\}/,
  ]);
  assertSourceIncludes(dismissIntroBlock, [
    /if \(isRaiseToSpeakSetupBusy\) return;/,
    /resetRaiseToSpeakCalibration\(\);/,
  ]);
});

test('home replaces bottom controls with the add bubble only for a settled empty query', () => {
  assertSourceIncludes(source, [
    /const isEmptyBubbleHome = !isListMode && !loading && !error && upcomingReminders\.length === 0;/,
    /styles\.bubbleBoardContainer,[\s\S]*isEmptyBubbleHome \|\| showListBottomControls \? styles\.boardWithoutFloatingControls : null/,
    /onEmptyPress=\{handlePressAdd\}/,
    /emptyDisabled=\{isAddButtonDisabled\}/,
    /: !isEmptyBubbleHome \? \([\s\S]*styles\.bottomControls[\s\S]*\) : null\}/,
    /boardWithoutFloatingControls: \{[\s\S]*paddingBottom: 0/,
  ]);
});

test('home uses a full-bleed bubble board with a translucent floating bottom bar safe zone', () => {
  assertSourceIncludes(source, [
    /<AppScreen theme=\{settings\?\.theme \?\? 'lavender'\} horizontalPadding=\{0\}>/,
    /<Pressable\s+cssInterop=\{false\}\s+accessibilityRole="button"\s+accessibilityLabel="リマインダーを追加"/,
    /const HOME_ADD_BUTTON_SIZE = 60;/,
    /const HOME_BOTTOM_CONTROLS_OFFSET = 14;/,
    /const HOME_BUBBLE_CONTROLS_GAP = 14;/,
    /const HOME_BUBBLE_BOARD_BOTTOM_RESERVE =\s*HOME_ADD_BUTTON_SIZE \+ HOME_BOTTOM_CONTROLS_OFFSET \+ HOME_BUBBLE_CONTROLS_GAP;/,
    /pointerEvents="box-none"/,
    /bubbleBoardContainer: \{[\s\S]*paddingBottom: HOME_BUBBLE_BOARD_BOTTOM_RESERVE/,
    /dueLegend: \{[\s\S]*backgroundColor: 'rgba\(255,255,255,0\.92\)'/,
  ]);
});

test('home keeps non-deleted reminder bubbles floating during burst delete work', () => {
  const idleDisabledBlock = source.slice(
    source.indexOf('const isBubbleIdleDisabled ='),
    source.indexOf('const nextReminder ='),
  );

  assert.equal(idleDisabledBlock.includes('Boolean(burstingReminderId)'), false);
  assert.equal(idleDisabledBlock.includes('isQuickAddOpen'), false);
  assert.equal(idleDisabledBlock.includes('selectedReminder'), false);
  assertSourceIncludes(idleDisabledBlock, [/const isBubbleIdleDisabled = isSaving;/]);
  assertSourceIncludes(source, [/deleteMotion=\{deleteMotion\}/]);
});

test('home pins the bubble layout throughout single and bulk deletion motion', () => {
  assertSourceIncludes(source, [
    /setIsBulkDeletionInProgress\(true\);[\s\S]*setBulkDeleteMotions\(motions\)/,
    /setDeleteMotion\(\{ reminderId: reminder\.id, phase: 'bursting' \}\);/,
    /setBulkDeleteMotions\(\[\]\);[\s\S]*removeReminders\(deletedIds\)/,
    /removeReminder\(reminder\.id\);[\s\S]*setDeleteMotion\(null\);/,
    /finally \{[\s\S]*setIsBulkDeletionInProgress\(false\);/,
  ]);
});

test('home presents the next reminder as a slim one-line pill that opens its detail', () => {
  const nextReminderStart = source.indexOf('{nextReminder ? (');
  const nextReminderBlock = source.slice(
    nextReminderStart,
    source.indexOf('testID="home-bubble-board-container"', nextReminderStart),
  );
  const nextReminderStyles = source.slice(
    source.indexOf('nextReminderPill: {'),
    source.indexOf('bubbleBoardContainer: {'),
  );

  assertSourceIncludes(source, [
    /const nextReminder = upcomingReminders\.find\(\(reminder\) => !reminder\.allDay\) \?\? null;/,
    /const nextReminderLabel = nextReminder[\s\S]*formatReminderBubbleDateTime\(nextReminder\.targetAt,/,
    /const nextReminderAccessibilityLabel = nextReminder[\s\S]*formatReminderDetailAccessibilityDateTime\(nextReminder\.targetAt,/,
  ]);
  assertSourceContract(nextReminderBlock, {
    includes: [
      /<Pressable/,
      /accessibilityRole="button"/,
      /accessibilityLabel=\{nextReminderAccessibilityLabel\}/,
      /accessibilityHint="詳細を開きます"/,
      /onPress=\{\(\) => setSelectedReminderId\(nextReminder\.id\)\}/,
      /styles\.nextReminderPill/,
      /styles\.nextReminderPillCompact/,
      /styles\.nextReminderPillPressed/,
      /name="notifications-outline"/,
      /maxFontSizeMultiplier=\{MAX_BUBBLE_FONT_SCALE\}[\s\S]*style=\{styles\.nextReminderKicker\}/,
      /numberOfLines=\{1\}[\s\S]*ellipsizeMode="tail"[\s\S]*maxFontSizeMultiplier=\{MAX_BUBBLE_FONT_SCALE\}[\s\S]*\{nextReminder\.title\}/,
      /numberOfLines=\{1\}[\s\S]*ellipsizeMode="tail"[\s\S]*maxFontSizeMultiplier=\{MAX_BUBBLE_FONT_SCALE\}[\s\S]*\{nextReminderLabel\}/,
    ],
    excludes: [/<ImageBackground/, /完璧！/, /忘れたくないことはありません/, /name="time-outline"/],
  });
  assertSourceIncludes(nextReminderStyles, [
    /nextReminderPill: \{[\s\S]*minHeight: 48,[\s\S]*overflow: 'hidden',[\s\S]*flexDirection: 'row',[\s\S]*borderRadius: 24,[\s\S]*borderWidth: 1/,
    /nextReminderTitle: \{[\s\S]*flex: 1,[\s\S]*minWidth: 0,[\s\S]*fontSize: 14,[\s\S]*lineHeight: 19,[\s\S]*fontWeight: '600'/,
    /nextReminderDateTime: \{[\s\S]*color: palette\.ink,[\s\S]*fontSize: 12,[\s\S]*lineHeight: 16,[\s\S]*fontWeight: '600',[\s\S]*fontVariant: \['tabular-nums'\]/,
    /nextReminderPillPressed: \{[\s\S]*opacity: 0\.88,[\s\S]*transform: \[\{ scale: 0\.99 \}\]/,
  ]);
});

test('settings button gives immediate pressed feedback without delaying navigation', () => {
  assertSourceContract(source, {
    includes: [
      /const handlePressSettings = useCallback\(\(\) => \{\s*router\.push\(['"]\/settings['"]\);\s*\}, \[router\]\);/,
      /pressed \? styles\.iconButtonPressed : null/,
      /iconButtonPressed: \{/,
      /transform: \[\{ translateY: 1 \}, \{ scale: 0\.94 \}\]/,
    ],
    excludes: [
      /<Link href="\/settings" asChild>/,
      /SETTINGS_BUTTON_FEEDBACK_MS/,
      /settingsPressTimeoutRef/,
      /isSettingsButtonPressed/,
    ],
  });
});

test('home refreshes app settings when returning to focus', () => {
  assertSourceIncludes(source, [
    /const \{ settings, refresh: refreshSettings, update: updateSettings \} = useAppSettings\(\);/,
    /useFocusEffect\(\s*useCallback\(\(\) => \{\s*void refreshSettings\(\);\s*\}, \[refreshSettings\]\),\s*\);/,
  ]);
});

test('home picks the next future quick-add preset for the initial time', () => {
  assertSourceIncludes(source, [
    /const quickAddPresets = useMemo\(/,
    /settings\.defaultTargetTime/,
    /settings\.noonTargetTime/,
    /settings\.eveningTargetTime/,
    /settings\.nightTargetTime/,
    /getNextAvailableTimeForToday\(new Date\(\), quickAddPresets\)/,
    /openQuickAdd\(getQuickAddDefaultTime\(\)/,
    /<ReminderInputSheet[\s\S]*defaultTargetTime=\{getQuickAddDefaultTime\(\)\}[\s\S]*presets=\{quickAddPresets\}/,
  ]);
  assertSourceContract(source, {
    excludes: [/openQuickAdd\(quickAddPresets\[0\]\.time/],
  });
});

test('home warns when a reminder is saved without a target notification', () => {
  assertSourceIncludes(source, [
    /result\.notification\.status/,
    /リマインダーは保存しましたが、通知を予約できませんでした/,
    /設定を確認/,
    /router\.push\('\/settings'\)/,
  ]);
});

test('home removes deleted reminders locally before the silent database refresh', () => {
  assertSourceContract(source, {
    includes: [
      /removeReminder,/,
      /removeReminder\(reminder\.id\);[\s\S]*void refresh\(\{ silent: true \}\);/,
    ],
  });
  assertSourceContract(
    source.slice(
      source.indexOf('const handleDeleteReminder'),
      source.indexOf('const handleUpdateReminderTitle'),
    ),
    {
      excludes: [/await refresh\(\);/],
    },
  );
});

test('home reflects an edited reminder title without waiting for a refresh', () => {
  assertSourceIncludes(source, [
    /updateReminderTitle,/,
    /const handleUpdateReminderTitle = useCallback\(/,
    /const updatedReminder = await updateReminderTitle\(reminder\.id, title\);/,
    /onUpdateTitle=\{handleUpdateReminderTitle\}/,
  ]);
});

test('home waits for the reported bubble motion instead of a fixed timer', () => {
  assertSourceContract(source, {
    includes: [
      /BubbleDeleteMotionPhase/,
      /const \[deleteMotion, setDeleteMotion\] = useState<BubbleDeleteMotion \| null>\(null\);/,
      /waitForDeleteMotion/,
      /handleDeleteMotionComplete/,
      /Promise\.allSettled\(\[/,
      /deleteReminder\(reminder\.id, \{ deferCache: true \}\)/,
      /waitForDeleteMotion\(reminder\.id, 'bursting'\)/,
      /onDeleteMotionComplete=\{handleDeleteMotionComplete\}/,
    ],
    excludes: [/REMINDER_BUBBLE_BURST_MS/, /deleteTimeoutRef/, /setTimeout\(\s*resolve/],
  });
});

test('home restores a burst bubble before propagating delete failures', () => {
  assertSourceIncludes(source, [
    /setDeleteMotion\(\{ reminderId: reminder\.id, phase: 'restoring' \}\);/,
    /await waitForDeleteMotion\(reminder\.id, 'restoring'\);/,
    /throw deleteError;/,
  ]);
});

test('home ignores stale detail sheet dismisses after another reminder is selected', () => {
  assertSourceIncludes(source, [
    /const selectedReminderIdRef = useRef<string \| null>\(null\);/,
    /selectedReminderIdRef\.current = selectedReminderId;/,
    /const handleCloseReminderDetail = useCallback\(\s*\(closedReminderId: string \| null\) => \{/,
    /if \(selectedReminderIdRef\.current === closedReminderId\) \{[\s\S]*setSelectedReminderId\(null\);[\s\S]*\}/,
    /onClose=\{handleCloseReminderDetail\}/,
  ]);
});

test('android hardware back closes reminder sheets before leaving home', () => {
  assertSourceIncludes(source, [
    /BackHandler/,
    /Platform/,
    /const selectedReminderRef = useRef<Reminder \| null>\(null\);/,
    /selectedReminderRef\.current = selectedReminder;/,
    /const isReminderDeletionInProgressRef = useRef\(false\);/,
    /const closeQuickAdd = useReminderUiStore\(\(state\) => state\.closeQuickAdd\);/,
    /Platform\.OS !== ['"]android['"]/,
    /BackHandler\.addEventListener\(['"]hardwareBackPress['"]/,
    /if \(isReminderDeletionInProgressRef\.current\) \{\s*return true;\s*\}/,
    /if \(selectedReminderRef\.current\) \{/,
    /setSelectedReminderId\(null\);/,
    /if \(isQuickAddOpenRef\.current\) \{/,
    /closeQuickAdd\(\);/,
    /subscription\.remove\(\);/,
  ]);
});

test('home keeps Android back handling active until reminder deletion settles', () => {
  assertSourceIncludes(source, [
    /isReminderDeletionInProgressRef\.current = true;/,
    /finally \{\s*isReminderDeletionInProgressRef\.current = false;\s*\}/,
  ]);
});

test('home supports long-press multi-selection and sequential bulk deletion', () => {
  assertSourceIncludes(source, [
    /deleteReminders,/,
    /removeReminders,/,
    /isDeletingReminders,/,
    /const \[isSelectionMode, setIsSelectionMode\] = useState\(false\);/,
    /const \[selectedReminderIds, setSelectedReminderIds\] = useState<Set<string>>/,
    /const deleteMotionWaitersRef = useRef\(new Map<string, \(\) => void>\(\)\);/,
    /const \[bulkDeleteMotions, setBulkDeleteMotions\] = useState<readonly BubbleDeleteMotion\[]>/,
    /onReminderLongPress=\{handleReminderLongPress\}/,
    /selectedReminderIds=\{selectedReminderIds\}/,
    /selectionMode=\{isSelectionMode\}/,
    /Alert\.alert\(\s*'選択したリマインドを削除しますか？'/,
    /`\$\{selectedCount\}件のリマインドを削除します。/,
    /`\$\{selectedCount\}件を削除`/,
    /deleteReminders\(ids, \{ deferCache: true \}\)/,
    /const motions = makeBulkDeleteMotions\(deletedIds\);/,
    /Promise\.all\(\s*visibleMotions\.map/,
    /setBulkDeleteMotions\(motions\);/,
    /deleteMotions=\{bulkDeleteMotions\}/,
    /removeReminders\(deletedIds\);[\s\S]*void refresh\(\{ silent: true \}\);/,
    /<ReminderSelectionBar/,
    /triggerReminderSelectionHaptic\(\)/,
    /disabled=\{isSelectionMode \|\| isSelectionBusy\}/,
    /isSelectionMode \? styles\.nextReminderPillInactive : null/,
    /isSelectionMode \? '選択モードを閉じる' : '設定を開く'/,
    /const allRemindersSelected =\s*upcomingReminders\.length > 0 && selectedCount === upcomingReminders\.length;/,
    /allSelected=\{allRemindersSelected\}/,
    /new Set\(upcomingReminders\.map\(\(reminder\) => reminder\.id\)\)/,
    /const visibleMotions = motions\.filter\(\(motion\) =>[\s\S]*visibleReminderIdsRef\.current\.has\(motion\.reminderId\)/,
    /visibleMotions\.map\(\(motion\) => waitForDeleteMotion/,
  ]);
});

test('home rejects duplicate deletion requests before starting any work', () => {
  assertSourceIncludes(source, [
    /async \(ids: string\[\]\) => \{\s*if \(isReminderDeletionInProgressRef\.current\) return;/,
    /async \(reminder: Reminder\) => \{\s*if \(isReminderDeletionInProgressRef\.current\) return;/,
  ]);
});

test('home forwards settings and schedule paywall handler to the detail sheet', () => {
  assertSourceIncludes(source, [
    /<ReminderDetailSheet[\s\S]*previousNotifyTime=\{settings\?\.previousNotifyTime\}[\s\S]*allDayNotifyTime=\{settings\?\.allDayNotifyTime\}[\s\S]*timePresets=\{quickAddPresets\}[\s\S]*onOpenProPaywall=\{handleOpenScheduleProPaywall\}/,
  ]);
});
