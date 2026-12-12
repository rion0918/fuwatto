import { render } from '@testing-library/react-native';
import { View } from 'react-native';

import { PopReminderWidgetPreview } from './PopReminderWidgetPreview';

const reminders = [
  { id: 'first', title: '最初の予定', targetAt: '2099-01-01T09:00:00.000Z' },
  { id: 'second', title: '次の予定', targetAt: '2099-01-02T09:00:00.000Z' },
  { id: 'hidden', title: '表示範囲外の予定', targetAt: '2099-01-03T09:00:00.000Z' },
];

test('compact widget preview promotes the first reminder and keeps production capacity', async () => {
  const view = await render(
    <PopReminderWidgetPreview reminders={reminders} widgetWidth={250} widgetHeight={180} />,
  );

  expect(view.queryByText('次のリマインド')).toBeNull();
  expect(view.getByText('最初の予定')).toBeTruthy();
  expect(view.queryByText('次の予定')).toBeNull();
  expect(view.queryByText('表示範囲外の予定')).toBeNull();
  expect(view.getByLabelText('リマインダーを追加')).toBeTruthy();
});

test('empty widget preview exposes the native widget empty state', async () => {
  const view = await render(<PopReminderWidgetPreview reminders={[]} />);

  expect(view.getByText('ふわっと。')).toBeTruthy();
  expect(view.getByText('これからの予定はありません')).toBeTruthy();
  expect(view.getByLabelText('リマインダーを追加')).toBeTruthy();
});

test('preview accepts every persisted widget theme', async () => {
  const themes = ['sky', 'lavender', 'mint'] as const;
  const view = await render(
    <View>
      {themes.map((theme) => (
        <PopReminderWidgetPreview key={theme} reminders={reminders.slice(0, 1)} theme={theme} />
      ))}
    </View>,
  );

  for (const theme of themes) {
    expect(view.getByTestId(`widget-surface-${theme}`)).toBeTruthy();
  }
});

test('preview truncates active titles without shrinking and moves expired reminders into their own entry', async () => {
  const reminder = {
    ...reminders[0],
    title: '日本語の長いリマインダーも小さくせず一行で省略する予定',
    isExpired: false,
  };
  const view = await render(
    <PopReminderWidgetPreview reminders={[reminder]} widgetWidth={360} widgetHeight={280} />,
  );
  const title = view.getByText(reminder.title);
  expect(title.props.numberOfLines).toBe(1);
  expect(title.props.adjustsFontSizeToFit).not.toBe(true);
  expect(title.props.style.fontSize).toBeGreaterThanOrEqual(14);
  await view.rerender(
    <PopReminderWidgetPreview
      reminders={[{ ...reminder, isExpired: true }]}
      widgetWidth={360}
      widgetHeight={280}
    />,
  );
  expect(view.queryByText(reminder.title)).toBeNull();
  expect(view.queryByText('次のリマインド')).toBeNull();
  expect(view.getByLabelText('過ぎた予定、1件を開く')).toBeTruthy();
});

test('compact preview matches the native timed hero and all-day summary', async () => {
  jest.useFakeTimers();
  jest.setSystemTime(new Date(2030, 4, 12, 10));
  try {
    const view = await render(
      <PopReminderWidgetPreview
        reminders={[
          {
            id: 'all-day',
            title: '書類を提出',
            targetAt: new Date(2030, 4, 12).toISOString(),
            allDay: true,
          },
          { id: 'timed', title: '歯医者', targetAt: new Date(2030, 4, 12, 14).toISOString() },
        ]}
      />,
    );
    expect(view.getByText('歯医者')).toBeTruthy();
    expect(view.getByText('今日の終日：書類を提出')).toBeTruthy();
    expect(view.getByText('今日 14:00')).toBeTruthy();
  } finally {
    jest.useRealTimers();
  }
});
