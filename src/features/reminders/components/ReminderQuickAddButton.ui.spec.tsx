import { fireEvent, render } from '@testing-library/react-native';
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';

import { ReminderQuickAddButton } from './ReminderQuickAddButton';

const mockWithSpring = jest.fn((value: number, _config?: unknown) => value);

jest.mock('react-native-reanimated', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    __esModule: true,
    default: { View },
    useSharedValue: (value: number) => React.useRef({ value }).current,
    useAnimatedStyle: (callback: () => unknown) => callback(),
    cancelAnimation: jest.fn(),
    withSpring: (value: number, config?: unknown) => mockWithSpring(value, config),
  };
});

jest.mock('expo-linear-gradient', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { LinearGradient: View };
});

jest.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));

beforeEach(() => {
  jest.clearAllMocks();
});

it('uses the selected theme as a glass tint and springs back after release', async () => {
  const onPress = jest.fn();
  const props = {
    label: '追加',
    theme: 'mint' as const,
    disabled: false,
    reduceMotion: false,
    onPress,
  };
  const view = await render(<ReminderQuickAddButton {...props} />);
  const button = view.getByRole('button', { name: '追加' });

  expect(view.getByTestId('quick-add-glass-button-surface')).toHaveStyle({
    backgroundColor: 'rgba(216, 245, 234, 0.7)',
  });
  expect(button).toBeEnabled();

  await fireEvent(button, 'pressIn');
  expect(mockWithSpring).toHaveBeenCalledWith(0.965, expect.any(Object));
  await view.rerender(<ReminderQuickAddButton {...props} />);
  expect(view.getByTestId('quick-add-glass-button-surface')).toHaveStyle({
    transform: [{ scale: 0.965 }],
  });

  await fireEvent(button, 'pressOut');
  expect(mockWithSpring).toHaveBeenCalledWith(1, expect.any(Object));
  await view.rerender(<ReminderQuickAddButton {...props} />);
  expect(view.getByTestId('quick-add-glass-button-surface')).toHaveStyle({
    transform: [{ scale: 1 }],
  });
  await fireEvent.press(button);
  expect(onPress).toHaveBeenCalledTimes(1);
});

it('avoids a rectangular backdrop from elevating the translucent Android surface', async () => {
  const view = await render(
    <ReminderQuickAddButton label="追加" theme="lavender" onPress={jest.fn()} />,
  );
  const surfaceStyle = StyleSheet.flatten(
    view.getByTestId('quick-add-glass-button-surface').props.style as StyleProp<ViewStyle>,
  );

  expect(surfaceStyle?.elevation).toBeUndefined();
});

it('keeps enabled press feedback immediate and tappable with reduced motion', async () => {
  const onPress = jest.fn();
  const props = {
    label: '追加',
    theme: 'sky' as const,
    disabled: false,
    reduceMotion: true,
    onPress,
  };
  const view = await render(<ReminderQuickAddButton {...props} />);
  const button = view.getByRole('button', { name: '追加' });
  const surface = view.getByTestId('quick-add-glass-button-surface');

  expect(button).toBeEnabled();

  await fireEvent(button, 'pressIn');
  await view.rerender(<ReminderQuickAddButton {...props} />);
  expect(surface).toHaveStyle({ transform: [{ scale: 0.965 }] });
  expect(mockWithSpring).not.toHaveBeenCalled();

  await fireEvent(button, 'pressOut');
  await view.rerender(<ReminderQuickAddButton {...props} />);
  expect(surface).toHaveStyle({ transform: [{ scale: 1 }] });
  expect(mockWithSpring).not.toHaveBeenCalled();

  await fireEvent.press(button);
  expect(onPress).toHaveBeenCalledTimes(1);
});

it('skips springs for reduced motion and blocks disabled presses', async () => {
  const onPress = jest.fn();
  const props = {
    label: '追加中',
    theme: 'sky' as const,
    disabled: true,
    reduceMotion: true,
    onPress,
  };
  const view = await render(<ReminderQuickAddButton {...props} />);
  const button = view.getByRole('button', { name: '追加中' });

  expect(button).toBeDisabled();
  await fireEvent(button, 'pressIn');
  await fireEvent(button, 'pressOut');
  await fireEvent.press(button);
  expect(mockWithSpring).not.toHaveBeenCalled();
  expect(onPress).not.toHaveBeenCalled();
});

it('returns the surface to rest if saving disables the button during a press', async () => {
  const props = {
    label: '追加',
    theme: 'lavender' as const,
    disabled: false,
    reduceMotion: false,
    onPress: jest.fn(),
  };
  const view = await render(<ReminderQuickAddButton {...props} />);
  const button = view.getByTestId('quick-add-glass-button');

  await fireEvent(button, 'pressIn');
  await view.rerender(<ReminderQuickAddButton {...props} label="追加中" disabled />);
  mockWithSpring.mockClear();
  await fireEvent(button, 'pressOut');
  await view.rerender(<ReminderQuickAddButton {...props} label="追加中" disabled />);

  expect(mockWithSpring).not.toHaveBeenCalled();
  expect(view.getByTestId('quick-add-glass-button-surface')).toHaveStyle({
    transform: [{ scale: 1 }],
  });
});
