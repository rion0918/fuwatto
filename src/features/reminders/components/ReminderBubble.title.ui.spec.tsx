import { fireEvent, render, within } from '@testing-library/react-native';
import type { ComponentProps, ReactNode } from 'react';
import { View } from 'react-native';

import type { Reminder } from '../domain/reminder';
import { ReminderBubble } from './ReminderBubble';
import { ReminderDetailSheet } from './ReminderDetailSheet';

jest.mock('react-native-reanimated', () => ({
  ...jest.requireActual('react-native-reanimated/mock'),
  useReducedMotion: () => true,
}));

jest.mock('./ReminderBubbleBurst', () => ({ ReminderBubbleBurst: () => null }));
jest.mock('./ReminderScheduleEditorModal', () => ({ ReminderScheduleEditorModal: () => null }));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));

jest.mock('@gorhom/bottom-sheet', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const { ScrollView, TextInput, View } =
    jest.requireActual<typeof import('react-native')>('react-native');

  return {
    BottomSheetBackdrop: View,
    BottomSheetModal: React.forwardRef(function MockBottomSheetModal(
      { children }: { children: ReactNode },
      ref,
    ) {
      React.useImperativeHandle(ref, () => ({ present: jest.fn(), dismiss: jest.fn() }));
      return React.createElement(View, null, children);
    }),
    BottomSheetScrollView: (props: ComponentProps<typeof ScrollView>) =>
      React.createElement(ScrollView, { ...props, testID: 'reminder-detail-scroll' }),
    BottomSheetTextInput: TextInput,
  };
});

function makeReminder(title: string): Reminder {
  const targetAt = new Date(2030, 4, 12, 12).toISOString();

  return {
    id: 'reminder-1',
    title,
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

test.each(['買い物', '来週までに健康診断の予約をする', 'iPhone の保護フィルムを注文する'])(
  'bubble title %s stays within two lines and opens its full title in the detail sheet',
  async (title) => {
    const reminder = makeReminder(title);
    const onPress = jest.fn();
    const view = await render(
      <ReminderBubble
        reminder={reminder}
        index={0}
        size={148}
        currentDate={new Date(2030, 4, 12, 10)}
        onPress={onPress}
      />,
    );

    const bubbleTitle = view.getByText(title);
    expect(bubbleTitle.props.numberOfLines).toBe(title === '買い物' ? 1 : 2);
    expect(bubbleTitle.props.ellipsizeMode).toBe('tail');
    expect(bubbleTitle.props.adjustsFontSizeToFit).toBe(false);
    await fireEvent.press(view.getByRole('button', { name: `${title}の詳細を開く` }));
    expect(onPress).toHaveBeenCalledWith(reminder);

    await view.rerender(
      <ReminderDetailSheet
        reminder={onPress.mock.calls[0][0]}
        onClose={jest.fn()}
        onDelete={jest.fn()}
        onUpdateTitle={jest.fn()}
        onUpdateSchedule={jest.fn()}
      />,
    );

    const detailTitle = within(view.getByLabelText('タイトルを編集')).getByText(title);
    expect(detailTitle.props.numberOfLines).toBeUndefined();
    expect(detailTitle.props.ellipsizeMode).toBeUndefined();
    expect(within(view.getByTestId('reminder-detail-scroll')).getByText(title)).toBeOnTheScreen();
    expect(view.getByLabelText('このシャボン玉を削除する')).toBeOnTheScreen();
  },
);

test('long Japanese bubble titles use simple wrapping and keep the schedule readable', async () => {
  const title = '水道メーター点検と書類の提出';
  const view = await render(
    <ReminderBubble
      reminder={makeReminder(title)}
      index={0}
      size={148}
      currentDate={new Date(2030, 4, 12, 10)}
      onPress={jest.fn()}
    />,
  );

  const bubbleTitle = view.getByText(title);
  expect(bubbleTitle.props.textBreakStrategy).toBe('simple');
  expect(bubbleTitle).toHaveStyle({ fontSize: 13, lineHeight: 17, fontWeight: '600' });
  expect(view.getByText('今日 12:00')).toBeOnTheScreen();
});

test('bubble title and time cap font scaling and prevent time wrapping or clip truncation', async () => {
  const reminder = makeReminder('薬を飲む');
  const view = await render(
    <ReminderBubble
      reminder={reminder}
      index={0}
      size={112}
      currentDate={new Date(2030, 4, 12, 10)}
      onPress={jest.fn()}
    />,
  );

  const bubbleTitle = view.getByText('薬を飲む');
  const bubbleTime = view.getByText('今日 12:00');

  expect(bubbleTitle.props.textBreakStrategy).toBe('balanced');
  expect(bubbleTitle.props.maxFontSizeMultiplier).toBe(1.3);
  expect(bubbleTime.props.maxFontSizeMultiplier).toBe(1.3);
  expect(bubbleTitle).toHaveStyle({ fontSize: 18, lineHeight: 22, fontWeight: '600' });
  expect(bubbleTime).toHaveStyle({ fontSize: 11, lineHeight: 15, fontWeight: '500' });
  expect(bubbleTime.props.numberOfLines).toBe(1);
  expect(bubbleTime.props.ellipsizeMode).toBe('tail');
});

test('compact density keeps font scale cap, minimum readable font size, and single-line tail time', async () => {
  const reminder = makeReminder('牛乳と卵を買う');
  const view = await render(
    <ReminderBubble
      reminder={reminder}
      index={0}
      size={104}
      width={104}
      height={104}
      density="compact"
      currentDate={new Date(2030, 4, 12, 10)}
      onPress={jest.fn()}
    />,
  );

  const bubbleTitle = view.getByText('牛乳と卵を買う');
  const bubbleTime = view.getByText('今日 12:00');

  expect(bubbleTitle.props.maxFontSizeMultiplier).toBe(1.3);
  expect(bubbleTitle.props.minimumFontScale).toBe(1);
  expect(bubbleTitle.props.adjustsFontSizeToFit).toBe(false);
  expect(bubbleTitle.props.numberOfLines).toBe(2);
  expect(bubbleTitle.props.ellipsizeMode).toBe('tail');
  expect(bubbleTitle).toHaveStyle({
    fontSize: 16,
    lineHeight: 20,
    fontWeight: '600',
    includeFontPadding: false,
  });
  expect(bubbleTime.props.maxFontSizeMultiplier).toBe(1.3);
  expect(bubbleTime.props.numberOfLines).toBe(1);
  expect(bubbleTime.props.ellipsizeMode).toBe('tail');
  expect(bubbleTime).toHaveStyle({
    fontSize: 11,
    fontWeight: '500',
    includeFontPadding: false,
  });
});

test.each(['spacious', 'compact'] as const)(
  '%s bubble date sits directly below its title without a separate pill surface',
  async (density) => {
    const reminder = makeReminder('予定');
    const view = await render(
      <View>
        <ReminderBubble
          reminder={reminder}
          index={0}
          size={90}
          width={90}
          height={90}
          currentDate={new Date(2030, 4, 12, 10)}
          compactDateLabel={density === 'compact'}
          density={density}
          onPress={jest.fn()}
        />
      </View>,
    );

    const bubbleTitle = view.getByText('予定');
    const bubbleTime = view.getByText('今日 12:00');

    expect(bubbleTime.parent).toBe(bubbleTitle.parent);
    expect(bubbleTime.parent).toHaveStyle({ alignItems: 'center' });
    expect(bubbleTime).toHaveStyle({
      color: 'rgba(164, 45, 55, 0.92)',
      marginTop: density === 'compact' ? 3 : 4,
      fontWeight: '500',
    });
  },
);
