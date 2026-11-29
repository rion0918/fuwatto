import { isReminderExpired, type Reminder } from './reminder';

export type ReminderListFilter = 'all' | 'past';

export function resolveReminderListFilter(filter?: string | string[]): ReminderListFilter {
  return filter === 'past' ? 'past' : 'all';
}

export function filterReminders(
  reminders: Reminder[],
  filter: ReminderListFilter,
  now = new Date(),
) {
  if (filter === 'past') {
    return reminders.filter((reminder) => isReminderExpired(reminder, now));
  }

  return [...reminders];
}
