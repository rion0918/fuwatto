import { Fragment, useEffect, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { palette } from '../../../constants/colors';
import { isReminderExpired, type Reminder } from '../domain/reminder';
import { formatReminderDateTime } from '../utils/reminderDateFormat';
import { getMsUntilNextDay, getReminderDueColor } from '../utils/reminderDueColor';

type ReminderListViewProps = {
  reminders: Reminder[];
  loading: boolean;
  error: string | null;
  emptyTitle: string;
  emptyMessage: string;
  isPastView?: boolean;
  selectionMode: boolean;
  selectedReminderIds: ReadonlySet<string>;
  interactionDisabled: boolean;
  onReminderPress: (reminder: Reminder) => void;
  onReminderLongPress: (reminder: Reminder) => void;
};

export function ReminderListView({
  reminders,
  loading,
  error,
  emptyTitle,
  emptyMessage,
  isPastView = false,
  selectionMode,
  selectedReminderIds,
  interactionDisabled,
  onReminderPress,
  onReminderLongPress,
}: ReminderListViewProps) {
  const [colorReferenceDate, setColorReferenceDate] = useState(() => new Date());
  const longPressTriggeredIdRef = useRef<string | null>(null);
  const hasPastReminders = reminders.some((reminder) => isReminderExpired(reminder));

  useEffect(() => {
    const timer = setTimeout(() => {
      setColorReferenceDate(new Date());
    }, getMsUntilNextDay());

    return () => clearTimeout(timer);
  }, [colorReferenceDate]);

  useEffect(() => {
    if (!selectionMode) longPressTriggeredIdRef.current = null;
  }, [selectionMode]);

  return loading ? (
    <View className="flex-1 items-center justify-center px-[28px]">
      <ActivityIndicator color={palette.ink} />
      <Text className="mt-[10px] text-center text-[15px] font-medium leading-[23px] text-app-ink-secondary">
        泡を並べています
      </Text>
    </View>
  ) : error ? (
    <View className="flex-1 items-center justify-center px-[28px]">
      <Text className="text-center text-[18px] font-bold leading-[26px] text-app-ink">
        うまく読めませんでした
      </Text>
      <Text className="mt-[8px] text-center text-[15px] font-medium leading-[23px] text-app-ink-secondary">
        {error}
      </Text>
    </View>
  ) : reminders.length === 0 ? (
    <View className="flex-1 items-center justify-center px-[28px]">
      <View className="mb-[18px] h-[72px] w-[72px] items-center justify-center rounded-[36px] border border-app-line bg-app-white">
        <Ionicons name="ellipse-outline" size={30} color={palette.lavenderDeep} />
      </View>
      <Text className="text-center text-[18px] font-bold leading-[26px] text-app-ink">
        {emptyTitle}
      </Text>
      <Text className="mt-[8px] text-center text-[15px] font-medium leading-[23px] text-app-ink-secondary">
        {emptyMessage}
      </Text>
    </View>
  ) : (
    <ScrollView contentContainerStyle={styles.listContent} showsVerticalScrollIndicator={false}>
      {reminders.map((reminder, index) => {
        const dueColor = getReminderDueColor(reminder.targetAt, colorReferenceDate);
        const isSelected = selectedReminderIds.has(reminder.id);
        const isPast = isReminderExpired(reminder);
        const showSectionHeading =
          !isPastView &&
          hasPastReminders &&
          (index === 0 || isPast !== isReminderExpired(reminders[index - 1]));

        return (
          <Fragment key={reminder.id}>
            {showSectionHeading ? (
              <Text accessibilityRole="header" style={styles.sectionHeading}>
                {isPast ? '過ぎた予定' : 'これからの予定'}
              </Text>
            ) : null}
            <Pressable
              accessibilityRole={selectionMode ? 'checkbox' : 'button'}
              accessibilityLabel={
                selectionMode
                  ? `${reminder.title}を${isSelected ? '選択解除' : '選択'}`
                  : `${isPast ? '過ぎた予定、' : ''}${reminder.title}の詳細を開く`
              }
              accessibilityHint={
                selectionMode ? 'タップして選択状態を切り替えます' : '長押しで複数選択できます'
              }
              accessibilityState={
                selectionMode
                  ? { checked: isSelected, disabled: interactionDisabled }
                  : { disabled: interactionDisabled }
              }
              onLongPress={() => {
                if (!interactionDisabled && !selectionMode) {
                  longPressTriggeredIdRef.current = reminder.id;
                  onReminderLongPress(reminder);
                }
              }}
              onPressIn={() => {
                longPressTriggeredIdRef.current = null;
              }}
              onPress={() => {
                if (interactionDisabled) return;
                if (longPressTriggeredIdRef.current === reminder.id) {
                  longPressTriggeredIdRef.current = null;
                  return;
                }
                onReminderPress(reminder);
              }}
              disabled={interactionDisabled}
              className="mb-[10px] min-h-[72px] flex-row items-center gap-[12px] rounded-[20px] border border-app-line bg-app-white px-[14px] py-[10px]"
              style={({ pressed }) => [
                isSelected ? styles.listItemSelected : null,
                pressed ? styles.listItemPressed : null,
              ]}
            >
              <View
                className="h-[44px] w-[44px] items-center justify-center overflow-hidden rounded-[22px] border"
                style={[
                  styles.indexBubbleFallback,
                  {
                    backgroundColor: isPast ? palette.cloud : dueColor.background,
                    borderColor: isPast ? palette.line : dueColor.border,
                  },
                ]}
              >
                {isPast ? (
                  <Ionicons name="time-outline" size={22} color={palette.inkSecondary} />
                ) : (
                  <View className="absolute left-[10px] top-[8px] h-[8px] w-[14px] rotate-[-28deg] rounded-[7px] bg-[rgba(255,255,255,0.64)]" />
                )}
              </View>
              <View className="min-w-0 flex-1">
                <Text
                  numberOfLines={isPast ? undefined : 1}
                  className="text-[14px] font-semibold leading-[20px] text-app-ink"
                >
                  {reminder.title}
                </Text>
                <Text
                  numberOfLines={isPast ? undefined : 1}
                  className="mt-[2px] text-[12px] font-medium leading-[17px] text-app-ink-secondary"
                  style={styles.tabularTime}
                >
                  {formatReminderDateTime(reminder.targetAt, reminder.allDay)}
                </Text>
              </View>
              {selectionMode ? (
                <View
                  className="h-[28px] w-[28px] items-center justify-center rounded-[14px] border"
                  style={[
                    styles.selectionIndicator,
                    isSelected ? styles.selectionIndicatorSelected : null,
                  ]}
                >
                  {isSelected ? (
                    <Ionicons name="checkmark" size={18} color={palette.white} />
                  ) : null}
                </View>
              ) : (
                <Ionicons name="chevron-forward" size={18} color={palette.inkSecondary} />
              )}
            </Pressable>
          </Fragment>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  sectionHeading: {
    marginTop: 14,
    marginBottom: 8,
    fontSize: 13,
    lineHeight: 19,
    fontWeight: '600',
    color: palette.inkSecondary,
  },
  listContent: {
    paddingBottom: 34,
  },
  listItemSelected: {
    borderColor: palette.lavenderDeep,
    backgroundColor: palette.lavender,
  },
  selectionIndicator: {
    borderColor: palette.controlLine,
    backgroundColor: palette.white,
  },
  selectionIndicatorSelected: {
    borderColor: palette.lavenderDeep,
    backgroundColor: palette.lavenderDeep,
  },
  listItemPressed: {
    opacity: 0.82,
    transform: [{ scale: 0.99 }],
  },
  indexBubbleFallback: {
    backgroundColor: 'rgba(237,230,255,0.74)',
    borderColor: 'rgba(255,255,255,0.82)',
  },
  tabularTime: {
    fontVariant: ['tabular-nums'],
  },
});
