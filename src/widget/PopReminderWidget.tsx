import {
  FlexWidget,
  ImageWidget,
  OverlapWidget,
  SvgWidget,
  TextWidget,
  type ColorProp,
} from 'react-native-android-widget';

import type { AppTheme } from '../constants/colors';
import { formatReminderBubbleDateTime } from '../features/reminders/utils/reminderDateFormat';
import {
  getWidgetTheme,
  WIDGET_READING_SWEEP_STOPS,
  WIDGET_READING_SWEEP_VECTOR,
  type WidgetThemeTokens,
} from './widgetColors';
import type { WidgetReminder } from './widgetReminderSnapshot';
import {
  getWidgetLayoutPlan,
  type WidgetDisplayMode,
  type WidgetRect,
  type WidgetReminderLayout,
} from './widgetBubbleLayout';
import {
  getWidgetTypography,
  WIDGET_DEFAULT_HEIGHT,
  WIDGET_DEFAULT_WIDTH,
  WIDGET_FONT_FAMILY,
  WIDGET_GLASS_BUBBLE,
} from './widgetVisuals';

type PopReminderWidgetProps = {
  reminders: WidgetReminder[];
  pastReminderCount?: number;
  theme?: AppTheme;
  widgetWidth?: number;
  widgetHeight?: number;
};

// Existing installed widgets can still dispatch this action until their next refresh.
export const WIDGET_DELETE_REMINDER_ACTION = 'DELETE_REMINDER';

function makeWidgetGlassTimelineSvg(
  width: number,
  height: number,
  theme: WidgetThemeTokens,
  axisX: number,
  heroNodeY: number | null,
  queueNodeYs: number[],
) {
  const w = Math.max(48, Math.round(width));
  const h = Math.max(48, Math.round(height));
  const mistRgb = theme.readingMist.slice(0, 7);
  const mistAlpha = Number.parseInt(theme.readingMist.slice(7, 9), 16) / 255;

  const railStartY = heroNodeY !== null ? Math.round(heroNodeY + 13) : null;
  const railEndY = queueNodeYs.length > 0 ? Math.round(queueNodeYs[queueNodeYs.length - 1]) : null;
  const timelineRail =
    railStartY !== null && railEndY !== null && railEndY > railStartY
      ? `<rect x="${(axisX - 0.65).toFixed(2)}" y="${railStartY}" width="1.3" height="${railEndY - railStartY}" rx="0.65" fill="url(#axisGrad)"/>`
      : '';
  const queueDots = queueNodeYs
    .map(
      (y) =>
        `<circle cx="${axisX}" cy="${Math.round(y)}" r="3.4" fill="${mistRgb}" fill-opacity="0.92" stroke="${theme.heroTimeText}" stroke-opacity="0.48" stroke-width="1.15"/>`,
    )
    .join('');

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">`,
    '<defs>',
    '<linearGradient id="rimStroke" x1="0%" y1="0%" x2="100%" y2="100%">',
    `<stop offset="0%" stop-color="${theme.glassRimHighlight}" stop-opacity="0.95"/>`,
    `<stop offset="24%" stop-color="${theme.glassRimHighlight}" stop-opacity="0.28"/>`,
    `<stop offset="60%" stop-color="${theme.glassRimTint}" stop-opacity="0.40"/>`,
    `<stop offset="100%" stop-color="${theme.glassRimHighlight}" stop-opacity="0.78"/>`,
    '</linearGradient>',
    '<linearGradient id="topGleam" x1="0%" y1="0%" x2="0%" y2="100%">',
    '<stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.48"/>',
    '<stop offset="40%" stop-color="#FFFFFF" stop-opacity="0.10"/>',
    '<stop offset="100%" stop-color="#FFFFFF" stop-opacity="0"/>',
    '</linearGradient>',
    `<linearGradient id="readingSweep" x1="${Math.round(WIDGET_READING_SWEEP_VECTOR.x1 * 100)}%" y1="${Math.round(WIDGET_READING_SWEEP_VECTOR.y1 * 100)}%" x2="${Math.round(WIDGET_READING_SWEEP_VECTOR.x2 * 100)}%" y2="${Math.round(WIDGET_READING_SWEEP_VECTOR.y2 * 100)}%">`,
    ...WIDGET_READING_SWEEP_STOPS.map(
      ([offset, factor]) =>
        `<stop offset="${Math.round(offset * 100)}%" stop-color="${mistRgb}" stop-opacity="${(mistAlpha * factor).toFixed(2)}"/>`,
    ),
    '</linearGradient>',
    '<radialGradient id="tintTL" cx="10%" cy="10%" r="54%">',
    `<stop offset="0%" stop-color="${theme.ambientPrimary}" stop-opacity="0.30"/>`,
    `<stop offset="100%" stop-color="${theme.ambientPrimary}" stop-opacity="0"/>`,
    '</radialGradient>',
    '<radialGradient id="tintBR" cx="92%" cy="90%" r="58%">',
    `<stop offset="0%" stop-color="${theme.ambientSecondary}" stop-opacity="0.26"/>`,
    `<stop offset="100%" stop-color="${theme.ambientSecondary}" stop-opacity="0"/>`,
    '</radialGradient>',
    '<linearGradient id="axisGrad" x1="0%" y1="0%" x2="0%" y2="100%">',
    `<stop offset="0%" stop-color="${theme.heroTimeText}" stop-opacity="0.58"/>`,
    `<stop offset="55%" stop-color="${theme.secondaryText}" stop-opacity="0.34"/>`,
    `<stop offset="100%" stop-color="${theme.secondaryText}" stop-opacity="0.18"/>`,
    '</linearGradient>',
    '</defs>',
    `<rect x="0.75" y="0.75" width="${w - 1.5}" height="${h - 1.5}" rx="27.25" ry="27.25" fill="url(#tintTL)"/>`,
    `<rect x="0.75" y="0.75" width="${w - 1.5}" height="${h - 1.5}" rx="27.25" ry="27.25" fill="url(#tintBR)"/>`,
    `<rect x="0.75" y="0.75" width="${w - 1.5}" height="${h - 1.5}" rx="27.25" ry="27.25" fill="url(#readingSweep)"/>`,
    `<rect x="1" y="1" width="${w - 2}" height="${Math.round(h * 0.14)}" rx="27" ry="27" fill="url(#topGleam)"/>`,
    timelineRail,
    queueDots,
    `<rect x="0.75" y="0.75" width="${w - 1.5}" height="${h - 1.5}" rx="27.25" ry="27.25" fill="none" stroke="url(#rimStroke)" stroke-width="1.15"/>`,
    '</svg>',
  ].join('');
}

function widgetGradient(gradient: {
  from: string;
  to: string;
  orientation: 'TL_BR' | 'TOP_BOTTOM';
}) {
  return {
    from: gradient.from as ColorProp,
    to: gradient.to as ColorProp,
    orientation: gradient.orientation,
  };
}

function WidgetHeader({
  layout,
  mode,
  theme,
}: {
  layout: WidgetRect;
  mode: WidgetDisplayMode;
  theme: WidgetThemeTokens;
}) {
  const typography = getWidgetTypography(mode);
  return (
    <FlexWidget
      style={{
        width: layout.width,
        height: layout.height,
        marginTop: layout.top,
        marginLeft: layout.left,
        flexDirection: 'row',
        alignItems: 'center',
      }}
    >
      <ImageWidget
        image={WIDGET_GLASS_BUBBLE}
        imageWidth={18}
        imageHeight={18}
        style={{ width: 18, height: 18, marginRight: 7 }}
      />
      <TextWidget
        text="ふわっと。"
        style={{
          fontFamily: WIDGET_FONT_FAMILY,
          fontSize: typography.headerFontSize,
          fontWeight: '500',
          color: theme.secondaryText as ColorProp,
        }}
        maxLines={1}
        allowFontScaling={false}
      />
    </FlexWidget>
  );
}

function ReminderRow({
  reminder,
  layout,
  mode,
  theme,
  highlighted,
}: {
  reminder: WidgetReminder;
  layout: WidgetReminderLayout;
  mode: WidgetDisplayMode;
  theme: WidgetThemeTokens;
  highlighted: boolean;
}) {
  const typography = getWidgetTypography(mode);
  const timeText = formatReminderBubbleDateTime(reminder.targetAt, new Date(), reminder.allDay);
  const railColumnWidth = 28;
  if (!highlighted) {
    return (
      <FlexWidget
        style={{
          width: layout.width,
          height: layout.height,
          marginTop: layout.top,
          marginLeft: layout.left,
          flexDirection: 'row',
          alignItems: 'center',
        }}
        clickAction="OPEN_URI"
        clickActionData={{
          uri: `popreminder://?action=view&id=${encodeURIComponent(reminder.id)}`,
        }}
        accessibilityLabel={`${reminder.title}、${timeText}、詳細を開く`}
      >
        <FlexWidget style={{ width: railColumnWidth, height: layout.height }} />
        <FlexWidget style={{ flex: 1, justifyContent: 'center' }}>
          <TextWidget
            text={timeText}
            style={{
              width: 'match_parent',
              fontFamily: WIDGET_FONT_FAMILY,
              fontSize: 11.5,
              fontWeight: '500',
              color: theme.secondaryText as ColorProp,
            }}
            maxLines={1}
            truncate="END"
            allowFontScaling={false}
          />
          <TextWidget
            text={reminder.title}
            style={{
              width: 'match_parent',
              marginTop: 1,
              fontFamily: WIDGET_FONT_FAMILY,
              fontSize: typography.queueTitleFontSize,
              fontWeight: '500',
              color: theme.primaryText as ColorProp,
            }}
            maxLines={1}
            truncate="END"
            allowFontScaling={false}
          />
        </FlexWidget>
      </FlexWidget>
    );
  }
  return (
    <FlexWidget
      style={{
        width: layout.width,
        height: layout.height,
        marginTop: layout.top,
        marginLeft: layout.left,
        flexDirection: 'row',
        alignItems: 'flex-start',
      }}
      clickAction="OPEN_URI"
      clickActionData={{ uri: `popreminder://?action=view&id=${encodeURIComponent(reminder.id)}` }}
      accessibilityLabel={`${reminder.title}、${timeText}、詳細を開く`}
    >
      <FlexWidget
        style={{
          width: railColumnWidth,
          paddingTop: 2,
          alignItems: 'flex-start',
        }}
      >
        <ImageWidget
          image={WIDGET_GLASS_BUBBLE}
          imageWidth={typography.bubbleSize}
          imageHeight={typography.bubbleSize}
          style={{ width: typography.bubbleSize, height: typography.bubbleSize }}
        />
      </FlexWidget>
      <FlexWidget style={{ flex: 1, justifyContent: 'flex-start' }}>
        <TextWidget
          text={timeText}
          style={{
            width: 'match_parent',
            fontFamily: WIDGET_FONT_FAMILY,
            fontSize: typography.timeFontSize,
            fontWeight: '600',
            color: theme.heroTimeText as ColorProp,
          }}
          truncate="END"
          maxLines={1}
          allowFontScaling={false}
        />
        <TextWidget
          text={reminder.title}
          style={{
            width: 'match_parent',
            marginTop: 4,
            fontFamily: WIDGET_FONT_FAMILY,
            fontSize: mode === 'compact' ? 19 : 22,
            fontWeight: '600',
            color: theme.primaryText as ColorProp,
          }}
          truncate="END"
          maxLines={typography.titleLines}
          allowFontScaling={false}
        />
      </FlexWidget>
    </FlexWidget>
  );
}

function EmptyState({ bounds, theme }: { bounds: WidgetRect; theme: WidgetThemeTokens }) {
  return (
    <FlexWidget
      style={{
        width: bounds.width,
        height: bounds.height,
        marginTop: bounds.top,
        marginLeft: bounds.left,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <TextWidget
        text="これからの予定はありません"
        style={{
          fontFamily: WIDGET_FONT_FAMILY,
          fontSize: 14,
          fontWeight: '500',
          color: theme.primaryText as ColorProp,
          textAlign: 'center',
        }}
        maxLines={2}
        allowFontScaling={false}
      />
    </FlexWidget>
  );
}

function AddReminderButton({ layout, theme }: { layout: WidgetRect; theme: WidgetThemeTokens }) {
  const circleSize = 28;
  const iconSize = 17;
  return (
    <FlexWidget
      style={{
        width: layout.width,
        height: layout.height,
        marginTop: layout.top,
        marginLeft: layout.left,
        alignItems: 'center',
        justifyContent: 'center',
      }}
      clickAction="OPEN_URI"
      clickActionData={{ uri: 'popreminder://?action=add' }}
      accessibilityLabel="リマインダーを追加"
    >
      <FlexWidget
        style={{
          width: circleSize,
          height: circleSize,
          borderRadius: circleSize / 2,
          borderWidth: 1,
          borderColor: theme.addButtonBorder as ColorProp,
          backgroundGradient: widgetGradient(theme.addButtonGradient),
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <SvgWidget
          svg={`<svg xmlns="http://www.w3.org/2000/svg" width="${iconSize}" height="${iconSize}" viewBox="0 0 20 20"><path d="M10 4v12M4 10h12" fill="none" stroke="${theme.addButtonText}" stroke-width="1.7" stroke-linecap="round"/></svg>`}
          style={{ width: iconSize, height: iconSize }}
        />
      </FlexWidget>
    </FlexWidget>
  );
}

export function PopReminderWidget({
  reminders,
  pastReminderCount,
  theme = 'lavender',
  widgetWidth = WIDGET_DEFAULT_WIDTH,
  widgetHeight = WIDGET_DEFAULT_HEIGHT,
}: PopReminderWidgetProps) {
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
  const heroNodeY = plan.hero ? plan.hero.top + 2 + typography.bubbleSize / 2 : null;
  const queueNodeYs = plan.queueRows.map((row) => row.top + row.height / 2);
  return (
    <OverlapWidget
      style={{
        width: 'match_parent',
        height: 'match_parent',
        borderRadius: 28,
        backgroundGradient: widgetGradient(colors.surfaceGradient),
        overflow: 'hidden',
      }}
    >
      <SvgWidget
        svg={makeWidgetGlassTimelineSvg(
          widgetWidth,
          widgetHeight,
          colors,
          axisX,
          heroNodeY,
          queueNodeYs,
        )}
        style={{ width: 'match_parent', height: 'match_parent' }}
      />
      {!plan.hero ? <WidgetHeader layout={plan.header} mode={plan.mode} theme={colors} /> : null}
      {rows.map((layout, index) => {
        const reminder = remindersById.get(layout.reminderId);
        return reminder ? (
          <ReminderRow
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
        <FlexWidget
          style={{
            width: plan.allDaySummary.width - 28,
            height: plan.allDaySummary.height,
            marginTop: plan.allDaySummary.top,
            marginLeft: plan.allDaySummary.left + 28,
            justifyContent: 'center',
          }}
        >
          <TextWidget
            text={plan.allDaySummary.text}
            accessibilityLabel={plan.allDaySummary.text}
            style={{
              width: 'match_parent',
              fontFamily: WIDGET_FONT_FAMILY,
              fontSize: typography.queueTimeFontSize,
              color: colors.secondaryText as ColorProp,
            }}
            maxLines={1}
            truncate="END"
            allowFontScaling={false}
          />
        </FlexWidget>
      ) : null}
      {!plan.hero ? <EmptyState bounds={plan.queueBounds} theme={colors} /> : null}
      {plan.pastSummary ? (
        <FlexWidget
          style={{
            width: plan.pastSummary.width,
            height: plan.pastSummary.height,
            marginTop: plan.pastSummary.top,
            marginLeft: plan.pastSummary.left,
            justifyContent: 'center',
          }}
          clickAction="OPEN_URI"
          clickActionData={{ uri: 'popreminder://?action=past' }}
          accessibilityLabel={`過ぎた予定、${plan.pastSummary.count}件を開く`}
        >
          <TextWidget
            text={`過ぎた予定  ${plan.pastSummary.count}件 ›`}
            style={{
              fontFamily: WIDGET_FONT_FAMILY,
              fontSize: 12,
              fontWeight: '500',
              color: colors.primaryText as ColorProp,
            }}
            maxLines={1}
            truncate="END"
            allowFontScaling={false}
          />
        </FlexWidget>
      ) : null}
      <AddReminderButton layout={plan.addButton} theme={colors} />
    </OverlapWidget>
  );
}
