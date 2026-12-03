import { act, renderHook, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { PropsWithChildren } from 'react';

import type { Reminder, ReminderDepartureNotice } from '../domain/reminder';
import { departureNoticesQueryKey } from './reminderQueryMutations';
import { useRemindersQuery } from './useRemindersQuery';

let mockStoredNotices: ReminderDepartureNotice[] = [];
let mockStoredReminders: Reminder[] = [];
const mockReadReminders = jest.fn(async () => mockStoredReminders);
const mockReadNotices = jest.fn(async () => mockStoredNotices);
const mockAcknowledge = jest.fn(async (_ids: string[]) => {});
const mockUpdateTitle = jest.fn(
  async (_id: string, _title: string): Promise<Reminder | null> => null,
);
const mockServices = {
  reminders: {
    listVisible: () => mockReadReminders(),
    listDepartureNotices: () => mockReadNotices(),
    acknowledgeDepartureNotices: (ids: string[]) => mockAcknowledge(ids),
    updateTitle: (id: string, title: string) => mockUpdateTitle(id, title),
  },
};
jest.mock('../../../bootstrap/appServicesContext', () => ({ useAppServices: () => mockServices }));

async function setup() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  const wrapper = ({ children }: PropsWithChildren) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return { ...(await renderHook(() => useRemindersQuery(), { wrapper })), client };
}
const first = { id: 'first', title: '最初の泡', targetAt: '2030-05-12T09:00:00.000Z' };
const next = { ...first, id: 'next', title: '次の泡' };
const activeReminder: Reminder = {
  id: 'reminder-1',
  title: '旧題',
  allDay: false,
  targetAt: '2030-05-12T09:00:00.000Z',
  previousNotifyAt: '2030-05-11T20:00:00.000Z',
  targetNotifyAt: '2030-05-12T09:00:00.000Z',
  expiresAt: '2030-05-12T09:00:00.000Z',
  previousNotificationId: 'old-previous',
  targetNotificationId: 'old-target',
  status: 'active',
  createdAt: '2030-05-01T00:00:00.000Z',
  updatedAt: '2030-05-01T00:00:00.000Z',
};
beforeEach(() => {
  mockReadReminders.mockReset().mockImplementation(async () => mockStoredReminders);
  mockReadNotices.mockReset().mockImplementation(async () => mockStoredNotices);
  mockAcknowledge.mockReset().mockImplementation(async () => {});
  mockUpdateTitle.mockReset().mockImplementation(async () => null);
  mockStoredNotices = [first];
  mockStoredReminders = [];
});

test('acknowledging a shown batch preserves another departure that arrived while saving', async () => {
  let finish!: () => void;
  const saving = new Promise<void>((resolve) => {
    finish = resolve;
  });
  mockAcknowledge.mockImplementation(async (ids) => {
    await saving;
    mockStoredNotices = mockStoredNotices.filter((item) => !ids.includes(item.id));
  });
  const { result, client } = await setup();
  await waitFor(() => expect(result.current.departureNotices).toEqual([first]));
  let task!: Promise<void>;
  await act(() => {
    task = result.current.acknowledgeDepartureNotices(['first']);
  });
  await waitFor(() => expect(result.current.isAcknowledgingDepartures).toBe(true));
  await act(() => {
    mockStoredNotices = [first, next];
    client.setQueryData(departureNoticesQueryKey, mockStoredNotices);
  });
  await act(async () => {
    finish();
    await task;
  });
  await waitFor(() => expect(result.current.departureNotices).toEqual([next]));
  expect(mockAcknowledge).toHaveBeenCalledWith(['first']);
});

test('a failed acknowledgement preserves the notice and can be retried', async () => {
  mockAcknowledge.mockRejectedValueOnce(new Error('busy'));
  const { result } = await setup();
  await waitFor(() => expect(result.current.departureNotices).toEqual([first]));
  await act(async () => {
    await expect(result.current.acknowledgeDepartureNotices(['first'])).rejects.toThrow('busy');
  });
  expect(result.current.departureNotices).toEqual([first]);
  mockAcknowledge.mockImplementationOnce(async () => {
    mockStoredNotices = [];
  });
  await act(async () => {
    await result.current.acknowledgeDepartureNotices(['first']);
  });
  await waitFor(() => expect(result.current.departureNotices).toEqual([]));
});

test('a failed notice read is exposed and a later retry recovers the stored content', async () => {
  mockReadNotices.mockRejectedValueOnce(new Error('busy'));
  const { result } = await setup();
  await waitFor(() =>
    expect(result.current.departureNoticeError).toBe('空へかえった泡の案内を読み込めませんでした'),
  );
  await act(async () => {
    await result.current.refreshDepartureNotices();
  });
  await waitFor(() => expect(result.current.departureNotices).toEqual([first]));
  expect(result.current.departureNoticeError).toBeNull();
});

test('a failed title update keeps the old title in cache and a later retry applies the saved title', async () => {
  mockStoredReminders = [activeReminder];
  mockUpdateTitle.mockRejectedValueOnce(new Error('target cancellation failed'));
  const { result } = await setup();
  await waitFor(() => expect(result.current.reminders).toEqual([activeReminder]));

  await act(async () => {
    await expect(result.current.updateReminderTitle(activeReminder.id, '新題')).rejects.toThrow(
      'target cancellation failed',
    );
  });
  expect(result.current.reminders[0]?.title).toBe('旧題');

  const updatedReminder: Reminder = {
    ...activeReminder,
    title: '新題',
    previousNotificationId: 'new-previous',
    targetNotificationId: 'new-target',
  };
  mockUpdateTitle.mockImplementationOnce(async () => {
    mockStoredReminders = [updatedReminder];
    return updatedReminder;
  });

  await act(async () => {
    await result.current.updateReminderTitle(activeReminder.id, '新題');
  });
  await waitFor(() => expect(result.current.reminders).toEqual([updatedReminder]));
});

test('a failed title update resyncs cleared notification ids from storage into cache while rethrowing the error', async () => {
  mockStoredReminders = [activeReminder];
  const partialFailureReminder: Reminder = {
    ...activeReminder,
    previousNotificationId: null,
  };
  mockUpdateTitle.mockImplementationOnce(async () => {
    mockStoredReminders = [partialFailureReminder];
    throw new Error('target cancellation failed');
  });

  const { result } = await setup();
  await waitFor(() => expect(result.current.reminders).toEqual([activeReminder]));
  const initialReads = mockReadReminders.mock.calls.length;

  await act(async () => {
    await expect(result.current.updateReminderTitle(activeReminder.id, '新題')).rejects.toThrow(
      'target cancellation failed',
    );
  });

  await waitFor(() => {
    expect(mockReadReminders.mock.calls.length).toBeGreaterThan(initialReads);
    expect(result.current.reminders).toEqual([partialFailureReminder]);
  });
  expect(result.current.reminders[0]?.title).toBe('旧題');
  expect(result.current.reminders[0]?.previousNotificationId).toBeNull();
  expect(result.current.reminders[0]?.targetNotificationId).toBe('old-target');
});
