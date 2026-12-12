import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';

import { palette } from '../../constants/colors';
import { DEFAULT_TIME_PRESETS, type TimePreset } from '../utils/timePresets';

export type TimeSelectorProps = {
  value: string;
  onChange: (value: string) => void;
  onSelectCustomTime: () => void;
  presets?: TimePreset[];
  variant?: 'regular' | 'compact';
  disabled?: boolean;
  disabledTimes?: string[];
  style?: StyleProp<ViewStyle>;
};

export function TimeSelector({
  value,
  onChange,
  onSelectCustomTime,
  presets = DEFAULT_TIME_PRESETS,
  variant = 'regular',
  disabled = false,
  disabledTimes = [],
  style,
}: TimeSelectorProps) {
  const isPresetTime = presets.some((preset) => preset.time === value);
  const isCompact = variant === 'compact';
  const customTimeLabel = isCompact && !isPresetTime ? value : '時刻';

  const renderPresetChip = (preset: TimePreset) => {
    const active = value === preset.time;
    const isDisabled = disabled || disabledTimes.includes(preset.time);

    return (
      <Pressable
        cssInterop={false}
        key={preset.time}
        accessibilityRole="button"
        accessibilityState={{ selected: active, disabled: isDisabled }}
        disabled={isDisabled}
        onPress={() => onChange(preset.time)}
        style={({ pressed }) => [
          styles.presetChipBase,
          isCompact ? styles.presetChipCompact : styles.presetChipRegular,
          isDisabled ? styles.disabledChip : active ? styles.activeChip : styles.inactiveChip,
          pressed && !isDisabled ? styles.pressedChip : null,
        ]}
      >
        <Text
          numberOfLines={1}
          maxFontSizeMultiplier={1.3}
          style={[
            isCompact ? styles.labelCompact : styles.labelRegular,
            isDisabled
              ? styles.disabledText
              : active
                ? styles.activeText
                : styles.inactiveLabelText,
          ]}
        >
          {preset.label}
        </Text>
        <Text
          numberOfLines={1}
          maxFontSizeMultiplier={1.3}
          style={[
            styles.timeText,
            styles.tabularTime,
            isDisabled ? styles.disabledText : active ? styles.activeText : styles.inactiveTimeText,
          ]}
        >
          {preset.time}
        </Text>
      </Pressable>
    );
  };

  return (
    <View className={isCompact ? 'gap-0' : 'gap-[8px]'} style={style}>
      {isCompact ? (
        <View className="flex-row gap-[6px]">
          {presets.map(renderPresetChip)}
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: !isPresetTime, disabled }}
            disabled={disabled}
            onPress={onSelectCustomTime}
            className={`min-h-[48px] min-w-0 flex-1 flex-row items-center justify-center gap-[4px] rounded-[14px] border px-[4px] py-[6px] ${
              !isPresetTime
                ? 'border-app-lavender-deep bg-app-lavender-deep'
                : 'border-app-line bg-app-white'
            }`}
            style={({ pressed }) => [pressed ? styles.pressedChip : null]}
          >
            <Ionicons
              name="time-outline"
              size={15}
              color={!isPresetTime ? palette.white : palette.ink}
            />
            <Text
              adjustsFontSizeToFit
              numberOfLines={1}
              maxFontSizeMultiplier={1.3}
              className={`text-[12px] font-semibold leading-[17px] ${
                !isPresetTime ? 'text-app-white' : 'text-app-ink'
              }`}
              style={styles.tabularTime}
            >
              {isCompact ? customTimeLabel : '時刻を選ぶ'}
            </Text>
          </Pressable>
        </View>
      ) : (
        <>
          <View className="flex-row gap-[8px]">{presets.map(renderPresetChip)}</View>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: !isPresetTime, disabled }}
            disabled={disabled}
            onPress={onSelectCustomTime}
            className={`min-h-[48px] w-full min-w-0 flex-row items-center justify-center gap-[6px] rounded-[16px] border px-[14px] py-[8px] ${
              !isPresetTime
                ? 'border-app-lavender-deep bg-app-lavender-deep'
                : 'border-app-line bg-app-white'
            }`}
            style={({ pressed }) => [pressed ? styles.pressedChip : null]}
          >
            <Ionicons
              name="time-outline"
              size={16}
              color={!isPresetTime ? palette.white : palette.ink}
            />
            <Text
              maxFontSizeMultiplier={1.3}
              className={`text-[13px] font-semibold leading-[18px] ${
                !isPresetTime ? 'text-app-white' : 'text-app-ink'
              }`}
              style={styles.tabularTime}
            >
              {!isPresetTime ? `カスタム: ${value}` : '時刻を選ぶ'}
            </Text>
          </Pressable>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  presetChipBase: {
    minWidth: 0,
    flex: 1,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    borderWidth: 1,
  },
  presetChipCompact: {
    borderRadius: 14,
    paddingHorizontal: 4,
    paddingVertical: 6,
  },
  presetChipRegular: {
    borderRadius: 16,
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  activeChip: {
    backgroundColor: palette.lavenderDeep,
    borderColor: palette.lavenderDeep,
  },
  inactiveChip: {
    backgroundColor: palette.white,
    borderColor: palette.line,
  },
  labelCompact: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '600',
  },
  labelRegular: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
  },
  timeText: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '500',
  },
  activeText: {
    color: palette.white,
  },
  inactiveLabelText: {
    color: palette.ink,
  },
  inactiveTimeText: {
    color: palette.inkSecondary,
  },
  disabledChip: {
    backgroundColor: palette.disabledBackground,
    borderColor: palette.disabledBackground,
  },
  disabledText: {
    color: palette.disabledText,
  },
  pressedChip: {
    opacity: 0.78,
    transform: [{ scale: 0.97 }],
  },
  tabularTime: {
    fontVariant: ['tabular-nums'],
  },
});
