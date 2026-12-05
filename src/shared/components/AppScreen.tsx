import type { PropsWithChildren } from 'react';
import { View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { type AppTheme, appThemes } from '../../constants/colors';

type AppScreenProps = PropsWithChildren<{
  theme?: AppTheme;
  horizontalPadding?: number;
}>;

export function AppScreen({ children, theme = 'lavender', horizontalPadding }: AppScreenProps) {
  const colors = appThemes[theme];
  const { width } = useWindowDimensions();
  const resolvedHorizontalPadding = horizontalPadding ?? (width <= 360 ? 16 : 20);

  return (
    <SafeAreaView className="flex-1" style={{ backgroundColor: colors.background }}>
      <View className="flex-1 pt-[8px]" style={{ paddingHorizontal: resolvedHorizontalPadding }}>
        {children}
      </View>
    </SafeAreaView>
  );
}
