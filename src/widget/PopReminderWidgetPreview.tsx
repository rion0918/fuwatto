import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { Image, StyleSheet, Text, View } from 'react-native';

import type { AppTheme } from '../constants/colors';
import { formatReminderBubbleDateTime } from '../features/reminders/utils/reminderDateFormat';
import { getWidgetTheme, type WidgetThemeTokens } from './widgetColors';
import {
  getWidgetLayoutPlan,
  type WidgetDisplayMode,
  type WidgetReminderLayout,
} from './widgetBubbleLayout';
import {
  getWidgetTypography,
  WIDGET_DEFAULT_HEIGHT,
  WIDGET_DEFAULT_WIDTH,
  WIDGET_FONT_FAMILY,
  WIDGET_GLASS_BUBBLE,
} from './widgetVisuals';

export type WidgetPreviewReminder = {
  id: string;
  title: string;
  targetAt: string;
  isExpired?: boolean;
  allDay?: boolean;
};

export type PopReminderWidgetPreviewProps = {
  reminders: WidgetPreviewReminder[];
  pastReminderCount?: number;
  theme?: AppTheme;
  widgetWidth?: number;
  widgetHeight?: number;
};

function ReminderPreview({
  reminder,
  layout,
  mode,
  theme,
  highlighted,
}: {
  reminder: WidgetPreviewReminder;
  layout: WidgetReminderLayout;
  mode: WidgetDisplayMode;
  theme: WidgetThemeTokens;
  highlighted: boolean;
}) {
  const typography = getWidgetTypography(mode);
  const timeText = formatReminderBubbleDateTime(reminder.targetAt, new Date(), reminder.allDay);
  if (!highlighted) {
    return (
      <View
        style={[
          styles.row,
          {
            left: layout.left,
            top: layout.top,
            width: layout.width,
            height: layout.height,
          },
        ]}
      >
        <View style={styles.railSlot}>
          <View
            style={[
              styles.timelineDot,
              { borderColor: theme.heroTimeText, backgroundColor: theme.readingMist },
            ]}
          />
        </View>
        <View style={{ flex: 1, justifyContent: 'center' }}>
          <Text
            numberOfLines={1}
            allowFontScaling={false}
            style={{
              fontFamily: WIDGET_FONT_FAMILY,
              fontSize: 11.5,
              fontWeight: '500',
              color: theme.secondaryText,
            }}
          >
            {timeText}
          </Text>
          <Text
            numberOfLines={1}
            allowFontScaling={false}
            style={{
              marginTop: 1,
              fontFamily: WIDGET_FONT_FAMILY,
              fontSize: typography.queueTitleFontSize,
              fontWeight: '500',
              color: theme.primaryText,
            }}
          >
            {reminder.title}
          </Text>
        </View>
      </View>
    );
  }
  return (
    <View
      style={[
        styles.heroRow,
        {
          left: layout.left,
          top: layout.top,
          width: layout.width,
          height: layout.height,
        },
      ]}
    >
      <View style={{ width: 28, paddingTop: 2 }}>
        <Image
          source={WIDGET_GLASS_BUBBLE}
          style={{ width: typography.bubbleSize, height: typography.bubbleSize }}
          accessible={false}
        />
      </View>
      <View style={{ flex: 1 }}>
        <Text
          numberOfLines={1}
          allowFontScaling={false}
          style={{
            fontFamily: WIDGET_FONT_FAMILY,
            fontSize: typography.timeFontSize,
            fontWeight: '600',
            color: theme.heroTimeText,
          }}
        >
          {timeText}
        </Text>
        <Text
          numberOfLines={typography.titleLines}
          ellipsizeMode="tail"
          allowFontScaling={false}
          style={{
            marginTop: 4,
            fontFamily: WIDGET_FONT_FAMILY,
            fontSize: mode === 'compact' ? 19 : 22,
            fontWeight: '600',
            color: theme.primaryText,
          }}
        >
          {reminder.title}
        </Text>
      </View>
    </View>
  );
}

export function PopReminderWidgetPreview({
  reminders,
  pastReminderCount,
  theme = 'lavender',
  widgetWidth = WIDGET_DEFAULT_WIDTH,
  widgetHeight = WIDGET_DEFAULT_HEIGHT,
}: PopReminderWidgetPreviewProps) {
  const plan = getWidgetLayoutPlan(
    reminders,
    widgetWidth,
    widgetHeight,
    new Date(),
    pastReminderCount,
  );
  const colors = getWidgetTheme(theme);
  const typography = getWidgetTypography(plan.mode);
  const remindersById = new Map(reminders.map((reminder) => [reminder.id, reminder]));
  const rows = plan.hero ? [plan.hero, ...plan.queueRows] : [];
  const axisX = Math.round((plan.hero?.left ?? 20) + typography.bubbleSize / 2);
  const railTop = plan.hero ? plan.hero.top + 2 + typography.bubbleSize + 3 : null;
  const railBottom =
    plan.queueRows.length > 0
      ? plan.queueRows[plan.queueRows.length - 1].top +
        plan.queueRows[plan.queueRows.length - 1].height / 2
      : null;
  return (
    <View
      testID={`widget-surface-${theme}`}
      style={[
        styles.surface,
        { width: widgetWidth, height: widgetHeight, borderColor: colors.surfaceBorder },
      ]}
    >
      <LinearGradient
        colors={[colors.surfaceGradient.from, colors.surfaceGradient.to]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      <LinearGradient
        pointerEvents="none"
        colors={['rgba(255,255,255,0.44)', 'rgba(255,255,255,0.08)', 'rgba(255,255,255,0)']}
        start={{ x: 0.5, y: 0 }}
        end={{ x: 0.5, y: 0.16 }}
        style={StyleSheet.absoluteFill}
      />
      {railTop !== null && railBottom !== null && railBottom > railTop ? (
        <View
          style={{
            position: 'absolute',
            left: axisX - 0.5,
            top: railTop,
            width: 1,
            height: railBottom - railTop,
            backgroundColor: colors.secondaryText,
            opacity: 0.28,
          }}
        />
      ) : null}
      {!plan.hero ? (
        <View
          style={[
            styles.header,
            {
              left: plan.header.left,
              top: plan.header.top,
              width: plan.header.width,
              height: plan.header.height,
            },
          ]}
        >
          <Image
            source={WIDGET_GLASS_BUBBLE}
            style={{ width: 18, height: 18, marginRight: 7 }}
            accessible={false}
          />
          <Text
            numberOfLines={1}
            allowFontScaling={false}
            style={{
              fontFamily: WIDGET_FONT_FAMILY,
              fontSize: typography.headerFontSize,
              fontWeight: '500',
              color: colors.secondaryText,
            }}
          >
            ふわっと。
          </Text>
        </View>
      ) : null}
      {rows.map((layout, index) => {
        const reminder = remindersById.get(layout.reminderId);
        return reminder ? (
          <ReminderPreview
            key={reminder.id}
            reminder={reminder}
            layout={layout}
            mode={plan.mode}
            theme={colors}
            highlighted={index === 0}
          />
        ) : null;
      })}
      {plan.allDaySummary ? (
        <View
          style={{
            position: 'absolute',
            left: plan.allDaySummary.left + 28,
            top: plan.allDaySummary.top,
            width: plan.allDaySummary.width - 28,
            height: plan.allDaySummary.height,
            justifyContent: 'center',
          }}
        >
          <Text
            accessibilityLabel={plan.allDaySummary.text}
            numberOfLines={1}
            allowFontScaling={false}
            style={{
              fontFamily: WIDGET_FONT_FAMILY,
              fontSize: typography.queueTimeFontSize,
              color: colors.secondaryText,
            }}
          >
            {plan.allDaySummary.text}
          </Text>
        </View>
      ) : null}
      {!plan.hero ? (
        <View
          style={[
            styles.emptyState,
            {
              left: plan.queueBounds.left,
              top: plan.queueBounds.top,
              width: plan.queueBounds.width,
              height: plan.queueBounds.height,
            },
          ]}
        >
          <Text
            numberOfLines={2}
            allowFontScaling={false}
            style={{
              fontFamily: WIDGET_FONT_FAMILY,
              fontSize: 14,
              fontWeight: '500',
              color: colors.primaryText,
              textAlign: 'center',
            }}
          >
            これからの予定はありません
          </Text>
        </View>
      ) : null}
      {plan.pastSummary ? (
        <View
          accessibilityLabel={`過ぎた予定、${plan.pastSummary.count}件を開く`}
          style={{
            position: 'absolute',
            left: plan.pastSummary.left,
            top: plan.pastSummary.top,
            width: plan.pastSummary.width,
            height: plan.pastSummary.height,
            justifyContent: 'center',
          }}
        >
          <Text
            numberOfLines={1}
            allowFontScaling={false}
            style={{
              fontFamily: WIDGET_FONT_FAMILY,
              fontSize: 12,
              fontWeight: '500',
              color: colors.primaryText,
            }}
          >
            {`過ぎた予定  ${plan.pastSummary.count}件 ›`}
          </Text>
        </View>
      ) : null}
      <View
        accessibilityLabel="リマインダーを追加"
        style={[
          styles.addHitBox,
          {
            left: plan.addButton.left,
            top: plan.addButton.top,
            width: plan.addButton.width,
            height: plan.addButton.height,
          },
        ]}
      >
        <View
          style={{
            width: 28,
            height: 28,
            borderRadius: 14,
            borderWidth: 1,
            borderColor: colors.addButtonBorder,
            alignItems: 'center',
            justifyContent: 'center',
            overflow: 'hidden',
          }}
        >
          <LinearGradient
            colors={[colors.addButtonGradient.from, colors.addButtonGradient.to]}
            start={{ x: 0.5, y: 0 }}
            end={{ x: 0.5, y: 1 }}
            style={StyleSheet.absoluteFill}
          />
          <Ionicons name="add" size={17} color={colors.addButtonText} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  surface: { position: 'relative', overflow: 'hidden', borderRadius: 28, borderWidth: 1 },
  header: {
    position: 'absolute',
    flexDirection: 'row',
    alignItems: 'center',
  },
  heroRow: {
    position: 'absolute',
    flexDirection: 'row',
    alignItems: 'flex-start',
    overflow: 'hidden',
  },
  row: {
    position: 'absolute',
    flexDirection: 'row',
    alignItems: 'center',
    overflow: 'hidden',
  },
  railSlot: {
    width: 28,
    alignItems: 'flex-start',
    paddingLeft: 6.5,
  },
  timelineDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    borderWidth: 1,
  },
  addHitBox: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyState: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
});
