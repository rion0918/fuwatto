import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Reminder } from './reminder';
import { filterReminders, resolveReminderListFilter } from './reminderFilter';

const baseReminder: Reminder = {
  id: '1',
  title: 'Pay Rent',
  targetAt: '2026-07-13T08:00:00+09:00',
  previousNotifyAt: '2026-07-12T20:00:00+09:00',
  targetNotifyAt: '2026-07-13T08:00:00+09:00',
  expiresAt: '2026-07-13T23:59:59+09:00',
  previousNotificationId: null,
  targetNotificationId: null,
  status: 'active',
  createdAt: '2026-07-12T00:00:00+09:00',
  updatedAt: '2026-07-12T00:00:00+09:00',
};

test('list filter resolves past explicitly and falls back unsupported values to all', () => {
  assert.equal(resolveReminderListFilter('past'), 'past');
  assert.equal(resolveReminderListFilter(undefined), 'all');
  assert.equal(resolveReminderListFilter('all'), 'all');
  assert.equal(resolveReminderListFilter('today'), 'all');
  assert.equal(resolveReminderListFilter('tomorrow'), 'all');
  assert.equal(resolveReminderListFilter('week'), 'all');
  assert.equal(resolveReminderListFilter('unknown'), 'all');
  assert.equal(resolveReminderListFilter(['past']), 'all');
});

test('all view returns a shallow copy containing both upcoming and expired reminders', () => {
  const now = new Date('2026-07-13T12:00:00+09:00');
  const elapsed = { ...baseReminder, id: 'elapsed', expiresAt: now.toISOString() };
  const retained = { ...baseReminder, id: 'retained', status: 'expired' as const };
  const reminders = [baseReminder, elapsed, retained];

  const result = filterReminders(reminders, 'all', now);
  assert.notEqual(result, reminders);
  assert.deepEqual(result, reminders);
});

test('past view separates expired status and crossed deadlines from upcoming plans', () => {
  const now = new Date('2026-07-13T12:00:00+09:00');
  const elapsed = { ...baseReminder, id: 'elapsed', expiresAt: now.toISOString() };
  const retained = { ...baseReminder, id: 'retained', status: 'expired' as const };

  assert.deepEqual(filterReminders([baseReminder, elapsed, retained], 'past', now), [
    elapsed,
    retained,
  ]);
});
