import { sql } from 'drizzle-orm';
import { check, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const reminders = sqliteTable('reminders', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  allDay: integer('all_day', { mode: 'boolean' }).notNull().default(false),
  targetAt: text('target_at').notNull(),
  previousNotifyAt: text('previous_notify_at').notNull(),
  targetNotifyAt: text('target_notify_at').notNull(),
  expiresAt: text('expires_at').notNull(),
  previousNotificationId: text('previous_notification_id'),
  targetNotificationId: text('target_notification_id'),
  status: text('status', { enum: ['active', 'expired'] })
    .notNull()
    .default('active'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const reminderDepartures = sqliteTable('reminder_departures', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  allDay: integer('all_day', { mode: 'boolean' }).notNull().default(false),
  targetAt: text('target_at').notNull(),
});

export const reminderNotificationCancellations = sqliteTable(
  'reminder_notification_cancellations',
  {
    reminderId: text('reminder_id').notNull(),
    slot: text('slot', { enum: ['previous', 'target'] }).notNull(),
    notificationId: text('notification_id').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.reminderId, table.slot, table.notificationId] }),
    check('reminder_notification_cancellation_slot', sql`${table.slot} IN ('previous', 'target')`),
  ],
);

export const appSettings = sqliteTable('app_settings', {
  id: text('id').primaryKey(),
  previousNotifyTime: text('previous_notify_time').notNull().default('20:00'),
  allDayNotifyTime: text('all_day_notify_time').notNull().default('09:00'),
  defaultTargetTime: text('default_target_time').notNull().default('08:00'),
  noonTargetTime: text('noon_target_time').notNull().default('12:00'),
  eveningTargetTime: text('evening_target_time').notNull().default('18:00'),
  nightTargetTime: text('night_target_time').notNull().default('20:00'),
  autoDeleteEnabled: integer('auto_delete_enabled', { mode: 'boolean' }).notNull().default(true),
  notificationSoundEnabled: integer('notification_sound_enabled', { mode: 'boolean' })
    .notNull()
    .default(true),
  notificationPermissionIntroSeen: integer('notification_permission_intro_seen', {
    mode: 'boolean',
  })
    .notNull()
    .default(false),
  raiseToSpeakEnabled: integer('raise_to_speak_enabled', { mode: 'boolean' })
    .notNull()
    .default(false),
  raiseToSpeakIntroSeen: integer('raise_to_speak_intro_seen', { mode: 'boolean' })
    .notNull()
    .default(false),
  raiseToSpeakOnboardingCompleted: integer('raise_to_speak_onboarding_completed', {
    mode: 'boolean',
  })
    .notNull()
    .default(false),
  analyticsConsent: text('analytics_consent', {
    enum: ['unknown', 'granted', 'denied'],
  })
    .notNull()
    .default('unknown'),
  notificationChannelVersion: integer('notification_channel_version').notNull().default(0),
  homeViewMode: text('home_view_mode', { enum: ['bubble', 'list'] })
    .notNull()
    .default('bubble'),
  theme: text('theme', { enum: ['sky', 'lavender', 'mint'] })
    .notNull()
    .default('lavender'),
});

export const storeReviewState = sqliteTable('store_review_state', {
  id: text('id').primaryKey(),
  firstSeenAt: text('first_seen_at'),
  successCount: integer('success_count').notNull().default(0),
  promptCount: integer('prompt_count').notNull().default(0),
  lastPromptAt: text('last_prompt_at'),
});

export type ReminderRow = typeof reminders.$inferSelect;
export type NewReminderRow = typeof reminders.$inferInsert;
export type AppSettingsRow = typeof appSettings.$inferSelect;
export type NewAppSettingsRow = typeof appSettings.$inferInsert;
export type StoreReviewStateRow = typeof storeReviewState.$inferSelect;
export type NewStoreReviewStateRow = typeof storeReviewState.$inferInsert;
