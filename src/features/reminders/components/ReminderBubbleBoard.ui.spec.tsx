import { fireEvent, render } from '@testing-library/react-native';
import * as ReactNative from 'react-native';
import type { ViewStyle } from 'react-native';

import type { Reminder } from '../domain/reminder';
import { ReminderBubbleBoard } from './ReminderBubbleBoard';

jest.mock('./ReminderBubble', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
  const { formatReminderBubbleDateTime } = jest.requireActual<
    typeof import('../utils/reminderDateFormat')
  >('../utils/reminderDateFormat');

  return {
    ReminderBubble: ({
      reminder,
      currentDate,
      width,
      height,
      style,
      isRecentlyAdded,
    }: {
      reminder: Reminder;
      currentDate: Date;
      width: number;
      height: number;
      style: Pick<ViewStyle, 'left' | 'top'>;
      isRecentlyAdded?: boolean;
    }) =>
      React.createElement(
        Text,
        {
          accessibilityLabel: `bubble-${reminder.id}`,
          accessibilityHint: isRecentlyAdded ? 'recently-added' : undefined,
          style: [style, { width, height }],
        },
        `${reminder.title}|${formatReminderBubbleDateTime(reminder.targetAt, currentDate)}`,
      ),
  };
});

jest.mock('./EmptyReminderBubble', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');

  return {
    EmptyReminderBubble: ({ size }: { size: number }) =>
      React.createElement(View, {
        testID: 'empty-reminder-bubble',
        style: { width: size, height: size },
      }),
  };
});

function makeReminder(overrides: Partial<Reminder> = {}): Reminder {
  const targetAt = new Date(2030, 4, 12, 12).toISOString();

  return {
    id: 'reminder-1',
    title: 'こんにちは',
    targetAt,
    previousNotifyAt: new Date(2030, 4, 11, 20).toISOString(),
    targetNotifyAt: targetAt,
    expiresAt: new Date(2030, 4, 12, 23, 59, 59, 999).toISOString(),
    previousNotificationId: null,
    targetNotificationId: null,
    status: 'active',
    createdAt: new Date(2030, 4, 1).toISOString(),
    updatedAt: new Date(2030, 4, 1).toISOString(),
    ...overrides,
  };
}

describe('ReminderBubbleBoard', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date(2030, 4, 12, 10));
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it('shows all six short reminders when the measured portrait board has room', async () => {
    const reminders = Array.from({ length: 6 }, (_, index) =>
      makeReminder({ id: `short-${index}`, title: '予定' }),
    );
    const onVisibleReminderIdsChange = jest.fn();
    const view = await render(
      <ReminderBubbleBoard
        reminders={reminders}
        verticalLayoutMode="homeTimeline"
        onVisibleReminderIdsChange={onVisibleReminderIdsChange}
      />,
    );
    await fireEvent(view.getByTestId('reminder-bubble-board'), 'layout', {
      nativeEvent: { layout: { width: 350, height: 534 } },
    });

    expect(view.getAllByLabelText(/^bubble-short-/)).toHaveLength(6);
    expect(view.queryByLabelText(/ほか.*件のリマインダー/)).not.toBeOnTheScreen();
    expect(onVisibleReminderIdsChange).toHaveBeenLastCalledWith(
      reminders.map((reminder) => reminder.id),
    );
  });

  it('recalculates capacity on resize and reserves room for a working overflow button', async () => {
    const reminders = Array.from({ length: 16 }, (_, index) =>
      makeReminder({ id: `resize-${index}`, title: '予定' }),
    );
    const onVisibleReminderIdsChange = jest.fn();
    const onOverflowPress = jest.fn();
    const view = await render(
      <ReminderBubbleBoard
        reminders={reminders}
        verticalLayoutMode="homeTimeline"
        onVisibleReminderIdsChange={onVisibleReminderIdsChange}
        onOverflowPress={onOverflowPress}
      />,
    );
    for (const { width, height, expectedCount } of [
      { width: 288, height: 258, expectedCount: 3 },
      { width: 390, height: 622, expectedCount: 12 },
      { width: 622, height: 390, expectedCount: 12 },
      { width: 288, height: 258, expectedCount: 3 },
    ]) {
      await fireEvent(view.getByTestId('reminder-bubble-board'), 'layout', {
        nativeEvent: { layout: { width, height } },
      });
      expect(view.getAllByLabelText(/^bubble-resize-/)).toHaveLength(expectedCount);
      expect(onVisibleReminderIdsChange).toHaveBeenLastCalledWith(
        reminders.slice(0, expectedCount).map(({ id }) => id),
      );
      await fireEvent.press(
        view.getByLabelText(`ほか${16 - expectedCount}件のリマインダーを一覧で開く`),
      );
    }
    expect(onOverflowPress).toHaveBeenCalledTimes(4);
  });

  it('keeps the visible layout and overflow snapshot while frozen, then reflows after release', async () => {
    const reminders = Array.from({ length: 16 }, (_, index) =>
      makeReminder({ id: `delete-${index}`, title: '予定' }),
    );
    const onVisibleReminderIdsChange = jest.fn();
    const view = await render(
      <ReminderBubbleBoard
        reminders={reminders}
        verticalLayoutMode="homeTimeline"
        onVisibleReminderIdsChange={onVisibleReminderIdsChange}
      />,
    );
    await fireEvent(view.getByTestId('reminder-bubble-board'), 'layout', {
      nativeEvent: { layout: { width: 390, height: 622 } },
    });

    const initialVisibleIds = reminders.slice(0, 12).map(({ id }) => id);
    expect(onVisibleReminderIdsChange).toHaveBeenLastCalledWith(initialVisibleIds);

    const remainingReminders = reminders.slice(1);
    await view.rerender(
      <ReminderBubbleBoard
        reminders={reminders}
        freezeLayout
        verticalLayoutMode="homeTimeline"
        onVisibleReminderIdsChange={onVisibleReminderIdsChange}
      />,
    );

    await view.rerender(
      <ReminderBubbleBoard
        reminders={remainingReminders}
        freezeLayout
        verticalLayoutMode="homeTimeline"
        onVisibleReminderIdsChange={onVisibleReminderIdsChange}
      />,
    );

    expect(view.getByLabelText('bubble-delete-0')).toBeOnTheScreen();
    expect(view.getByLabelText('ほか4件のリマインダーを一覧で開く')).toBeOnTheScreen();
    expect(onVisibleReminderIdsChange).toHaveBeenLastCalledWith(initialVisibleIds);

    await view.rerender(
      <ReminderBubbleBoard
        reminders={remainingReminders}
        freezeLayout={false}
        verticalLayoutMode="homeTimeline"
        onVisibleReminderIdsChange={onVisibleReminderIdsChange}
      />,
    );

    expect(view.queryByLabelText('bubble-delete-0')).not.toBeOnTheScreen();
    expect(view.getByLabelText('ほか3件のリマインダーを一覧で開く')).toBeOnTheScreen();
    expect(onVisibleReminderIdsChange).toHaveBeenLastCalledWith(
      remainingReminders.slice(0, 12).map(({ id }) => id),
    );
  });

  it('reports no visible reminder ids while bubbles are not rendered', async () => {
    const reminders = Array.from({ length: 3 }, (_, index) =>
      makeReminder({ id: `rendered-${index}`, title: '予定' }),
    );
    const onVisibleReminderIdsChange = jest.fn();
    const view = await render(
      <ReminderBubbleBoard
        reminders={reminders}
        verticalLayoutMode="homeTimeline"
        onVisibleReminderIdsChange={onVisibleReminderIdsChange}
      />,
    );
    expect(onVisibleReminderIdsChange).toHaveBeenLastCalledWith([]);

    await fireEvent(view.getByTestId('reminder-bubble-board'), 'layout', {
      nativeEvent: { layout: { width: 390, height: 622 } },
    });
    const renderedIds = reminders.map(({ id }) => id);
    expect(onVisibleReminderIdsChange).toHaveBeenLastCalledWith(renderedIds);

    for (const props of [{ loading: true }, { error: '読み込みに失敗しました' }]) {
      await view.rerender(
        <ReminderBubbleBoard
          reminders={reminders}
          verticalLayoutMode="homeTimeline"
          onVisibleReminderIdsChange={onVisibleReminderIdsChange}
          {...props}
        />,
      );
      expect(view.queryByLabelText(/^bubble-rendered-/)).not.toBeOnTheScreen();
      expect(onVisibleReminderIdsChange).toHaveBeenLastCalledWith([]);
    }

    await view.rerender(
      <ReminderBubbleBoard
        reminders={reminders}
        verticalLayoutMode="homeTimeline"
        onVisibleReminderIdsChange={onVisibleReminderIdsChange}
      />,
    );
    expect(view.getAllByLabelText(/^bubble-rendered-/)).toHaveLength(3);
    expect(onVisibleReminderIdsChange).toHaveBeenLastCalledWith(renderedIds);
  });

  it('commits the first measured layout even when the board starts frozen', async () => {
    const view = await render(<ReminderBubbleBoard reminders={[makeReminder()]} freezeLayout />);
    await fireEvent(view.getByTestId('reminder-bubble-board'), 'layout', {
      nativeEvent: { layout: { width: 390, height: 622 } },
    });

    expect(view.getByLabelText('bubble-reminder-1')).toBeOnTheScreen();
  });

  it('keeps the bubble dimension stable when the title changes within the same length bucket', async () => {
    const reminder = makeReminder({ title: '予定' });
    const view = await render(<ReminderBubbleBoard reminders={[reminder]} />);
    await fireEvent(view.getByTestId('reminder-bubble-board'), 'layout', {
      nativeEvent: { layout: { width: 390, height: 622 } },
    });
    expect(view.getByLabelText('bubble-reminder-1')).toHaveStyle({ height: 100 });
    await view.rerender(<ReminderBubbleBoard reminders={[{ ...reminder, title: '変更' }]} />);
    expect(view.getByLabelText('bubble-reminder-1')).toHaveStyle({ height: 100 });
  });

  it('keeps a list entry point when even one bubble cannot fit', async () => {
    const onOverflowPress = jest.fn();
    const view = await render(
      <ReminderBubbleBoard reminders={[makeReminder()]} onOverflowPress={onOverflowPress} />,
    );
    await fireEvent(view.getByTestId('reminder-bubble-board'), 'layout', {
      nativeEvent: { layout: { width: 100, height: 80 } },
    });
    expect(view.queryByLabelText('bubble-reminder-1')).not.toBeOnTheScreen();
    await fireEvent.press(view.getByLabelText('ほか1件のリマインダーを一覧で開く'));
    expect(onOverflowPress).toHaveBeenCalledTimes(1);
  });

  it('refreshes the displayed schedule and title when the reminder order is unchanged', async () => {
    const originalReminder = makeReminder();
    const view = await render(
      <ReminderBubbleBoard reminders={[originalReminder]} verticalLayoutMode="homeTimeline" />,
    );

    await fireEvent(view.getByTestId('reminder-bubble-board'), 'layout', {
      nativeEvent: { layout: { width: 390, height: 622 } },
    });
    expect(view.getByLabelText('bubble-reminder-1')).toHaveTextContent('こんにちは|今日 12:00');

    const nextWeekTarget = new Date(2030, 4, 19, 12).toISOString();
    const rescheduledReminder = makeReminder({
      targetAt: nextWeekTarget,
      targetNotifyAt: nextWeekTarget,
      previousNotifyAt: new Date(2030, 4, 18, 20).toISOString(),
      updatedAt: new Date(2030, 4, 12, 10, 5).toISOString(),
    });
    await view.rerender(
      <ReminderBubbleBoard reminders={[rescheduledReminder]} verticalLayoutMode="homeTimeline" />,
    );

    expect(view.getByLabelText('bubble-reminder-1')).toHaveTextContent(
      'こんにちは|5/19（日） 12:00',
    );
    expect(view.queryByText('こんにちは|今日 12:00')).not.toBeOnTheScreen();

    await view.rerender(
      <ReminderBubbleBoard
        reminders={[makeReminder({ ...rescheduledReminder, title: 'こんばんは' })]}
        verticalLayoutMode="homeTimeline"
      />,
    );

    expect(view.getByLabelText('bubble-reminder-1')).toHaveTextContent(
      'こんばんは|5/19（日） 12:00',
    );
    expect(view.queryByText('こんにちは|5/19（日） 12:00')).not.toBeOnTheScreen();
  });

  it('shrinks the empty-state bubble so the prompt fits on short landscape boards', async () => {
    const view = await render(<ReminderBubbleBoard reminders={[]} onEmptyPress={jest.fn()} />);

    await fireEvent(view.getByTestId('reminder-bubble-board-empty'), 'layout', {
      nativeEvent: { layout: { width: 622, height: 258 } },
    });

    expect(view.getByTestId('empty-reminder-bubble')).toHaveStyle({ width: 117, height: 117 });
    expect(view.getByText('泡をタップして追加')).toBeOnTheScreen();
  });

  it('shows 10 to 12 standard-title reminders without overflow on a 390x844 full-bleed board', async () => {
    for (const count of [10, 12]) {
      const reminders = Array.from({ length: count }, (_, index) =>
        makeReminder({ id: `std-${count}-${index}`, title: '牛乳と卵を買う' }),
      );
      const onVisibleReminderIdsChange = jest.fn();
      const view = await render(
        <ReminderBubbleBoard
          reminders={reminders}
          verticalLayoutMode="homeTimeline"
          onVisibleReminderIdsChange={onVisibleReminderIdsChange}
        />,
      );
      await fireEvent(view.getByTestId('reminder-bubble-board'), 'layout', {
        nativeEvent: { layout: { width: 390, height: 545 } },
      });

      expect(view.getAllByLabelText(new RegExp(`^bubble-std-${count}-`))).toHaveLength(count);
      expect(view.queryByLabelText(/ほか.*件のリマインダー/)).not.toBeOnTheScreen();
      expect(onVisibleReminderIdsChange).toHaveBeenLastCalledWith(
        reminders.map((reminder) => reminder.id),
      );
    }
  });

  it('shows 6 or more long-title reminders without overflow on a 390x844 full-bleed board', async () => {
    for (const [prefix, title] of [
      ['long', '来週までに健康診断の予約をする'],
      ['verylong', '来週の火曜日までに健康診断の予約を病院に電話して確認する'],
    ] as const) {
      const reminders = Array.from({ length: 6 }, (_, index) =>
        makeReminder({ id: `${prefix}-${index}`, title }),
      );
      const view = await render(
        <ReminderBubbleBoard reminders={reminders} verticalLayoutMode="homeTimeline" />,
      );
      await fireEvent(view.getByTestId('reminder-bubble-board'), 'layout', {
        nativeEvent: { layout: { width: 390, height: 545 } },
      });

      expect(view.getAllByLabelText(new RegExp(`^bubble-${prefix}-`))).toHaveLength(6);
      expect(view.queryByLabelText(/ほか.*件のリマインダー/)).not.toBeOnTheScreen();
    }
  });

  it('keeps MAX_VISIBLE_HOME_BUBBLES=12 cap and opens the list when 13+ reminders exist', async () => {
    const reminders = Array.from({ length: 13 }, (_, index) =>
      makeReminder({ id: `cap-${index}`, title: '予定' }),
    );
    const onOverflowPress = jest.fn();
    const view = await render(
      <ReminderBubbleBoard
        reminders={reminders}
        verticalLayoutMode="homeTimeline"
        onOverflowPress={onOverflowPress}
      />,
    );
    await fireEvent(view.getByTestId('reminder-bubble-board'), 'layout', {
      nativeEvent: { layout: { width: 390, height: 545 } },
    });

    expect(view.getAllByLabelText(/^bubble-cap-/)).toHaveLength(12);
    await fireEvent.press(view.getByLabelText('ほか1件のリマインダーを一覧で開く'));
    expect(onOverflowPress).toHaveBeenCalledTimes(1);
  });

  it('expands bubble dimensions on narrow 360dp boards with enlarged fontScale (1.2-1.3)', async () => {
    for (const fontScale of [1.2, 1.3]) {
      jest.spyOn(ReactNative, 'useWindowDimensions').mockReturnValue({
        width: 360,
        height: 800,
        scale: 3,
        fontScale,
      });
      const reminders = Array.from({ length: 8 }, (_, index) =>
        makeReminder({ id: `scaled-${fontScale}-${index}`, title: '牛乳と卵を買う' }),
      );
      const view = await render(
        <ReminderBubbleBoard reminders={reminders} verticalLayoutMode="homeTimeline" />,
      );
      await fireEvent(view.getByTestId('reminder-bubble-board'), 'layout', {
        nativeEvent: { layout: { width: 360, height: 513 } },
      });

      const renderedBubbles = view.getAllByLabelText(new RegExp(`^bubble-scaled-${fontScale}-`));
      expect(renderedBubbles).toHaveLength(8);
      for (const bubble of renderedBubbles) {
        expect(bubble).toHaveStyle({ width: 110, height: 110 });
      }
      expect(view.queryByLabelText(/ほか.*件のリマインダー/)).not.toBeOnTheScreen();
    }
  });

  it('marks only bubbles in recentlyAddedIds as recently added', async () => {
    const reminders = [
      makeReminder({ id: 'existing-1', title: '既存' }),
      makeReminder({ id: 'new-1', title: '新規' }),
    ];
    const view = await render(
      <ReminderBubbleBoard
        reminders={reminders}
        recentlyAddedIds={new Set(['new-1'])}
        verticalLayoutMode="homeTimeline"
      />,
    );
    await fireEvent(view.getByTestId('reminder-bubble-board'), 'layout', {
      nativeEvent: { layout: { width: 350, height: 534 } },
    });

    expect(view.getByLabelText('bubble-existing-1').props.accessibilityHint).toBeUndefined();
    expect(view.getByLabelText('bubble-new-1').props.accessibilityHint).toBe('recently-added');
  });
});
