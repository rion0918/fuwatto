import { act, fireEvent, render, waitFor, within } from '@testing-library/react-native';
import type { ComponentProps, ReactNode } from 'react';
import { Alert } from 'react-native';

import { ActiveReminderLimitReachedError } from '../application/reminderUseCases';
import type { Reminder } from '../domain/reminder';
import { ReminderDetailSheet } from './ReminderDetailSheet';

const mockPresentDetail = jest.fn();
const mockDismissDetail = jest.fn();
let mockOnDetailDismiss: (() => void) | undefined;

jest.mock('react-native', () => {
  const native = jest.requireActual<typeof import('react-native')>('react-native');
  const React = jest.requireActual<typeof import('react')>('react');
  let registered = false;

  const Pressable = React.forwardRef(function ProductionPressable(props, ref) {
    const { cssInterop } = jest.requireActual<typeof import('react-native-css-interop')>(
      'react-native-css-interop',
    );
    const { jsx } = jest.requireActual('react-native-css-interop/jsx-runtime');
    if (!registered) {
      cssInterop(native.Pressable, { className: 'style' });
      registered = true;
    }
    return jsx(native.Pressable, { ...props, ref });
  });
  return new Proxy(native, {
    get(target, key) {
      return key === 'Pressable' ? Pressable : Reflect.get(target, key);
    },
  });
});

jest.mock('react-native-reanimated', () => ({
  ...jest.requireActual('react-native-reanimated/mock'),
  useReducedMotion: () => true,
}));

jest.mock('react-native-gesture-handler', () => ({
  ...jest.requireActual('react-native-gesture-handler'),
  GestureHandlerRootView: ({ children }: { children: ReactNode }) => children,
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));

jest.mock('@react-native-community/datetimepicker', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');

  return function MockDateTimePicker(props: Record<string, unknown>) {
    return React.createElement(View, { testID: 'date-time-picker', ...props });
  };
});

jest.mock('@gorhom/bottom-sheet', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const { ScrollView, TextInput, View } =
    jest.requireActual<typeof import('react-native')>('react-native');

  return {
    BottomSheetBackdrop: View,
    BottomSheetModal: React.forwardRef(function MockBottomSheetModal(
      { children, onDismiss }: { children: ReactNode; onDismiss: () => void },
      ref,
    ) {
      mockOnDetailDismiss = onDismiss;
      React.useImperativeHandle(ref, () => ({
        present: mockPresentDetail,
        dismiss: mockDismissDetail,
      }));
      return React.createElement(View, null, children);
    }),
    BottomSheetScrollView: (props: ComponentProps<typeof ScrollView>) =>
      React.createElement(ScrollView, { ...props, testID: 'reminder-detail-scroll' }),
    BottomSheetTextInput: TextInput,
  };
});

function makeReminder(overrides: Partial<Reminder> = {}): Reminder {
  const targetAt = new Date(2030, 4, 10, 14, 0).toISOString();

  return {
    id: 'reminder-1',
    title: '銀行へ行く',
    allDay: false,
    targetAt,
    previousNotifyAt: new Date(2030, 4, 9, 20, 0).toISOString(),
    targetNotifyAt: targetAt,
    expiresAt: targetAt,
    previousNotificationId: null,
    targetNotificationId: null,
    status: 'expired',
    createdAt: new Date(2030, 4, 1).toISOString(),
    updatedAt: new Date(2030, 4, 1).toISOString(),
    ...overrides,
  };
}

test('detail uses a calmer title and schedule hierarchy while retaining a large edit target', async () => {
  const title = '水道メーター点検と書類の提出';
  const reminder = makeReminder({
    title,
    targetAt: new Date(2030, 4, 12, 14, 0).toISOString(),
    previousNotifyAt: new Date(2030, 4, 11, 20, 0).toISOString(),
  });
  const view = await render(
    <ReminderDetailSheet
      reminder={reminder}
      onClose={jest.fn()}
      onDelete={jest.fn()}
      onUpdateTitle={jest.fn()}
      onUpdateSchedule={jest.fn()}
    />,
  );

  const titleText = within(view.getByLabelText('タイトルを編集')).getByText(title);
  expect(titleText).toHaveStyle({ fontSize: 18, lineHeight: 26, fontWeight: '600' });
  expect(titleText.props.allowFontScaling).not.toBe(false);
  expect(view.getByText('14:00')).toHaveStyle({
    fontSize: 30,
    lineHeight: 36,
    fontWeight: '600',
  });
  expect(view.getByLabelText('予定日時を編集')).toBeEnabled();
});

describe('ReminderDetailSheet dismissal', () => {
  beforeEach(() => {
    mockPresentDetail.mockClear();
    mockDismissDetail.mockClear();
    mockOnDetailDismiss = undefined;
  });

  it('presents the next reminder when it is selected between delete and onDismiss', async () => {
    const firstReminder = makeReminder({ status: 'active' });
    const nextReminder = makeReminder({ id: 'reminder-2', title: '図書館へ行く' });
    let completeDelete!: () => void;
    const deletion = new Promise<void>((resolve) => {
      completeDelete = resolve;
    });
    const props = {
      onClose: jest.fn(),
      onDelete: jest.fn().mockReturnValue(deletion),
      onUpdateTitle: jest.fn(),
      onUpdateSchedule: jest.fn(),
    };
    const view = await render(<ReminderDetailSheet {...props} reminder={firstReminder} />);
    expect(mockPresentDetail).toHaveBeenCalledTimes(1);

    await fireEvent.press(view.getByLabelText('このシャボン玉を削除する'));
    expect(mockDismissDetail).toHaveBeenCalledTimes(1);
    expect(props.onDelete).not.toHaveBeenCalled();

    await view.rerender(<ReminderDetailSheet {...props} reminder={nextReminder} />);
    expect(mockPresentDetail).toHaveBeenCalledTimes(1);

    await act(async () => {
      mockOnDetailDismiss?.();
    });
    expect(props.onClose).toHaveBeenCalledWith(firstReminder.id);
    expect(props.onDelete).toHaveBeenCalledTimes(1);
    expect(props.onDelete).toHaveBeenCalledWith(firstReminder);
    expect(mockPresentDetail).toHaveBeenCalledTimes(2);

    await act(async () => {
      completeDelete();
      await deletion;
    });
    expect(view.getByText(nextReminder.title)).toBeOnTheScreen();
    expect(mockDismissDetail).toHaveBeenCalledTimes(1);
    expect(mockPresentDetail).toHaveBeenCalledTimes(2);
  });

  it('deletes the current reminder once and leaves the sheet closed when the selection is unchanged', async () => {
    const reminder = makeReminder();
    const onClose = jest.fn();
    const onDelete = jest.fn().mockResolvedValue(undefined);
    const view = await render(
      <ReminderDetailSheet
        reminder={reminder}
        onClose={onClose}
        onDelete={onDelete}
        onUpdateTitle={jest.fn()}
        onUpdateSchedule={jest.fn()}
      />,
    );

    await fireEvent.press(view.getByLabelText('このシャボン玉を削除する'));
    expect(mockDismissDetail).toHaveBeenCalledTimes(1);
    expect(onDelete).not.toHaveBeenCalled();

    await act(async () => {
      mockOnDetailDismiss?.();
    });
    expect(onClose).toHaveBeenCalledWith(reminder.id);
    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(onDelete).toHaveBeenCalledWith(reminder);
    expect(mockPresentDetail).toHaveBeenCalledTimes(1);
  });

  it('re-enables editing and deletion for the next reminder after a delete failure', async () => {
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const failedReminder = makeReminder({ status: 'active' });
    const nextReminder = makeReminder({ id: 'reminder-2', title: '図書館へ行く' });
    const props = {
      onClose: jest.fn(),
      onDelete: jest
        .fn()
        .mockRejectedValueOnce(new Error('delete failed'))
        .mockResolvedValue(undefined),
      onUpdateTitle: jest.fn(),
      onUpdateSchedule: jest.fn(),
    };
    try {
      const view = await render(<ReminderDetailSheet {...props} reminder={failedReminder} />);

      await fireEvent.press(view.getByLabelText('このシャボン玉を削除する'));
      await view.rerender(<ReminderDetailSheet {...props} reminder={nextReminder} />);
      await act(async () => {
        mockOnDetailDismiss?.();
      });

      expect(props.onDelete).toHaveBeenCalledWith(failedReminder);
      expect(alertSpy).toHaveBeenCalledWith(
        '削除できませんでした',
        '時間をおいてもう一度お試しください。',
      );
      expect(view.getByText(nextReminder.title)).toBeOnTheScreen();
      expect(view.getByLabelText('このシャボン玉を削除する')).toBeEnabled();

      await fireEvent.press(view.getByLabelText('このシャボン玉を削除する'));
      await act(async () => {
        mockOnDetailDismiss?.();
      });
      expect(props.onDelete).toHaveBeenCalledTimes(2);
      expect(props.onDelete).toHaveBeenLastCalledWith(nextReminder);
    } finally {
      alertSpy.mockRestore();
      warnSpy.mockRestore();
    }
  });
});

describe('ReminderDetailSheet schedule editing', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date(2030, 4, 12, 10, 0));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('keeps the schedule modal open on ActiveReminderLimitReachedError, shows Pro guidance, and recovers after Paywall unlock', async () => {
    const reminder = makeReminder();
    const onUpdateSchedule = jest
      .fn()
      .mockRejectedValueOnce(new ActiveReminderLimitReachedError())
      .mockResolvedValueOnce({
        reminder,
        notification: {
          status: 'scheduled',
          ids: { previousNotificationId: null, targetNotificationId: null },
        },
      });
    const onOpenProPaywall = jest.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);

    const view = await render(
      <ReminderDetailSheet
        reminder={reminder}
        previousNotifyTime="20:00"
        allDayNotifyTime="09:00"
        onClose={jest.fn()}
        onDelete={jest.fn()}
        onUpdateTitle={jest.fn()}
        onUpdateSchedule={onUpdateSchedule}
        onOpenProPaywall={onOpenProPaywall}
      />,
    );

    await fireEvent.press(view.getByLabelText('予定日時を編集'));
    await fireEvent.press(view.getByLabelText('日付を変更'));
    await fireEvent(
      view.getByTestId('date-time-picker'),
      'change',
      { type: 'set' },
      new Date(2030, 4, 15, 12),
    );
    await fireEvent.press(view.getByLabelText('日時変更を完了'));

    await waitFor(() => {
      expect(view.getByLabelText('日時変更を完了')).toBeOnTheScreen();
      expect(view.getByText('無料版で保持できる予定の上限に達しています')).toBeOnTheScreen();
      expect(view.getByText(/Pro版ふわっと。/)).toBeOnTheScreen();
      expect(view.getByLabelText('Proを見る')).toBeOnTheScreen();
    });

    await fireEvent.press(view.getByLabelText('Proを見る'));
    await waitFor(() => {
      expect(onOpenProPaywall).toHaveBeenCalledTimes(1);
    });
    expect(view.getByLabelText('日時変更を完了')).toBeOnTheScreen();
    expect(view.getByText('無料版で保持できる予定の上限に達しています')).toBeOnTheScreen();

    await fireEvent.press(view.getByLabelText('Proを見る'));
    await waitFor(() => {
      expect(onOpenProPaywall).toHaveBeenCalledTimes(2);
      expect(view.queryByText('無料版で保持できる予定の上限に達しています')).toBeNull();
    });

    await fireEvent.press(view.getByLabelText('日時変更を完了'));
    await waitFor(() => {
      expect(onUpdateSchedule).toHaveBeenCalledTimes(2);
      expect(view.queryByLabelText('日時変更を完了')).toBeNull();
    });
  });

  it('keeps the modal open on past-target save errors and clears the error when time changes', async () => {
    const reminder = makeReminder({
      targetAt: new Date(2030, 4, 12, 11, 0).toISOString(),
      previousNotifyAt: new Date(2030, 4, 11, 20, 0).toISOString(),
      status: 'active',
    });
    const onUpdateSchedule = jest
      .fn()
      .mockRejectedValueOnce(new Error('Reminder target time must be in the future'))
      .mockResolvedValueOnce({
        reminder,
        notification: {
          status: 'scheduled',
          ids: { previousNotificationId: null, targetNotificationId: null },
        },
      });

    const view = await render(
      <ReminderDetailSheet
        reminder={reminder}
        onClose={jest.fn()}
        onDelete={jest.fn()}
        onUpdateTitle={jest.fn()}
        onUpdateSchedule={onUpdateSchedule}
      />,
    );

    await fireEvent.press(view.getByLabelText('予定日時を編集'));
    await fireEvent.press(view.getByLabelText('日時変更を完了'));

    await waitFor(() => {
      expect(view.getByLabelText('日時変更を完了')).toBeOnTheScreen();
      expect(
        view.getByText('過去の日時には変更できません。未来の日時を選び直してください'),
      ).toBeOnTheScreen();
    });

    await fireEvent.press(view.getByLabelText('時刻を変更'));
    await fireEvent(
      view.getByTestId('date-time-picker'),
      'change',
      { type: 'set' },
      new Date(2030, 4, 12, 16, 0),
    );
    expect(
      view.queryByText('過去の日時には変更できません。未来の日時を選び直してください'),
    ).toBeNull();

    await fireEvent.press(view.getByLabelText('日時変更を完了'));
    await waitFor(() => {
      expect(view.queryByLabelText('日時変更を完了')).toBeNull();
    });
  });

  it('shows database save errors inside the open modal and clears them on cancel', async () => {
    const reminder = makeReminder({
      targetAt: new Date(2030, 4, 13, 14, 0).toISOString(),
      previousNotifyAt: new Date(2030, 4, 12, 20, 0).toISOString(),
      status: 'active',
    });
    const onUpdateSchedule = jest.fn().mockRejectedValueOnce(new Error('SQLITE_BUSY'));

    const view = await render(
      <ReminderDetailSheet
        reminder={reminder}
        onClose={jest.fn()}
        onDelete={jest.fn()}
        onUpdateTitle={jest.fn()}
        onUpdateSchedule={onUpdateSchedule}
      />,
    );

    await fireEvent.press(view.getByLabelText('予定日時を編集'));
    await fireEvent.press(view.getByLabelText('日時変更を完了'));

    await waitFor(() => {
      expect(view.getByLabelText('日時変更を完了')).toBeOnTheScreen();
      expect(view.getByText('日時を保存できませんでした')).toBeOnTheScreen();
    });

    const cancelButtons = view.getAllByLabelText('日時変更をキャンセル');
    await act(async () => {
      await fireEvent.press(cancelButtons[cancelButtons.length - 1]);
    });

    await waitFor(() => {
      expect(view.queryByLabelText('日時変更を完了')).toBeNull();
      expect(view.queryByText('日時を保存できませんでした')).toBeNull();
    });
  });

  it('discards the previous reminder draft when the detail switches to a different reminder', async () => {
    const firstReminder = makeReminder();
    const nextReminder = makeReminder({
      id: 'reminder-2',
      title: '図書館へ行く',
      targetAt: new Date(2030, 4, 16, 11, 0).toISOString(),
      status: 'active',
    });
    const props = {
      onClose: jest.fn(),
      onDelete: jest.fn(),
      onUpdateTitle: jest.fn(),
      onUpdateSchedule: jest.fn().mockResolvedValue({
        reminder: nextReminder,
        notification: { status: 'scheduled' },
      }),
    };
    const view = await render(<ReminderDetailSheet {...props} reminder={firstReminder} />);

    await fireEvent.press(view.getByLabelText('予定日時を編集'));
    await fireEvent.press(view.getByLabelText('日付を変更'));
    await fireEvent(
      view.getByTestId('date-time-picker'),
      'change',
      { type: 'set' },
      new Date(2030, 4, 15, 12),
    );
    await view.rerender(<ReminderDetailSheet {...props} reminder={{ ...firstReminder }} />);
    expect(view.getByLabelText('日時変更を完了')).toBeOnTheScreen();

    await view.rerender(<ReminderDetailSheet {...props} reminder={nextReminder} />);
    expect(view.queryByLabelText('日時変更を完了')).toBeNull();
    expect(props.onUpdateSchedule).not.toHaveBeenCalled();

    await fireEvent.press(view.getByLabelText('予定日時を編集'));
    await fireEvent.press(view.getByLabelText('日時変更を完了'));
    expect(props.onUpdateSchedule).toHaveBeenCalledTimes(1);
    expect(props.onUpdateSchedule).toHaveBeenCalledWith(
      nextReminder,
      expect.objectContaining({ targetDate: '2030-05-16', targetTime: '11:00' }),
    );
  });

  it('forwards settings previousNotifyTime to the schedule modal for expired reminders', async () => {
    const reminder = makeReminder();
    const view = await render(
      <ReminderDetailSheet
        reminder={reminder}
        previousNotifyTime="18:30"
        onClose={jest.fn()}
        onDelete={jest.fn()}
        onUpdateTitle={jest.fn()}
        onUpdateSchedule={jest.fn()}
      />,
    );

    await fireEvent.press(view.getByLabelText('予定日時を編集'));
    await fireEvent.press(view.getByLabelText('日付を変更'));
    await fireEvent(
      view.getByTestId('date-time-picker'),
      'change',
      { type: 'set' },
      new Date(2030, 4, 15, 12),
    );

    expect(
      view.getByLabelText('前日のお知らせも 5月14日（火） 18:30 に変わります'),
    ).toBeOnTheScreen();
  });
});

describe('ReminderDetailSheet title editing', () => {
  beforeEach(() => {
    mockPresentDetail.mockClear();
    mockDismissDetail.mockClear();
    mockOnDetailDismiss = undefined;
  });

  it('ignores a late endEditing event from the previous reminder after switching reminders', async () => {
    const firstReminder = makeReminder({ id: 'reminder-1', title: '銀行へ行く' });
    const nextReminder = makeReminder({ id: 'reminder-2', title: '図書館へ行く' });
    const props = {
      onClose: jest.fn(),
      onDelete: jest.fn(),
      onUpdateTitle: jest.fn(),
      onUpdateSchedule: jest.fn(),
    };

    const view = await render(<ReminderDetailSheet {...props} reminder={firstReminder} />);
    await fireEvent.press(view.getByLabelText('タイトルを編集'));

    const titleInput = view.getByLabelText('リマインダーのタイトル');
    const staleOnEndEditing = titleInput.props.onEndEditing as (event: {
      nativeEvent: { text: string };
    }) => void;

    await view.rerender(<ReminderDetailSheet {...props} reminder={nextReminder} />);
    expect(view.queryByLabelText('リマインダーのタイトル')).toBeNull();
    expect(view.getByText(nextReminder.title)).toBeOnTheScreen();

    await act(async () => {
      staleOnEndEditing({ nativeEvent: { text: '変更後のタイトル' } });
    });

    expect(props.onUpdateTitle).not.toHaveBeenCalled();

    await fireEvent.press(view.getByLabelText('タイトルを編集'));
    expect(view.getByLabelText('リマインダーのタイトル')).toBeOnTheScreen();

    await act(async () => {
      staleOnEndEditing({ nativeEvent: { text: '旧予定の遅延テキスト' } });
    });

    expect(props.onUpdateTitle).not.toHaveBeenCalled();
    expect(view.getByLabelText('リマインダーのタイトル')).toBeOnTheScreen();
  });

  it('does not apply stale async title save error or completion to the next reminder', async () => {
    const firstReminder = makeReminder({ id: 'reminder-1', title: '銀行へ行く' });
    const nextReminder = makeReminder({ id: 'reminder-2', title: '図書館へ行く' });
    let rejectFirstSave!: (error: unknown) => void;
    const firstSavePromise = new Promise<Reminder>((_resolve, reject) => {
      rejectFirstSave = reject;
    });
    const props = {
      onClose: jest.fn(),
      onDelete: jest.fn(),
      onUpdateTitle: jest.fn().mockReturnValueOnce(firstSavePromise),
      onUpdateSchedule: jest.fn(),
    };

    const view = await render(<ReminderDetailSheet {...props} reminder={firstReminder} />);
    await fireEvent.press(view.getByLabelText('タイトルを編集'));
    await act(async () => {
      fireEvent(view.getByLabelText('リマインダーのタイトル'), 'endEditing', {
        nativeEvent: { text: '銀行へ行く（変更）' },
      });
    });

    expect(props.onUpdateTitle).toHaveBeenCalledTimes(1);

    await view.rerender(<ReminderDetailSheet {...props} reminder={nextReminder} />);

    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      await act(async () => {
        rejectFirstSave(new Error('SQLITE_BUSY'));
        await firstSavePromise.catch(() => {});
      });
    } finally {
      warnSpy.mockRestore();
    }

    expect(view.queryByText('タイトルを保存できませんでした')).toBeNull();
    expect(view.getByText(nextReminder.title)).toBeOnTheScreen();
  });

  it('disables the delete button while title saving is in progress', async () => {
    const reminder = makeReminder({ id: 'reminder-1', title: '銀行へ行く' });
    let resolveSave!: (updated: Reminder) => void;
    const savePromise = new Promise<Reminder>((resolve) => {
      resolveSave = resolve;
    });
    const onUpdateTitle = jest.fn().mockReturnValueOnce(savePromise);
    const onDelete = jest.fn();

    const view = await render(
      <ReminderDetailSheet
        reminder={reminder}
        onClose={jest.fn()}
        onDelete={onDelete}
        onUpdateTitle={onUpdateTitle}
        onUpdateSchedule={jest.fn()}
      />,
    );

    await fireEvent.press(view.getByLabelText('タイトルを編集'));
    await act(async () => {
      fireEvent(view.getByLabelText('リマインダーのタイトル'), 'endEditing', {
        nativeEvent: { text: '郵便局へ行く' },
      });
    });

    const deleteButton = view.getByLabelText('このシャボン玉を削除する');
    expect(deleteButton).toBeDisabled();
    await fireEvent.press(deleteButton);
    expect(mockDismissDetail).not.toHaveBeenCalled();
    expect(onDelete).not.toHaveBeenCalled();

    const updatedReminder = { ...reminder, title: '郵便局へ行く' };
    await act(async () => {
      resolveSave(updatedReminder);
      await savePromise;
    });

    expect(view.getByLabelText('このシャボン玉を削除する')).not.toBeDisabled();
  });

  it('normalizes newlines in title input the same way as ReminderInputSheet', async () => {
    const reminder = makeReminder({ id: 'reminder-1', title: '銀行へ行く' });
    const updatedReminder = { ...reminder, title: '牛乳を 買う' };
    const onUpdateTitle = jest.fn().mockResolvedValueOnce(updatedReminder);

    const view = await render(
      <ReminderDetailSheet
        reminder={reminder}
        onClose={jest.fn()}
        onDelete={jest.fn()}
        onUpdateTitle={onUpdateTitle}
        onUpdateSchedule={jest.fn()}
      />,
    );

    await fireEvent.press(view.getByLabelText('タイトルを編集'));
    await act(async () => {
      fireEvent(view.getByLabelText('リマインダーのタイトル'), 'endEditing', {
        nativeEvent: { text: '  牛乳を\n買う\n  ' },
      });
    });

    expect(onUpdateTitle).toHaveBeenCalledTimes(1);
    expect(onUpdateTitle).toHaveBeenCalledWith(reminder, '牛乳を 買う');
  });

  it('retains the old title with a save error on failure and updates on retry', async () => {
    const initialReminder = makeReminder({
      id: 'reminder-1',
      title: '旧題',
      previousNotificationId: 'old-previous',
      targetNotificationId: 'old-target',
      status: 'active',
    });
    const updatedReminder = { ...initialReminder, title: '新題' };
    const onUpdateTitle = jest
      .fn()
      .mockRejectedValueOnce(new Error('target cancellation failed'))
      .mockResolvedValueOnce(updatedReminder);
    const props = {
      onClose: jest.fn(),
      onDelete: jest.fn(),
      onUpdateTitle,
      onUpdateSchedule: jest.fn(),
    };

    const view = await render(<ReminderDetailSheet {...props} reminder={initialReminder} />);

    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      await fireEvent.press(view.getByLabelText('タイトルを編集'));
      await act(async () => {
        fireEvent(view.getByLabelText('リマインダーのタイトル'), 'endEditing', {
          nativeEvent: { text: '新題' },
        });
      });

      await waitFor(() => {
        expect(view.getByText('タイトルを保存できませんでした')).toBeOnTheScreen();
        expect(view.getByText('旧題')).toBeOnTheScreen();
      });

      await view.rerender(
        <ReminderDetailSheet
          {...props}
          reminder={{ ...initialReminder, previousNotificationId: null }}
        />,
      );
      expect(view.getByText('タイトルを保存できませんでした')).toBeOnTheScreen();
      expect(view.getByText('旧題')).toBeOnTheScreen();
    } finally {
      warnSpy.mockRestore();
    }

    await fireEvent.press(view.getByLabelText('タイトルを編集'));
    expect(view.queryByText('タイトルを保存できませんでした')).toBeNull();
    await act(async () => {
      fireEvent(view.getByLabelText('リマインダーのタイトル'), 'endEditing', {
        nativeEvent: { text: '新題' },
      });
    });

    await view.rerender(<ReminderDetailSheet {...props} reminder={updatedReminder} />);
    await waitFor(() => {
      expect(onUpdateTitle).toHaveBeenCalledTimes(2);
      expect(view.queryByText('タイトルを保存できませんでした')).toBeNull();
      expect(view.getByText('新題')).toBeOnTheScreen();
    });
  });
});
