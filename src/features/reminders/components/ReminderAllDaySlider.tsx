import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';

import { appThemes, palette, type AppTheme } from '../../../constants/colors';

type ReminderAllDaySliderProps = {
  allDay: boolean;
  dateLabel: string;
  time: string;
  allDayNotifyTime: string;
  disabled: boolean;
  reduceMotion: boolean;
  theme?: AppTheme;
  onChange: (allDay: boolean) => void;
};

const THUMB_SIZE = 44;
const TRACK_INSET = 4;
const EDGE_TOLERANCE = 4;
const AUTO_COMPLETE_DISTANCE = 24;
const TAP_MOVE_TOLERANCE = 8;
const TAP_DURATION_LIMIT_MS = 250;
const SNAP_SPRING = { damping: 19, stiffness: 280, mass: 0.75, overshootClamping: false };
const SURFACE_SPRING = { damping: 20, stiffness: 340, mass: 0.55 };

function withAlpha(hexColor: string, alpha: number) {
  const red = Number.parseInt(hexColor.slice(1, 3), 16);
  const green = Number.parseInt(hexColor.slice(3, 5), 16);
  const blue = Number.parseInt(hexColor.slice(5, 7), 16);
  return `rgba(${red}, ${green}, ${blue}, ${alpha})`;
}

export function ReminderAllDaySlider({
  allDay,
  dateLabel,
  time,
  allDayNotifyTime,
  disabled,
  reduceMotion,
  theme = 'lavender',
  onChange,
}: ReminderAllDaySliderProps) {
  const themeColors = appThemes[theme];
  const [trackWidth, setTrackWidth] = useState(0);
  const travel = Math.max(0, trackWidth - THUMB_SIZE - TRACK_INSET * 2);
  const position = useSharedValue(0);
  const stretch = useSharedValue(0);
  const dragOrigin = useSharedValue(0);
  const tapStartedOnThumb = useSharedValue(false);
  const dragging = useSharedValue(false);
  const committed = useSharedValue(false);
  const currentAllDay = useSharedValue(allDay);
  const originAllDay = useSharedValue(allDay);
  const currentProps = useRef({ allDay, disabled, onChange });
  currentProps.current = { allDay, disabled, onChange };

  const commit = useCallback((nextAllDay: boolean) => {
    const current = currentProps.current;
    if (current.disabled || current.allDay === nextAllDay) return;
    // Guard duplicate accessibility events before the controlled value renders.
    current.allDay = nextAllDay;
    current.onChange(nextAllDay);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
  }, []);

  useEffect(() => {
    if (currentAllDay.value !== allDay || disabled || !dragging.value) {
      cancelAnimation(stretch);
      stretch.value = 0;
    }
    currentAllDay.value = allDay;
    if (!dragging.value || disabled) {
      cancelAnimation(position);
      position.value = allDay ? travel : 0;
      dragging.value = false;
    }
  }, [allDay, disabled, travel, currentAllDay, dragging, position, stretch]);

  useEffect(() => {
    if (!reduceMotion) return;
    cancelAnimation(stretch);
    stretch.value = 0;
  }, [reduceMotion, stretch]);

  const pan = Gesture.Pan()
    .enabled(!disabled && travel > EDGE_TOLERANCE)
    // Claim this control before the parent sheet pan, including diagonal drags.
    .minDistance(0)
    .onStart(() => {
      cancelAnimation(position);
      cancelAnimation(stretch);
      stretch.value = reduceMotion ? 0 : withSpring(1, SURFACE_SPRING);
      dragOrigin.value = position.value;
      originAllDay.value = currentAllDay.value;
      committed.value = false;
      dragging.value = true;
    })
    .onUpdate((event) => {
      if (disabled || !dragging.value || committed.value) return;
      const nextPosition = Math.max(0, Math.min(travel, dragOrigin.value + event.translationX));
      position.value = nextPosition;
      const reachedThreshold = originAllDay.value
        ? event.translationX <= -AUTO_COMPLETE_DISTANCE
        : event.translationX >= AUTO_COMPLETE_DISTANCE;
      if (!reachedThreshold) return;

      committed.value = true;
      currentAllDay.value = !originAllDay.value;
      stretch.value = reduceMotion ? 0 : withSpring(0, SURFACE_SPRING);
      const target = currentAllDay.value ? travel : 0;
      position.value = reduceMotion ? target : withSpring(target, SNAP_SPRING);
      runOnJS(commit)(currentAllDay.value);
    })
    .onFinalize(() => {
      if (!dragging.value) return;
      dragging.value = false;
      if (!committed.value) {
        stretch.value = reduceMotion ? 0 : withSpring(0, SURFACE_SPRING);
      }
      const target = currentAllDay.value ? travel : 0;
      position.value = reduceMotion ? target : withSpring(target, SNAP_SPRING);
    });

  const tap = Gesture.Tap()
    .enabled(!disabled && travel > EDGE_TOLERANCE)
    .maxDuration(TAP_DURATION_LIMIT_MS)
    .maxDistance(TAP_MOVE_TOLERANCE)
    .onBegin((event) => {
      tapStartedOnThumb.value =
        event.x >= TRACK_INSET + position.value &&
        event.x <= TRACK_INSET + position.value + THUMB_SIZE &&
        event.y >= TRACK_INSET &&
        event.y <= TRACK_INSET + THUMB_SIZE;
      committed.value = false;
    })
    .onEnd((_event, success) => {
      if (!success || !tapStartedOnThumb.value || disabled) return;
      committed.value = true;
      currentAllDay.value = !currentAllDay.value;
      const target = currentAllDay.value ? travel : 0;
      position.value = reduceMotion ? target : withSpring(target, SNAP_SPRING);
      runOnJS(commit)(currentAllDay.value);
    });

  const gesture = Gesture.Simultaneous(pan, tap);

  const thumbStyle = useAnimatedStyle(() => ({ transform: [{ translateX: position.value }] }));
  const surfaceStyle = useAnimatedStyle(() => ({
    transform: [{ scaleX: 1 + stretch.value * 0.055 }, { scaleY: 1 - stretch.value * 0.025 }],
  }));
  const previewStyle = useAnimatedStyle(() => ({
    // Clear the text before the thumb enters it; reveal the new preview at the end.
    opacity: Math.max(0, 1 - Math.abs(position.value - (allDay ? travel : 0)) / 8),
  }));

  return (
    <View
      accessible
      accessibilityRole="switch"
      accessibilityLabel={`${dateLabel} ${allDay ? `終日・${allDayNotifyTime}にお知らせ` : time}`}
      accessibilityState={{ checked: allDay, disabled }}
      accessibilityHint={allDay ? '時間指定に戻します' : '終日に切り替えます'}
      accessibilityActions={[{ name: 'activate', label: allDay ? '時間指定に戻す' : '終日にする' }]}
      onAccessibilityAction={(event) => {
        if (event.nativeEvent.actionName === 'activate') commit(!allDay);
      }}
      onAccessibilityTap={() => commit(!allDay)}
      style={[
        styles.container,
        {
          backgroundColor: withAlpha(themeColors.accentSoft, 0.28),
          borderColor: withAlpha(themeColors.accent, 0.14),
        },
        disabled ? styles.disabled : null,
      ]}
    >
      <GestureDetector gesture={gesture}>
        <View
          testID="all-day-slider-track"
          onLayout={(event) => setTrackWidth(event.nativeEvent.layout.width)}
          style={styles.track}
        >
          <View pointerEvents="none" testID="all-day-slider-rail" style={styles.rail}>
            <View
              testID="all-day-slider-rail-left"
              style={[
                styles.railSegment,
                styles.railLeft,
                allDay ? styles.railLeftAllDay : null,
                { backgroundColor: withAlpha(themeColors.accent, 0.1) },
              ]}
            />
            <View
              testID="all-day-slider-rail-right"
              style={[
                styles.railSegment,
                styles.railRight,
                { backgroundColor: withAlpha(themeColors.accent, 0.1) },
              ]}
            />
          </View>
          <Animated.View
            pointerEvents="none"
            style={[
              styles.summary,
              allDay ? styles.summaryAllDay : styles.summaryTimed,
              previewStyle,
            ]}
          >
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.82}
              maxFontSizeMultiplier={1.3}
              style={styles.date}
            >
              {dateLabel}
            </Text>
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.82}
              maxFontSizeMultiplier={1.3}
              style={styles.time}
            >
              {allDay ? `終日 · ${allDayNotifyTime}にお知らせ` : time}
            </Text>
          </Animated.View>
          <Animated.View
            testID="all-day-slider-thumb"
            accessible={false}
            style={[styles.thumb, thumbStyle]}
          >
            <Animated.View
              testID="all-day-slider-surface"
              pointerEvents="none"
              accessible={false}
              style={[
                styles.surface,
                {
                  borderColor: withAlpha(themeColors.accent, 0.32),
                  shadowColor: themeColors.accent,
                },
                surfaceStyle,
              ]}
            >
              <LinearGradient
                colors={[
                  'rgba(255,255,255,0.38)',
                  withAlpha(themeColors.accentSoft, 0.18),
                  withAlpha(themeColors.accent, 0.06),
                ]}
                locations={[0, 0.55, 1]}
                start={{ x: 0.16, y: 0.08 }}
                end={{ x: 0.86, y: 0.96 }}
                style={styles.waterFill}
              />
              <LinearGradient
                pointerEvents="none"
                colors={[withAlpha(themeColors.accent, 0), withAlpha(themeColors.accent, 0.14)]}
                start={{ x: 0.5, y: 0 }}
                end={{ x: 0.5, y: 1 }}
                style={styles.waterGathering}
              />
              <View
                style={[
                  styles.waterRim,
                  {
                    borderColor: withAlpha(themeColors.accent, 0.2),
                    borderBottomColor: withAlpha(themeColors.accent, 0.26),
                    borderRightColor: withAlpha(themeColors.accent, 0.3),
                  },
                ]}
              />
              <View style={styles.waterHighlight} />
              <View
                style={[
                  styles.waterReflection,
                  { backgroundColor: withAlpha(themeColors.accent, 0.14) },
                ]}
              />
            </Animated.View>
            <Text
              testID="all-day-slider-thumb-label"
              maxFontSizeMultiplier={1.3}
              style={[styles.thumbLabel, { color: themeColors.accent }]}
            >
              {allDay ? '時刻' : '終日'}
            </Text>
            <Text
              maxFontSizeMultiplier={1.3}
              style={[styles.thumbArrow, { color: themeColors.accent }]}
            >
              {allDay ? '←' : '→'}
            </Text>
          </Animated.View>
        </View>
      </GestureDetector>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    minWidth: 0,
    borderRadius: 999,
    overflow: 'hidden',
    backgroundColor: 'rgba(237,230,255,0.72)',
    borderWidth: 1,
    borderColor: 'rgba(168,145,245,0.28)',
  },
  disabled: { opacity: 0.5 },
  summary: { paddingVertical: 4, alignItems: 'center' },
  summaryTimed: { paddingLeft: THUMB_SIZE + TRACK_INSET * 2 + 4, paddingRight: 10 },
  summaryAllDay: { paddingLeft: 10, paddingRight: THUMB_SIZE + TRACK_INSET * 2 + 4 },
  date: {
    color: palette.inkSecondary,
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '500',
    includeFontPadding: false,
    textAlign: 'center',
  },
  time: {
    marginTop: 0,
    color: palette.ink,
    fontSize: 13,
    lineHeight: 17,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
    includeFontPadding: false,
    textAlign: 'center',
  },
  track: { minHeight: THUMB_SIZE + TRACK_INSET * 2, overflow: 'hidden', justifyContent: 'center' },
  rail: {
    position: 'absolute',
    top: 24,
    left: TRACK_INSET,
    right: TRACK_INSET,
    height: 4,
  },
  railSegment: {
    position: 'absolute',
    top: 0,
    width: '26%',
    height: 4,
    borderRadius: 999,
  },
  railLeft: { left: 0 },
  railLeftAllDay: { width: '5%' },
  railRight: { right: 0 },
  thumbLabel: {
    fontSize: 11,
    lineHeight: 13,
    fontWeight: '600',
    includeFontPadding: false,
    textAlign: 'center',
  },
  thumbArrow: {
    marginTop: 1,
    fontSize: 12,
    lineHeight: 13,
    fontWeight: '600',
    includeFontPadding: false,
    textAlign: 'center',
  },
  thumb: {
    position: 'absolute',
    left: TRACK_INSET,
    width: THUMB_SIZE,
    height: THUMB_SIZE,
    borderRadius: THUMB_SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  surface: {
    ...StyleSheet.absoluteFillObject,
    borderRadius: THUMB_SIZE / 2,
    backgroundColor: 'rgba(255,255,255,0.14)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.82)',
    shadowColor: palette.lavenderDeep,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.22,
    shadowRadius: 4,
    elevation: 2,
  },
  waterFill: { ...StyleSheet.absoluteFillObject, borderRadius: THUMB_SIZE / 2 },
  waterGathering: {
    position: 'absolute',
    left: 5,
    right: 5,
    bottom: 2,
    height: 14,
    borderRadius: 10,
  },
  waterRim: {
    ...StyleSheet.absoluteFillObject,
    margin: 1,
    borderRadius: THUMB_SIZE / 2,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.46)',
    borderTopColor: 'rgba(255,255,255,0.92)',
    borderLeftColor: 'rgba(255,255,255,0.74)',
  },
  waterHighlight: {
    position: 'absolute',
    top: 4,
    left: 6,
    width: 14,
    height: 5,
    borderRadius: 7,
    backgroundColor: 'rgba(255,255,255,0.9)',
    transform: [{ rotate: '-28deg' }],
  },
  waterReflection: {
    position: 'absolute',
    bottom: 3,
    right: 7,
    width: 20,
    height: 3,
    borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.72)',
    transform: [{ rotate: '-18deg' }],
  },
});
