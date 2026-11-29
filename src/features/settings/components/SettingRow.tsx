import type { ComponentProps, PropsWithChildren } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { palette } from '../../../constants/colors';

type SettingRowProps = PropsWithChildren<{
  icon: ComponentProps<typeof Ionicons>['name'];
  title: string;
  caption?: string;
  accessibilityLabel?: string;
  labelFlex?: number;
  controlFlex?: number;
  separateControl?: boolean;
  onPress?: () => void;
}>;

export function SettingRow({
  icon,
  title,
  caption,
  accessibilityLabel,
  labelFlex,
  controlFlex,
  separateControl = false,
  onPress,
  children,
}: SettingRowProps) {
  const tapAreaStyle = labelFlex ? { flex: labelFlex } : undefined;
  const controlStyle = controlFlex ? { flex: controlFlex } : undefined;
  const label = (
    <>
      <View className="h-[34px] w-[34px] shrink-0 items-center justify-center rounded-[17px] border border-app-line bg-app-cloud">
        <Ionicons name={icon} size={18} color={palette.inkSecondary} />
      </View>
      <View className="min-w-[48px] flex-1">
        <Text
          className="text-[15px] font-bold leading-[22px] text-app-ink"
          style={{ includeFontPadding: false }}
        >
          {title}
        </Text>
        {caption ? (
          <Text className="mt-[2px] text-[13px] font-medium leading-[19px] text-app-ink-secondary">
            {caption}
          </Text>
        ) : null}
      </View>
    </>
  );

  if (onPress && !separateControl) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        onPress={onPress}
        hitSlop={4}
        className="min-h-[58px] flex-row items-center py-[10px]"
      >
        <View
          className="-my-[10px] min-h-[48px] min-w-0 flex-1 flex-row items-center gap-[12px] py-[10px]"
          style={tapAreaStyle}
        >
          {label}
        </View>
        <View className="shrink-0 items-end" style={controlStyle}>
          {children}
        </View>
      </Pressable>
    );
  }

  return (
    <View className="min-h-[58px] flex-row items-center py-[10px]">
      {onPress ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={accessibilityLabel}
          onPress={onPress}
          hitSlop={4}
          className="-my-[10px] min-h-[48px] min-w-0 flex-1 flex-row items-center gap-[12px] py-[10px]"
          style={tapAreaStyle}
        >
          {label}
        </Pressable>
      ) : (
        <View
          className="-my-[10px] min-h-[48px] min-w-0 flex-1 flex-row items-center gap-[12px] py-[10px]"
          style={tapAreaStyle}
        >
          {label}
        </View>
      )}
      <View className="shrink-0 items-end" style={controlStyle}>
        {children}
      </View>
    </View>
  );
}
