import { drizzle } from 'drizzle-orm/expo-sqlite';
import * as SQLite from 'expo-sqlite';
import { Paths } from 'expo-file-system';

import * as schema from './schema';
import { runDatabaseMigrations, type MigrationDatabase } from './migrations';

export const POP_REMINDER_DATABASE_NAME = 'pop_reminder.db';
const NOTIFICATION_PERMISSION_DATABASE_VERSION = 6;

export function getPopReminderDatabaseDirectory() {
  return `${Paths.document.uri}SQLite`;
}

export function openPopReminderDatabase() {
  const databaseDirectory = getPopReminderDatabaseDirectory();
  return SQLite.openDatabaseSync(POP_REMINDER_DATABASE_NAME, undefined, databaseDirectory);
}

const sqlite = openPopReminderDatabase();

export function getPopReminderDatabaseInfo() {
  return {
    name: POP_REMINDER_DATABASE_NAME,
    directory: getPopReminderDatabaseDirectory() ?? 'default',
    path: sqlite.databasePath,
  };
}

export const db = drizzle(sqlite, { schema });

async function initializeNotificationPermissionCompatibility(database: MigrationDatabase) {
  const result = await database.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  const version = result?.user_version ?? 0;
  const columns = await database.getAllAsync<{ name: string }>('PRAGMA table_info(app_settings)');
  const needsNotificationPermissionColumn = !columns.some(
    (column) => column.name === 'notification_permission_intro_seen',
  );
  const needsAnalyticsConsentColumn = !columns.some(
    (column) => column.name === 'analytics_consent',
  );
  const needsNotificationChannelVersionColumn = !columns.some(
    (column) => column.name === 'notification_channel_version',
  );
  if (
    version >= NOTIFICATION_PERMISSION_DATABASE_VERSION &&
    !needsNotificationPermissionColumn &&
    !needsAnalyticsConsentColumn &&
    !needsNotificationChannelVersionColumn
  ) {
    return;
  }

  if (needsNotificationPermissionColumn) {
    await database.execAsync(`
      ALTER TABLE app_settings
      ADD COLUMN notification_permission_intro_seen INTEGER NOT NULL DEFAULT 0;
    `);
  }

  if (needsAnalyticsConsentColumn) {
    await database.execAsync(`
      ALTER TABLE app_settings
      ADD COLUMN analytics_consent TEXT NOT NULL DEFAULT 'unknown';
    `);
  }

  if (needsNotificationChannelVersionColumn) {
    await database.execAsync(`
      ALTER TABLE app_settings
      ADD COLUMN notification_channel_version INTEGER NOT NULL DEFAULT 0;
    `);
  }

  if (version < NOTIFICATION_PERMISSION_DATABASE_VERSION) {
    await database.execAsync(`PRAGMA user_version = 6;`);
  }
  await database.execAsync(`
    INSERT OR IGNORE INTO app_settings (
      id,
      previous_notify_time,
      default_target_time,
      noon_target_time,
      evening_target_time,
      night_target_time,
      auto_delete_enabled,
      notification_permission_intro_seen,
      raise_to_speak_enabled,
      raise_to_speak_intro_seen,
      analytics_consent,
      notification_channel_version,
      theme
    ) VALUES ('default', '20:00', '08:00', '12:00', '18:00', '20:00', 1, 0, 0, 0, 'unknown', 0, 'lavender');
  `);
}

const initializationTasks = new WeakMap<MigrationDatabase, Promise<void>>();

export function initializeDatabase(database: MigrationDatabase = sqlite): Promise<void> {
  const existing = initializationTasks.get(database);
  if (existing) return existing;
  const task = initializeDatabaseConnection(database).catch((error) => {
    initializationTasks.delete(database);
    throw error;
  });
  initializationTasks.set(database, task);
  return task;
}

async function initializeDatabaseConnection(database: MigrationDatabase) {
  try {
    await runDatabaseMigrations(database);
    await database.execAsync(`
      CREATE TABLE IF NOT EXISTS reminder_departures (
        id TEXT PRIMARY KEY NOT NULL,
        title TEXT NOT NULL,
        all_day INTEGER NOT NULL DEFAULT 0,
        target_at TEXT NOT NULL
      );
    `);
    await database.execAsync(`
      CREATE TABLE IF NOT EXISTS reminder_notification_cancellations (
        reminder_id TEXT NOT NULL,
        slot TEXT NOT NULL CONSTRAINT reminder_notification_cancellation_slot CHECK (slot IN ('previous', 'target')),
        notification_id TEXT NOT NULL,
        PRIMARY KEY (reminder_id, slot, notification_id)
      );
    `);
    await database.execAsync(`
      CREATE TABLE IF NOT EXISTS store_review_state (
        id TEXT PRIMARY KEY NOT NULL,
        first_seen_at TEXT,
        success_count INTEGER NOT NULL DEFAULT 0,
        prompt_count INTEGER NOT NULL DEFAULT 0,
        last_prompt_at TEXT
      );
    `);
    await initializeNotificationPermissionCompatibility(database);
  } catch (error) {
    console.warn('[DB] Failed to initialize database', {
      ...getPopReminderDatabaseInfo(),
      error,
    });
    throw error;
  }
}
