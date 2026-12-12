import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type TextLayoutEvent,
  type ViewStyle,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import type { Reminder } from '../domain/reminder';
import {
  getReminderBubbleTypography,
  getReminderTitleVisualLength,
  type ReminderBubbleDensity,
} from '../utils/reminderBubbleVisuals';
import {
  formatHomeReminderBubbleDateTime,
  formatReminderBubbleDateTime,
} from '../utils/reminderDateFormat';
import { getReminderDueColor } from '../utils/reminderDueColor';
import { homeVisualTokens, palette } from '../../../constants/colors';
import { ReminderBubbleBurst } from './ReminderBubbleBurst';
import { getBurstSurfaceFrame } from './reminderBubbleBurstMotion';
import { useReminderBubbleBurstMotion } from './useReminderBubbleBurstMotion';
import { makeReminderBubbleIdleMotionConfig } from './reminderBubbleIdleMotion';
import {
  REMINDER_BUBBLE_PRESS_SCALE,
  REMINDER_BUBBLE_PRESS_SPRING,
} from './reminderBubblePressMotion';

export type BubbleDeleteMotionPhase = 'bursting' | 'restoring';

type ReminderBubbleProps = {
  reminder: Reminder;
  index: number;
  size: number;
  width?: number;
  height?: number;
  currentDate: Date;
  compactDateLabel?: boolean;
  density?: ReminderBubbleDensity;
  style?: ViewStyle;
  isSelected?: boolean;
  isRecentlyAdded?: boolean;
  selectionMode?: boolean;
  isMultiSelected?: boolean;
  deleteMotionPhase?: BubbleDeleteMotionPhase;
  deleteMotionDelayMs?: number;
  deleteMotionHapticsEnabled?: boolean;
  idleDisabled?: boolean;
  interactionDisabled?: boolean;
  onPress?: (reminder: Reminder) => void;
  onLongPress?: (reminder: Reminder) => void;
  onDeleteMotionComplete?: (reminderId: string, phase: BubbleDeleteMotionPhase) => void;
  onTitleLayout?: (event: TextLayoutEvent) => void;
};

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);
const REMINDER_BUBBLE_SELECTION_SPRING = {
  damping: 30,
  stiffness: 260,
  mass: 0.9,
  overshootClamping: true,
} as const;
const REMINDER_BUBBLE_NEW_ENTRY_SPRING = {
  damping: 16,
  stiffness: 200,
  mass: 0.85,
} as const;

export const ReminderBubble = memo(function ReminderBubble({
  reminder,
  index,
  size,
  width,
  height,
  currentDate,
  compactDateLabel = false,
  density = 'spacious',
  style,
  isSelected,
  isRecentlyAdded = false,
  selectionMode,
  isMultiSelected,
  deleteMotionPhase,
  deleteMotionDelayMs = 0,
  deleteMotionHapticsEnabled = true,
  idleDisabled,
  interactionDisabled,
  onPress,
  onLongPress,
  onDeleteMotionComplete,
  onTitleLayout,
}: ReminderBubbleProps) {
  const color = getReminderDueColor(reminder.targetAt, currentDate);
  const gradient = color.gradient as [string, string, string];
  const titleVisualLength = getReminderTitleVisualLength(reminder.title);
  const bubbleWidth = width ?? size;
  const bubbleHeight = height ?? size;
  const visualSize = Math.min(bubbleWidth, bubbleHeight);
  const typography = getReminderBubbleTypography(
    bubbleWidth,
    bubbleHeight,
    titleVisualLength,
    density,
  );
  const radius = visualSize / 2;
  const reduceMotion = useReducedMotion();
  const surfaceRef = useRef<View>(null);
  const [surfaceReady, setSurfaceReady] = useState(false);
  const longPressTriggeredRef = useRef(false);
  const idleMotion = useMemo(
    () => makeReminderBubbleIdleMotionConfig(reminder.id, index),
    [index, reminder.id],
  );
  const shouldAnimateNewBubble = Boolean(isRecentlyAdded) && !reduceMotion;
  const hasPlayedNewBubbleEntranceRef = useRef(false);
  const [showNewBubbleHalo, setShowNewBubbleHalo] = useState(shouldAnimateNewBubble);
  const entryOpacity = useSharedValue(shouldAnimateNewBubble ? 0 : 1);
  const entryScaleProgress = useSharedValue(shouldAnimateNewBubble ? 0 : 1);
  const haloProgress = useSharedValue(0);
  const idleProgress = useSharedValue(0);
  const pressProgress = useSharedValue(0);
  const motion = useReminderBubbleBurstMotion({
    reminderId: reminder.id,
    phase: deleteMotionPhase,
    delayMs: deleteMotionDelayMs,
    reduceMotion,
    onMotionComplete: onDeleteMotionComplete,
  });
  const { progress: deleteMotionProgress, membraneMode } = motion;
  const dateLabel = compactDateLabel
    ? formatHomeReminderBubbleDateTime(reminder.targetAt, currentDate, reminder.allDay)
    : formatReminderBubbleDateTime(reminder.targetAt, currentDate, reminder.allDay);
  const surfaceKey = JSON.stringify([
    reminder.title,
    reminder.targetAt,
    bubbleWidth,
    bubbleHeight,
    color,
    typography,
    dateLabel,
  ]);
  const selectionProgress = useSharedValue(0);

  useEffect(() => {
    if (reduceMotion) {
      cancelAnimation(entryOpacity);
      cancelAnimation(entryScaleProgress);
      cancelAnimation(haloProgress);
      entryOpacity.value = 1;
      entryScaleProgress.value = 1;
      haloProgress.value = 0;
      setShowNewBubbleHalo(false);
      return;
    }

    if (!isRecentlyAdded || hasPlayedNewBubbleEntranceRef.current) {
      return;
    }

    hasPlayedNewBubbleEntranceRef.current = true;
    setShowNewBubbleHalo(true);
    entryOpacity.value = 0;
    entryScaleProgress.value = 0;
    haloProgress.value = 0;
    entryOpacity.value = withTiming(1, {
      duration: 220,
      easing: Easing.out(Easing.cubic),
    });
    entryScaleProgress.value = withSpring(1, REMINDER_BUBBLE_NEW_ENTRY_SPRING);
    haloProgress.value = withTiming(1, {
      duration: 620,
      easing: Easing.out(Easing.cubic),
    });
  }, [entryOpacity, entryScaleProgress, haloProgress, isRecentlyAdded, reduceMotion]);

  useEffect(() => {
    return () => {
      cancelAnimation(entryOpacity);
      cancelAnimation(entryScaleProgress);
      cancelAnimation(haloProgress);
    };
  }, [entryOpacity, entryScaleProgress, haloProgress]);

  useEffect(() => {
    cancelAnimation(idleProgress);

    if (deleteMotionPhase) {
      return;
    }

    if (reduceMotion || idleDisabled) {
      idleProgress.value = withTiming(0, {
        duration: 220,
        easing: Easing.out(Easing.cubic),
      });
      return;
    }

    idleProgress.value = 0;
    idleProgress.value = withDelay(
      idleMotion.delay,
      withRepeat(
        withTiming(1, {
          duration: idleMotion.duration,
          easing: Easing.inOut(Easing.quad),
        }),
        -1,
        true,
      ),
    );

    return () => {
      cancelAnimation(idleProgress);
    };
  }, [
    deleteMotionPhase,
    idleDisabled,
    idleMotion.delay,
    idleMotion.duration,
    idleProgress,
    reduceMotion,
  ]);

  useEffect(() => {
    cancelAnimation(selectionProgress);
    selectionProgress.value = reduceMotion
      ? isMultiSelected
        ? 1
        : 0
      : withSpring(isMultiSelected ? 1 : 0, REMINDER_BUBBLE_SELECTION_SPRING);

    return () => cancelAnimation(selectionProgress);
  }, [isMultiSelected, reduceMotion, selectionProgress]);

  useEffect(() => {
    if (!selectionMode) {
      longPressTriggeredRef.current = false;
    }
  }, [selectionMode]);

  const isDisabled = Boolean(deleteMotionPhase) || Boolean(interactionDisabled);

  const handlePressIn = () => {
    if (isDisabled) return;

    pressProgress.value = reduceMotion ? 1 : withSpring(1, REMINDER_BUBBLE_PRESS_SPRING);
  };

  const handlePressOut = () => {
    pressProgress.value = reduceMotion ? 0 : withSpring(0, REMINDER_BUBBLE_PRESS_SPRING);
  };

  const bubbleAnimatedStyle = useAnimatedStyle(() => {
    const idleWeight = deleteMotionPhase ? 0 : 1;
    const entryScale = 0.86 + entryScaleProgress.value * 0.14;
    const entryTranslateY = (1 - entryScaleProgress.value) * 10;
    const pressScale = 1 - pressProgress.value * (1 - REMINDER_BUBBLE_PRESS_SCALE);

    return {
      opacity: entryOpacity.value,
      transform: [
        {
          translateX:
            Math.sin(idleProgress.value * Math.PI * 2) * idleMotion.amplitudeX * idleWeight,
        },
        {
          translateY:
            entryTranslateY +
            Math.cos(idleProgress.value * Math.PI * 2) * idleMotion.amplitudeY * idleWeight,
        },
        {
          rotate: `${Math.sin(idleProgress.value * Math.PI * 2) * idleMotion.rotateDeg * idleWeight}deg`,
        },
        {
          scale: entryScale * pressScale,
        },
      ],
    };
  });

  const newBubbleHaloAnimatedStyle = useAnimatedStyle(() => ({
    opacity: Math.sin(haloProgress.value * Math.PI) * 0.55,
    transform: [{ scale: 0.98 + haloProgress.value * 0.18 }],
  }));

  const bubbleSurfaceAnimatedStyle = useAnimatedStyle(() => {
    if (reduceMotion) {
      return {
        opacity: deleteMotionPhase === 'bursting' ? 0 : 1,
        transform: [{ scale: 1 }],
      };
    }

    if (deleteMotionPhase === 'bursting') {
      const frame = getBurstSurfaceFrame(deleteMotionProgress.value, membraneMode.value === 1);
      return {
        opacity: frame.opacity,
        transform: [{ scaleX: frame.scaleX }, { scaleY: frame.scaleY }],
      };
    }

    if (deleteMotionPhase === 'restoring') {
      const restore = 1 - (1 - deleteMotionProgress.value) ** 3;

      return {
        opacity: restore,
        transform: [{ scale: 0.92 + restore * 0.08 }],
      };
    }

    return {
      opacity: 1,
      transform: [{ scale: 1 }],
    };
  });

  const selectionIndicatorAnimatedStyle = useAnimatedStyle(() => ({
    opacity: 0.72 + selectionProgress.value * 0.28,
    transform: [{ scale: 0.88 + selectionProgress.value * 0.12 }],
  }));

  return (
    <AnimatedPressable
      accessibilityRole={selectionMode ? 'checkbox' : 'button'}
      accessibilityLabel={
        selectionMode
          ? `${reminder.title}を${isMultiSelected ? '選択解除' : '選択'}`
          : `${reminder.title}の詳細を開く`
      }
      accessibilityHint={
        selectionMode
          ? 'タップして選択状態を切り替えます'
          : onLongPress
            ? '長押しで複数選択できます'
            : '詳細を開きます'
      }
      accessibilityState={
        selectionMode
          ? { checked: isMultiSelected, disabled: isDisabled }
          : { disabled: isDisabled }
      }
      disabled={isDisabled}
      onPress={() => {
        if (isDisabled) return;
        if (longPressTriggeredRef.current) {
          longPressTriggeredRef.current = false;
          return;
        }

        onPress?.(reminder);
      }}
      onLongPress={() => {
        if (isDisabled || !onLongPress) return;

        longPressTriggeredRef.current = true;
        onLongPress(reminder);
      }}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      style={[
        styles.bubble,
        {
          width: bubbleWidth,
          height: bubbleHeight,
          borderRadius: radius,
        },
        selectionMode && isMultiSelected && !deleteMotionPhase ? styles.selectionHighlight : null,
        style,
        bubbleAnimatedStyle,
      ]}
    >
      {showNewBubbleHalo && !deleteMotionPhase ? (
        <Animated.View
          testID="reminder-bubble-new-halo"
          pointerEvents="none"
          style={[
            styles.newBubbleHalo,
            {
              borderRadius: radius + 4,
              borderColor: color.border,
            },
            newBubbleHaloAnimatedStyle,
          ]}
        />
      ) : null}
      <Animated.View
        ref={surfaceRef}
        collapsable={false}
        onLayout={() => setSurfaceReady(true)}
        style={[
          styles.bubbleSurface,
          {
            borderRadius: radius,
            paddingVertical: typography.bubblePadding,
            paddingHorizontal: Math.max(6, typography.bubblePadding - 4),
            borderColor: 'rgba(255,255,255,0.78)',
          },
          bubbleSurfaceAnimatedStyle,
        ]}
      >
        <LinearGradient
          colors={['rgba(255,255,255,0.78)', gradient[2], 'rgba(255,255,255,0.08)']}
          locations={[0, 0.52, 1]}
          start={{ x: 0.16, y: 0.08 }}
          end={{ x: 0.86, y: 0.96 }}
          style={[StyleSheet.absoluteFill, { borderRadius: radius }]}
        />
        <LinearGradient
          colors={['rgba(255,255,255,0.3)', 'rgba(255,255,255,0)', 'rgba(39,48,76,0.07)']}
          locations={[0, 0.52, 1]}
          start={{ x: 0.1, y: 0.04 }}
          end={{ x: 0.9, y: 1 }}
          style={[StyleSheet.absoluteFill, { borderRadius: radius }]}
        />
        <View
          style={[
            styles.tintMist,
            {
              borderRadius: radius * 0.72,
              backgroundColor: color.background,
              opacity: homeVisualTokens.bubbleTintMistOpacity,
            },
          ]}
        />
        <View style={[styles.lowerDepth, { borderRadius: radius * 0.76 }]} />
        <View style={[styles.centerGlow, { borderRadius: radius * 0.7 }]} />
        <View style={[styles.outerGlassRing, { borderRadius: radius }]} />
        <View style={[styles.innerGlassRing, { borderRadius: radius - 6 }]} />
        <View style={[styles.leftLightArc, { borderRadius: radius }]} />
        <View
          style={[
            styles.innerColorRim,
            {
              borderRadius: radius - 12,
              borderColor: color.border,
              opacity: homeVisualTokens.bubbleInnerColorRimOpacity,
            },
          ]}
        />
        <View style={[styles.highlightLarge, { borderRadius: visualSize * 0.2 }]} />
        <View style={styles.highlightSmall} />
        <View style={styles.highlightTiny} />
        <View style={styles.topLightArc} />
        <View style={styles.bottomReflection} />
        <View style={styles.textLayer}>
          <Text
            adjustsFontSizeToFit={false}
            ellipsizeMode={typography.titleEllipsizeMode}
            lineBreakStrategyIOS="push-out"
            maxFontSizeMultiplier={typography.titleMaxFontSizeMultiplier}
            minimumFontScale={1}
            numberOfLines={typography.titleLineCount}
            onTextLayout={onTitleLayout}
            textBreakStrategy="balanced"
            style={[
              styles.title,
              {
                fontSize: typography.titleFontSize,
                lineHeight: typography.titleLineHeight,
              },
            ]}
          >
            {reminder.title}
          </Text>
          <View
            style={[
              styles.timePill,
              dateLabel.length >= 11 ? styles.timePillCompact : null,
              density === 'compact' ? styles.timePillCompactDensity : null,
              { marginTop: typography.timeMarginTop },
            ]}
          >
            <Text
              adjustsFontSizeToFit={dateLabel.length >= 11}
              ellipsizeMode={typography.timeEllipsizeMode}
              lineBreakStrategyIOS="push-out"
              maxFontSizeMultiplier={
                dateLabel.length >= 11 ? 1.05 : typography.timeMaxFontSizeMultiplier
              }
              minimumFontScale={dateLabel.length >= 11 ? 0.82 : 1}
              numberOfLines={typography.timeLineCount}
              textBreakStrategy="balanced"
              style={[
                styles.time,
                {
                  color: color.accent,
                  fontSize: dateLabel.length >= 11 ? 10.5 : typography.timeFontSize,
                  lineHeight: (dateLabel.length >= 11 ? 10.5 : typography.timeFontSize) + 4,
                },
              ]}
            >
              {dateLabel}
            </Text>
          </View>
        </View>
      </Animated.View>
      {selectionMode && !deleteMotionPhase ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.selectionIndicator,
            isMultiSelected ? styles.selectionIndicatorSelected : null,
            selectionIndicatorAnimatedStyle,
          ]}
        >
          {isMultiSelected ? <Ionicons name="checkmark" size={17} color={palette.white} /> : null}
        </Animated.View>
      ) : null}
      <ReminderBubbleBurst
        reminderId={reminder.id}
        width={bubbleWidth}
        height={bubbleHeight}
        color={color}
        phase={deleteMotionPhase}
        delayMs={deleteMotionDelayMs}
        hapticsEnabled={deleteMotionHapticsEnabled}
        isSelected={isSelected || isMultiSelected}
        surfaceRef={surfaceRef}
        surfaceKey={surfaceKey}
        surfaceReady={surfaceReady}
        motion={motion}
      />
    </AnimatedPressable>
  );
});

const styles = StyleSheet.create({
  bubble: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
  },
  newBubbleHalo: {
    position: 'absolute',
    top: -4,
    right: -4,
    bottom: -4,
    left: -4,
    borderWidth: 2,
  },
  selectionHighlight: {
    borderWidth: 3,
    borderColor: palette.lavenderDeep,
  },
  selectionIndicator: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: palette.lavenderDeep,
    backgroundColor: 'rgba(255,255,255,0.9)',
    shadowColor: palette.ink,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.16,
    shadowRadius: 8,
    elevation: 3,
  },
  selectionIndicatorSelected: {
    backgroundColor: palette.lavenderDeep,
  },
  bubbleSurface: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.2,
    backgroundColor: 'rgba(255,255,255,0.18)',
    shadowColor: '#9EB9EA',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.1,
    shadowRadius: 22,
    elevation: homeVisualTokens.bubbleSurfaceElevation,
    overflow: 'hidden',
  },
  tintMist: {
    position: 'absolute',
    top: '20%',
    left: '16%',
    width: '68%',
    height: '60%',
  },
  lowerDepth: {
    position: 'absolute',
    right: '-7%',
    bottom: '-6%',
    width: '75%',
    height: '58%',
    backgroundColor: 'rgba(84,91,132,0.07)',
    opacity: 0.44,
  },
  centerGlow: {
    position: 'absolute',
    top: '18%',
    left: '14%',
    width: '72%',
    height: '62%',
    backgroundColor: 'rgba(255,255,255,0.44)',
  },
  outerGlassRing: {
    position: 'absolute',
    top: 2,
    right: 2,
    bottom: 2,
    left: 2,
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.58)',
  },
  innerGlassRing: {
    position: 'absolute',
    top: 6,
    right: 6,
    bottom: 6,
    left: 6,
    borderWidth: 0.9,
    borderColor: 'rgba(255,255,255,0.26)',
  },
  leftLightArc: {
    position: 'absolute',
    top: 6,
    left: 7,
    width: '78%',
    height: '76%',
    borderTopWidth: 2.5,
    borderLeftWidth: 2,
    borderColor: 'rgba(255,255,255,0.68)',
    opacity: 0.78,
    transform: [{ rotate: '-16deg' }],
  },
  innerColorRim: {
    position: 'absolute',
    top: 11,
    right: 10,
    bottom: 10,
    left: 11,
    borderRightWidth: 2.2,
    borderBottomWidth: 1.4,
  },
  highlightLarge: {
    position: 'absolute',
    top: '9%',
    left: '17%',
    width: '32%',
    height: '15%',
    backgroundColor: 'rgba(255,255,255,0.68)',
    opacity: 0.76,
    transform: [{ rotate: '-28deg' }],
  },
  highlightSmall: {
    position: 'absolute',
    top: '12%',
    left: '55%',
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: 'rgba(255,255,255,0.62)',
  },
  highlightTiny: {
    position: 'absolute',
    top: '24%',
    left: '63%',
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: 'rgba(255,255,255,0.52)',
  },
  topLightArc: {
    position: 'absolute',
    top: 10,
    left: '19%',
    width: '62%',
    height: '27%',
    borderTopWidth: 2,
    borderColor: 'rgba(255,255,255,0.48)',
    borderRadius: 999,
    opacity: 0.78,
    transform: [{ rotate: '-10deg' }],
  },
  bottomReflection: {
    position: 'absolute',
    bottom: '14%',
    left: '24%',
    width: '52%',
    height: '18%',
    borderBottomWidth: 1,
    borderColor: 'rgba(255,255,255,0.22)',
    borderRadius: 999,
    opacity: 0.72,
  },
  textLayer: {
    position: 'relative',
    zIndex: 2,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    maxWidth: '100%',
    flexShrink: 1,
    color: palette.ink,
    textAlign: 'center',
    fontWeight: '700',
    includeFontPadding: false,
  },
  timePill: {
    maxWidth: '100%',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.78)',
    borderWidth: 0.75,
    borderColor: 'rgba(255,255,255,0.92)',
  },
  timePillCompact: {
    paddingHorizontal: 4,
  },
  timePillCompactDensity: {
    paddingHorizontal: 0,
    borderWidth: 0,
    backgroundColor: 'transparent',
  },
  time: {
    maxWidth: '100%',
    flexShrink: 1,
    color: palette.ink,
    textAlign: 'center',
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    includeFontPadding: false,
  },
});
