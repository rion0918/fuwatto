import { cleanup, render } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import type { Reminder } from '../domain/reminder';
import { ReminderBubble } from './ReminderBubble';

let mockReducedMotion = false;
const mockWithSpring = jest.fn((value: number, _config?: unknown) => value);
const mockWithTiming = jest.fn((value: number, _config?: unknown) => value);

jest.mock('react-native-reanimated', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    __esModule: true,
    default: {
      View,
      createAnimatedComponent: (component: React.ComponentType<Record<string, unknown>>) =>
        component,
    },
    Easing: {
      cubic: (value: number) => value,
      quad: (value: number) => value,
      out: (fn: (value: number) => number) => fn,
      inOut: (fn: (value: number) => number) => fn,
    },
    useReducedMotion: () => mockReducedMotion,
    useSharedValue: (value: unknown) => React.useRef({ value }).current,
    useAnimatedStyle: (callback: () => unknown) => callback(),
    useAnimatedReaction: jest.fn(),
    runOnJS: (callback: unknown) => callback,
    cancelAnimation: jest.fn(),
    withDelay: (_delay: number, value: number) => value,
    withRepeat: (value: number) => value,
    withSpring: (value: number, config?: unknown) => mockWithSpring(value, config),
    withTiming: (value: number, config?: unknown) => mockWithTiming(value, config),
  };
});

jest.mock('expo-linear-gradient', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    LinearGradient: ({ children, ...props }: { children?: React.ReactNode }) =>
      React.createElement(View, props, children),
  };
});

jest.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));
jest.mock('./ReminderBubbleBurst', () => ({ ReminderBubbleBurst: () => null }));

function makeReminder(id = 'rem-1'): Reminder {
  const targetAt = new Date(2030, 4, 12, 12).toISOString();
  return {
    id,
    title: '牛乳を買う',
    targetAt,
    previousNotifyAt: new Date(2030, 4, 11, 20).toISOString(),
    targetNotifyAt: targetAt,
    expiresAt: new Date(2030, 4, 12, 23, 59, 59, 999).toISOString(),
    previousNotificationId: null,
    targetNotificationId: null,
    status: 'active',
    createdAt: new Date(2030, 4, 1).toISOString(),
    updatedAt: new Date(2030, 4, 1).toISOString(),
  };
}

describe('ReminderBubble newly added entrance animation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockReducedMotion = false;
  });

  afterEach(() => {
    cleanup();
  });

  it('animates only newly added bubbles with a soft spring and subtle halo on first appearance', async () => {
    const reminder = makeReminder('rem-new');
    const view = await render(
      <ReminderBubble
        reminder={reminder}
        index={0}
        size={132}
        currentDate={new Date(2030, 4, 12, 10)}
        isRecentlyAdded
        idleDisabled
      />,
    );

    const halo = view.getByTestId('reminder-bubble-new-halo');
    expect(halo).toBeOnTheScreen();
    expect(halo.props.pointerEvents).toBe('none');
    expect(mockWithSpring).toHaveBeenCalledWith(
      1,
      expect.objectContaining({ damping: 16, stiffness: 200 }),
    );

    const springCallCount = mockWithSpring.mock.calls.length;
    await view.rerender(
      <ReminderBubble
        reminder={reminder}
        index={0}
        size={132}
        currentDate={new Date(2030, 4, 12, 10)}
        isRecentlyAdded
        idleDisabled
      />,
    );
    expect(mockWithSpring.mock.calls.length).toBe(springCallCount);
  });

  it('does not play the newly added spring or halo for existing bubbles', async () => {
    const view = await render(
      <ReminderBubble
        reminder={makeReminder('rem-existing')}
        index={0}
        size={132}
        currentDate={new Date(2030, 4, 12, 10)}
        idleDisabled
      />,
    );

    expect(view.queryByTestId('reminder-bubble-new-halo')).toBeNull();
    expect(mockWithSpring).not.toHaveBeenCalledWith(
      1,
      expect.objectContaining({ damping: 16, stiffness: 200 }),
    );
    const bubbleStyle = StyleSheet.flatten(
      view.getByRole('button', { name: '牛乳を買うの詳細を開く' }).props.style,
    );
    expect(bubbleStyle.opacity).toBe(1);
  });

  it('shows newly added bubbles immediately without spring or halo when reduced motion is enabled', async () => {
    mockReducedMotion = true;
    const view = await render(
      <ReminderBubble
        reminder={makeReminder('rem-reduced')}
        index={0}
        size={132}
        currentDate={new Date(2030, 4, 12, 10)}
        isRecentlyAdded
        idleDisabled
      />,
    );

    expect(view.queryByTestId('reminder-bubble-new-halo')).toBeNull();
    expect(mockWithSpring).not.toHaveBeenCalled();
    const bubbleStyle = StyleSheet.flatten(
      view.getByRole('button', { name: '牛乳を買うの詳細を開く' }).props.style,
    );
    expect(bubbleStyle.opacity).toBe(1);
  });
});
