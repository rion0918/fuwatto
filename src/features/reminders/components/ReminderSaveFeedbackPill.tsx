import { useEffect } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, Text, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import { palette } from '../../../constants/colors';

type ReminderSaveFeedbackPillProps = {
  visible: boolean;
  feedbackKey: number;
  message?: string;
  placement?: 'overlay' | 'inline';
};

const PILL_ENTRANCE_SPRING = {
  damping: 20,
  stiffness: 260,
  mass: 0.75,
} as const;

export function ReminderSaveFeedbackPill({
  visible,
  feedbackKey,
  message = '追加しました',
  placement = 'overlay',
}: ReminderSaveFeedbackPillProps) {
  const reduceMotion = useReducedMotion();
  const opacity = useSharedValue(reduceMotion ? 1 : 0);
  const translateY = useSharedValue(reduceMotion ? 0 : 6);
  const scale = useSharedValue(reduceMotion ? 1 : 0.96);

  useEffect(() => {
    cancelAnimation(opacity);
    cancelAnimation(translateY);
    cancelAnimation(scale);

    if (!visible) {
      return;
    }

    if (reduceMotion) {
      opacity.value = 1;
      translateY.value = 0;
      scale.value = 1;
      return;
    }

    opacity.value = 0;
    translateY.value = 6;
    scale.value = 0.96;

    opacity.value = withTiming(1, {
      duration: 180,
      easing: Easing.out(Easing.cubic),
    });
    translateY.value = withTiming(0, {
      duration: 200,
      easing: Easing.out(Easing.cubic),
    });
    scale.value = withSpring(1, PILL_ENTRANCE_SPRING);

    return () => {
      cancelAnimation(opacity);
      cancelAnimation(translateY);
      cancelAnimation(scale);
    };
  }, [feedbackKey, opacity, reduceMotion, scale, translateY, visible]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateY: translateY.value }, { scale: scale.value }],
  }));

  if (!visible) {
    return null;
  }

  return (
    <View
      pointerEvents="none"
      style={placement === 'inline' ? styles.inlineContainer : styles.container}
    >
      <Animated.View
        testID="reminder-save-feedback-pill"
        pointerEvents="none"
        accessible
        accessibilityRole="text"
        accessibilityLabel={message}
        accessibilityLiveRegion="polite"
        style={[styles.pill, animatedStyle]}
      >
        <Ionicons name="checkmark-circle" size={16} color={palette.mintDeep} />
        <Text numberOfLines={1} style={styles.text}>
          {message}
        </Text>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    top: 2,
    left: 16,
    right: 16,
    alignItems: 'center',
    zIndex: 10,
  },
  inlineContainer: {
    alignItems: 'center',
    marginBottom: 8,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: 'rgba(255, 255, 255, 0.96)',
    borderWidth: 1,
    borderColor: 'rgba(18, 134, 106, 0.24)',
    shadowColor: palette.ink,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 10,
    elevation: 3,
  },
  text: {
    color: palette.ink,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
  },
});
