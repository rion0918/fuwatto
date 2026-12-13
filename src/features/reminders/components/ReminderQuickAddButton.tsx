import { useEffect, type ComponentProps } from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';

import { appThemes, type AppTheme } from '../../../constants/colors';

type ReminderQuickAddButtonProps = {
  label: string;
  icon?: ComponentProps<typeof Ionicons>['name'];
  onPress: () => void;
  disabled?: boolean;
  reduceMotion?: boolean;
  theme?: AppTheme;
  style?: StyleProp<ViewStyle>;
};

const PRESS_SPRING = { damping: 17, stiffness: 360, mass: 0.5, overshootClamping: false };

function withAlpha(hexColor: string, alpha: number) {
  const red = Number.parseInt(hexColor.slice(1, 3), 16);
  const green = Number.parseInt(hexColor.slice(3, 5), 16);
  const blue = Number.parseInt(hexColor.slice(5, 7), 16);
  return `rgba(${red}, ${green}, ${blue}, ${alpha})`;
}

export function ReminderQuickAddButton({
  label,
  icon,
  onPress,
  disabled = false,
  reduceMotion = false,
  theme = 'lavender',
  style,
}: ReminderQuickAddButtonProps) {
  const themeColors = appThemes[theme];
  const scale = useSharedValue(1);
  const reflection = useSharedValue(0);
  const surfaceStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  const reflectionStyle = useAnimatedStyle(() => ({ opacity: reflection.value }));

  useEffect(() => {
    if (!disabled) return;
    cancelAnimation(scale);
    cancelAnimation(reflection);
    scale.value = 1;
    reflection.value = 0;
  }, [disabled, reflection, scale]);

  const handlePressIn = () => {
    if (disabled) return;
    scale.value = reduceMotion ? 0.965 : withSpring(0.965, PRESS_SPRING);
    reflection.value = reduceMotion ? 0.52 : withSpring(0.52, PRESS_SPRING);
  };

  const handlePressOut = () => {
    scale.value = reduceMotion ? 1 : withSpring(1, PRESS_SPRING);
    reflection.value = reduceMotion ? 0 : withSpring(0, PRESS_SPRING);
  };

  return (
    <Pressable
      testID="quick-add-glass-button"
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      style={[styles.pressable, style, disabled ? styles.disabled : null]}
    >
      <Animated.View
        testID="quick-add-glass-button-surface"
        style={[
          styles.surface,
          {
            backgroundColor: withAlpha(themeColors.accentSoft, 0.7),
            borderColor: withAlpha(themeColors.accent, 0.18),
            shadowColor: themeColors.accent,
          },
          surfaceStyle,
        ]}
      >
        <LinearGradient
          pointerEvents="none"
          colors={[
            'rgba(255,255,255,0.28)',
            withAlpha(themeColors.accentSoft, 0.18),
            withAlpha(themeColors.accent, 0.04),
          ]}
          locations={[0, 0.46, 1]}
          start={{ x: 0.15, y: 0 }}
          end={{ x: 0.92, y: 1 }}
          style={styles.fill}
        />
        <LinearGradient
          pointerEvents="none"
          colors={['rgba(255,255,255,0.82)', 'rgba(255,255,255,0.26)', 'rgba(255,255,255,0)']}
          locations={[0, 0.35, 1]}
          start={{ x: 0.5, y: 0 }}
          end={{ x: 0.5, y: 1 }}
          style={styles.topReflection}
        />
        <LinearGradient
          pointerEvents="none"
          colors={[
            withAlpha(themeColors.accent, 0),
            withAlpha(themeColors.accentSoft, 0.06),
            withAlpha(themeColors.accent, 0.12),
          ]}
          locations={[0, 0.55, 1]}
          start={{ x: 0.5, y: 0 }}
          end={{ x: 0.5, y: 1 }}
          style={styles.bottomGathering}
        />
        <View
          pointerEvents="none"
          style={[
            styles.innerRim,
            {
              borderTopColor: 'rgba(255,255,255,0.94)',
              borderLeftColor: 'rgba(255,255,255,0.64)',
              borderRightColor: withAlpha(themeColors.accent, 0.12),
              borderBottomColor: withAlpha(themeColors.accent, 0.2),
            },
          ]}
        />
        <Animated.View
          pointerEvents="none"
          style={[
            styles.pressGlint,
            { backgroundColor: withAlpha(themeColors.accent, 0.06) },
            reflectionStyle,
          ]}
        />
        <View pointerEvents="none" style={styles.content}>
          {icon ? <Ionicons name={icon} color={themeColors.accent} size={19} /> : null}
          <Text
            numberOfLines={1}
            maxFontSizeMultiplier={1.3}
            style={[styles.label, { color: themeColors.accent }]}
          >
            {label}
          </Text>
        </View>
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pressable: {
    minHeight: 54,
    borderRadius: 18,
  },
  surface: {
    minHeight: 54,
    overflow: 'hidden',
    alignItems: 'stretch',
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: 18,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.16,
    shadowRadius: 8,
    elevation: 2,
  },
  fill: {
    ...StyleSheet.absoluteFillObject,
  },
  topReflection: {
    position: 'absolute',
    top: 1,
    left: 1,
    right: 1,
    height: 17,
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
  },
  bottomGathering: {
    position: 'absolute',
    left: 1,
    right: 1,
    bottom: 1,
    height: 16,
    borderBottomLeftRadius: 17,
    borderBottomRightRadius: 17,
  },
  innerRim: {
    ...StyleSheet.absoluteFillObject,
    margin: 1,
    borderWidth: 1,
    borderRadius: 17,
  },
  pressGlint: {
    ...StyleSheet.absoluteFillObject,
    borderRadius: 18,
  },
  content: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 16,
  },
  label: {
    fontSize: 16,
    fontWeight: '700',
    lineHeight: 22,
    includeFontPadding: false,
  },
  disabled: { opacity: 0.5 },
});
