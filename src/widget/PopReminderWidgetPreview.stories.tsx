import type { Meta, StoryObj } from '@storybook/react-native';
import { useEffect, useState } from 'react';
import { Image, Text, View } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';

import { AndroidWidget } from 'react-native-android-widget/src/AndroidWidget';
import { buildWidgetTree } from 'react-native-android-widget/src/api/build-widget-tree';
import { PopReminderWidget } from './PopReminderWidget';
import { PopReminderWidgetPreview, type WidgetPreviewReminder } from './PopReminderWidgetPreview';
import type { WidgetReminder } from './widgetReminderSnapshot';

const storyToday = new Date();
storyToday.setHours(9, 0, 0, 0);

function targetAt(dayOffset: number, hour: number) {
  const target = new Date(storyToday);
  target.setDate(target.getDate() + dayOffset);
  target.setHours(hour, 0, 0, 0);
  return target.toISOString();
}

const reminders: WidgetPreviewReminder[] = [
  { id: 'today', title: '牛乳を買う', targetAt: targetAt(0, 18) },
  { id: 'tomorrow', title: '歯医者を予約する', targetAt: targetAt(1, 10) },
  { id: 'soon', title: '図書館の本を返す', targetAt: targetAt(3, 17) },
  { id: 'later', title: '来週の予定を確認する', targetAt: targetAt(7, 9) },
  { id: 'fifth', title: 'クリーニングを受け取る', targetAt: targetAt(8, 19) },
  { id: 'sixth', title: '週報をまとめる', targetAt: targetAt(9, 16) },
  { id: 'seventh', title: '観葉植物に水をあげる', targetAt: targetAt(10, 8) },
  { id: 'eighth', title: 'パスポートを更新する', targetAt: targetAt(14, 11) },
  { id: 'hidden', title: '表示上限の外にある予定', targetAt: targetAt(20, 12) },
];
const pickerReminders: WidgetReminder[] = [
  { id: 'picker-hero', title: '燃えるゴミ', targetAt: targetAt(1, 8), isExpired: false },
  {
    id: 'picker-queue',
    title: 'クリーニングを受け取る',
    targetAt: targetAt(1, 18),
    isExpired: false,
  },
];
const pickerPreviewDimensions = { width: 360, height: 259 };

const meta = {
  title: 'Widget/Pop Reminder',
  component: PopReminderWidgetPreview,
} satisfies Meta<typeof PopReminderWidgetPreview>;

export default meta;

type Story = StoryObj<typeof meta>;

function AndroidPickerPreviewRenderer() {
  const [preview, setPreview] = useState<string | null>(null);
  const [status, setStatus] = useState('Androidのネイティブ描画を生成しています');

  useEffect(() => {
    let cancelled = false;

    async function generatePreview() {
      const data = await AndroidWidget.createPreview(
        buildWidgetTree(
          <PopReminderWidget
            reminders={pickerReminders}
            theme="lavender"
            widgetWidth={pickerPreviewDimensions.width}
            widgetHeight={pickerPreviewDimensions.height}
          />,
        ),
        pickerPreviewDimensions.width,
        pickerPreviewDimensions.height,
      );

      if (cancelled) return;

      setPreview(data.base64Image);
      const cacheDirectory = FileSystem.cacheDirectory;
      if (!cacheDirectory) throw new Error('Android cache directory is unavailable');
      const outputUri = `${cacheDirectory}popreminderwidget_preview.png`;
      await FileSystem.writeAsStringAsync(outputUri, data.base64Image, {
        encoding: FileSystem.EncodingType.Base64,
      });

      if (!cancelled) setStatus('Generated: cache/popreminderwidget_preview.png');
    }

    void generatePreview().catch((error: unknown) => {
      if (!cancelled) setStatus(`生成エラー: ${String(error)}`);
    });

    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 }}>
      {preview ? (
        <Image
          source={{ uri: `data:image/png;base64,${preview}` }}
          style={{ width: pickerPreviewDimensions.width, height: pickerPreviewDimensions.height }}
        />
      ) : null}
      <Text>{status}</Text>
    </View>
  );
}

export const Empty: Story = {
  args: {
    reminders: [],
    widgetWidth: 250,
    widgetHeight: 180,
  },
};

export const SingleReminder: Story = {
  args: {
    reminders: reminders.slice(0, 1),
    widgetWidth: 250,
    widgetHeight: 180,
  },
};

export const Compact: Story = {
  args: {
    reminders: reminders.slice(0, 4),
    widgetWidth: 250,
    widgetHeight: 180,
  },
};

export const TodayTimedAndAllDay: Story = {
  args: {
    reminders: [
      { id: 'all-day', title: '書類を提出', targetAt: targetAt(0, 0), allDay: true },
      { id: 'other-all-day', title: '本を返す', targetAt: targetAt(0, 0), allDay: true },
      { id: 'timed', title: '歯医者', targetAt: targetAt(0, 23) },
      ...reminders.slice(1),
    ],
    widgetWidth: 250,
    widgetHeight: 180,
  },
};

export const TodayAllDayOnly: Story = {
  args: {
    reminders: [
      { id: 'all-day', title: '書類を提出', targetAt: targetAt(0, 0), allDay: true },
      ...reminders.slice(1),
    ],
    widgetWidth: 250,
    widgetHeight: 180,
  },
};

export const LongTitle: Story = {
  args: {
    reminders: [
      {
        id: 'long-title',
        title: 'とても長いリマインダーのタイトルが末尾で省略されることを確認する',
        targetAt: targetAt(1, 18),
      },
      ...reminders.slice(2, 5),
    ],
    widgetWidth: 360,
    widgetHeight: 280,
  },
};

export const Expanded: Story = {
  args: {
    reminders,
    widgetWidth: 360,
    widgetHeight: 460,
  },
};

export const SkyTheme: Story = {
  args: {
    reminders: reminders.slice(0, 5),
    theme: 'sky',
    widgetWidth: 360,
    widgetHeight: 320,
  },
};

export const LavenderTheme: Story = {
  args: {
    reminders: reminders.slice(0, 5),
    theme: 'lavender',
    widgetWidth: 360,
    widgetHeight: 320,
  },
};

export const MintTheme: Story = {
  args: {
    reminders: reminders.slice(0, 5),
    theme: 'mint',
    widgetWidth: 360,
    widgetHeight: 320,
  },
};

export const Expired: Story = {
  args: {
    reminders: [
      { id: 'expired', title: '期限が過ぎた予定', targetAt: targetAt(-1, 18), isExpired: true },
    ],
    widgetWidth: 250,
    widgetHeight: 180,
  },
};

export const MaximumCapacity: Story = {
  args: { reminders, widgetWidth: 360, widgetHeight: 840 },
};

export const AndroidPickerPreview: Story = {
  args: {
    reminders: pickerReminders,
    theme: 'lavender',
    widgetWidth: pickerPreviewDimensions.width,
    widgetHeight: pickerPreviewDimensions.height,
  },
  render: () => <AndroidPickerPreviewRenderer />,
};
