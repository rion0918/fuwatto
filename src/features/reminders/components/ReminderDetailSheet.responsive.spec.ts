import assert from 'node:assert/strict';
import { test } from 'node:test';

import { assertSourceContract, readSource } from '../../../test-utils/sourceAssertions';

const source = readSource(import.meta.url, './ReminderDetailSheet.tsx');

test('reminder detail sheet sizes to content and keeps delete action reachable', () => {
  assertSourceContract(source, {
    includes: [
      /BottomSheetScrollView/,
      /useWindowDimensions/,
      /useSafeAreaInsets/,
      /const detailMaxDynamicContentSize = useMemo/,
      /windowHeight - sheetTopInset - safeAreaInsets\.bottom - DETAIL_SHEET_BOTTOM_CLEARANCE/,
      /const detailContentBottomPadding = useMemo/,
      /enableDynamicSizing/,
      /maxDynamicContentSize=\{detailMaxDynamicContentSize\}/,
      /topInset=\{sheetTopInset\}/,
      /bottomInset=\{safeAreaInsets\.bottom\}/,
      /contentContainerStyle=\{\[styles\.content, \{ paddingBottom: detailContentBottomPadding \}\]\}/,
      /keyboardShouldPersistTaps="handled"/,
      /<View style=\{styles\.deleteActionSpacer\}>[\s\S]*accessibilityLabel="このシャボン玉を削除する"[\s\S]*<View style=\{styles\.deleteActionContent\}>[\s\S]*name="trash-outline"[\s\S]*<Text style=\{styles\.deleteActionText\}>削除する<\/Text>[\s\S]*<\/View>[\s\S]*<\/View>/,
      /deleteActionSpacer: \{[\s\S]*marginTop: 34,/,
      /deleteActionSpacer: \{[\s\S]*alignItems: 'center',[\s\S]*borderTopWidth: 1,/,
      /deleteAction: \{[\s\S]*minWidth: 132,[\s\S]*minHeight: 48,[\s\S]*borderRadius: 16,/,
      /deleteActionContent: \{[\s\S]*flexDirection: 'row',/,
      /deleteActionPressed: \{[\s\S]*transform: \[\{ scale: 0\.98 \}\],[\s\S]*backgroundColor: palette\.dangerSoft,/,
    ],
    excludes: [
      /snapPoints=\{snapPoints\}/,
      /const snapPoints = useMemo/,
      /\['48%', '68%'\]/,
      /<PrimaryButton/,
      /backgroundColor: palette\.peachDeep/,
    ],
  });
});

test('target schedule edit hint constrains its width and lets the label shrink', () => {
  const hintStyleIndex = source.indexOf('targetTimeHint: {');
  const hintTextStyleIndex = source.indexOf('targetTimeHintText: {', hintStyleIndex);
  const scheduleDividerStyleIndex = source.indexOf('scheduleDivider: {', hintTextStyleIndex);

  assert.notEqual(hintStyleIndex, -1);
  assert.notEqual(hintTextStyleIndex, -1);
  assert.notEqual(scheduleDividerStyleIndex, -1);

  const hintStyle = source.slice(hintStyleIndex, hintTextStyleIndex);
  const hintTextStyle = source.slice(hintTextStyleIndex, scheduleDividerStyleIndex);

  assertSourceContract(hintStyle, { includes: [/maxWidth:\s*'100%'/] });
  assertSourceContract(hintTextStyle, { includes: [/minWidth:\s*0/, /flexShrink:\s*1/] });
});

test('reminder detail sheet presents the editable target and hides an elapsed previous notification', () => {
  const targetLabelIndex = source.indexOf('予定日時');
  const previousLabelIndex = source.indexOf('前日のお知らせ');

  assert.notEqual(targetLabelIndex, -1);
  assert.notEqual(previousLabelIndex, -1);
  assert.ok(targetLabelIndex < previousLabelIndex);

  assertSourceContract(source, {
    includes: [
      />ふわっと思い出す予定<\/Text>/,
      /<Text style=\{styles\.title\}>/,
      /前日のお知らせ/,
      /予定日時/,
      /formatReminderDetailDate/,
      /formatReminderDetailTime/,
      /formatReminderDetailAccessibilityDateTime/,
      /accessibilityLabel=\{`前日のお知らせ、\$\{previousAccessibilityDateTime\}`\}/,
      /accessibilityLabel="予定日時を編集"/,
      /accessibilityHint=\{targetAccessibilityDateTime\}/,
      /styles\.targetScheduleCard/,
      /ImageBackground/,
      /reminder-detail-bubbles\.png/,
      /styles\.targetScheduleBackground/,
      /styles\.targetTimeHint/,
      /targetScheduleCard: \{[\s\S]*minHeight: 180,/,
      /targetScheduleBackground: \{[\s\S]*minHeight: 180,/,
      /targetScheduleTime: \{[\s\S]*fontSize: 38,[\s\S]*lineHeight: 44,/,
      /const shouldDisplayPreviousNotification = shouldShowPreviousNotification\([\s\S]*reminder\.previousNotifyAt,[\s\S]*\);/,
      /\{shouldDisplayPreviousNotification \? \(/,
      /styles\.scheduleDivider/,
      /styles\.previousScheduleRow/,
      /shouldShowPreviousNotification/,
      /name="notifications-outline"/,
      /closeButton: \{[\s\S]*width: 48,[\s\S]*height: 48,[\s\S]*borderRadius: 24,/,
    ],
    excludes: [
      /function DetailRow/,
      />お知らせ予定<\/Text>/,
      /name="notifications"/,
      /styles\.timelineCard/,
      /styles\.timelineLine/,
      /styles\.previousScheduleRowPast/,
      /前日のお知らせ時刻は過ぎています/,
    ],
  });
});

test('reminder detail sheet opens the schedule editor and saves its result', () => {
  assertSourceContract(source, {
    includes: [
      /accessibilityLabel="予定日時を編集"/,
      /onUpdateSchedule:/,
      /const handleScheduleConfirm = useCallback/,
      /ReminderScheduleEditorModal/,
      /previousNotifyTime=\{previousNotifyTime\}/,
      /timePresets=\{timePresets\}/,
      /saveError=\{scheduleEditorError\}/,
      /isOpeningProPaywall=\{isOpeningProPaywall\}/,
      /onConfirm=\{handleScheduleConfirm\}/,
      /onClose=\{handleCloseScheduleEditor\}/,
      /日時は変更しましたが、通知を予約できませんでした/,
    ],
    excludes: [
      /accessibilityLabel="前日のお知らせ時刻を編集"/,
      /すべての泡に共通/,
      /name="create-outline"/,
      /targetEditIcon/,
      /タップして時間を変更/,
    ],
  });
});

test('reminder detail sheet edits and saves the title when its field loses focus', () => {
  assertSourceContract(source, {
    includes: [
      /ImeSafeReminderTitleInput/,
      /import \{ reminderTitleSchema \} from '\.\.\/schemas\/reminderSchema';/,
      /const draftTitleRef = useRef\(reminder\?\.title \?\? ''\);/,
      /onUpdateTitle: \(reminder: Reminder, title: string\) => Promise<Reminder>;/,
      /isTitleEditing \? \(/,
      /accessibilityLabel="タイトルを編集"/,
      /name="pencil-outline"/,
      /accessibilityLabel="リマインダーのタイトル"/,
      /initialValue=\{draftTitleRef\.current\}/,
      /onTextChange=\{handleTitleTextChange\}/,
      /onEndEditing=\{handleTitleEndEditing\}/,
      /const normalizedTitle = text\.replace\(\/\\n\/g, ' '\)\.trim\(\);/,
      /reminderTitleSchema\.safeParse\(normalizedTitle\)/,
      /discardTitleEdit\(\);/,
      /onAnimate=\{handleSheetAnimate\}/,
    ],
    excludes: [
      /value=\{draftTitle\}/,
      /onChangeText=\{setDraftTitle\}/,
      /const \[titleLength, setTitleLength\]/,
      /handleTitleBlur/,
    ],
  });
});

test('reminder detail sheet reuses the quick add title field with an in-field character count', () => {
  assertSourceContract(source, {
    includes: [
      /<ImeSafeReminderTitleInput[\s\S]*initialValue=\{draftTitleRef\.current\}[\s\S]*onTextChange=\{handleTitleTextChange\}[\s\S]*onEndEditing=\{handleTitleEndEditing\}/,
    ],
    excludes: [
      /inputStyle=\{styles\.titleInput\}/,
      /focusedInputStyle=\{styles\.titleInputFocused\}/,
      /countStyle=\{styles\.titleCountText\}/,
      /titleCountText: \{/,
    ],
  });
});

test('reminder detail sheet closes only the reminder that was dismissed', () => {
  assertSourceContract(source, {
    includes: [
      /onClose: \(closedReminderId: string \| null\) => void;/,
      /const displayedReminderIdRef = useRef<string \| null>\(null\);/,
      /const closingReminderIdRef = useRef<string \| null>\(null\);/,
      /const latestReminderIdRef = useRef<string \| null>\(null\);/,
      /const closedReminderId = closingReminderIdRef\.current \?\? displayedReminderIdRef\.current;/,
      /const pendingReminderId = latestReminderIdRef\.current;/,
      /onClose\(closedReminderId\);/,
      /if \(pendingReminderId && pendingReminderId !== closedReminderId\) \{/,
    ],
    excludes: [/onClose: \(\) => void;/],
  });
});

test('reminder detail sheet can present a new reminder after stale closing state', () => {
  assertSourceContract(source, {
    includes: [
      /displayedReminderIdRef\.current = reminder\.id;/,
      /if \(!isPresentedRef\.current\) \{\s*isClosingRef\.current = false;[\s\S]*sheetRef\.current\?\.present\(\);/,
      /closingReminderIdRef\.current = displayedReminderIdRef\.current;/,
    ],
    excludes: [/if \(!isPresentedRef\.current && !isClosingRef\.current\) \{/],
  });
});

test('reminder detail sheet starts deletion after the sheet actually dismisses', () => {
  assertSourceContract(source, {
    includes: [
      /const pendingDeleteReminderRef = useRef<Reminder \| null>\(null\);/,
      /const pendingDeleteReminder = pendingDeleteReminderRef\.current;/,
      /pendingDeleteReminderRef\.current = null;/,
      /void onDelete\(pendingDeleteReminder\)/,
      /pendingDeleteReminderRef\.current = reminder;/,
      /sheetRef\.current\?\.dismiss\(\);/,
    ],
    excludes: [/setTimeout\(\(\) => \{[\s\S]*void onDelete\(reminder\)/, /\}, 160\);/],
  });
});

test('reminder detail sheet starts deletion directly from the delete action', () => {
  assertSourceContract(source, {
    includes: [
      /const handleDeletePress = useCallback\(/,
      /isDeleteRequestedRef\.current = true;/,
      /setIsDeleting\(true\);/,
      /pendingDeleteReminderRef\.current = reminder;/,
      /closingReminderIdRef\.current = displayedReminderIdRef\.current;/,
      /sheetRef\.current\?\.dismiss\(\);/,
      /accessibilityLabel="このシャボン玉を削除する"/,
      /onPress=\{handleDeletePress\}/,
    ],
    excludes: [
      /<Modal/,
      /isDeleteConfirmationVisible/,
      /handleCancelDelete/,
      /handleConfirmDelete/,
      /この泡を手放しますか？/,
      /残しておく/,
      /deleteConfirmCard/,
    ],
  });
});
