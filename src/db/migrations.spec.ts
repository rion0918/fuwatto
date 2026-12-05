import assert from 'node:assert/strict';
import { test } from 'node:test';

import { runDatabaseMigrations, type MigrationDatabase } from './migrations';

function makeDatabase(userVersion: number, columns: string[] = []) {
  const statements: string[] = [];
  let version = userVersion;
  const currentColumns = [...columns];
  const database: MigrationDatabase = {
    execAsync: async (sql) => {
      statements.push(sql);
      const match = sql.match(/PRAGMA user_version = (\d+)/);
      if (match) version = Number(match[1]);

      const addedColumn = sql.match(/ADD COLUMN (\w+)/);
      if (addedColumn) currentColumns.push(addedColumn[1]);
    },
    getFirstAsync: async <T>() => ({ user_version: version }) as T,
    getAllAsync: async <T>() => currentColumns.map((name) => ({ name })) as T[],
  };

  return { database, statements, getVersion: () => version };
}

test('fresh database runs sequential migrations and records the current version', async () => {
  const fake = makeDatabase(0);
  await runDatabaseMigrations(fake.database);
  assert.equal(fake.getVersion(), 9);
  assert.match(fake.statements.join('\n'), /CREATE TABLE IF NOT EXISTS reminders/);
  assert.match(fake.statements.join('\n'), /ADD COLUMN noon_target_time/);
  assert.match(fake.statements.join('\n'), /ADD COLUMN evening_target_time/);
  assert.match(fake.statements.join('\n'), /ADD COLUMN night_target_time/);
  assert.match(fake.statements.join('\n'), /ADD COLUMN raise_to_speak_enabled/);
  assert.match(fake.statements.join('\n'), /ADD COLUMN raise_to_speak_intro_seen/);
  assert.match(
    fake.statements.join('\n'),
    /ADD COLUMN analytics_consent TEXT NOT NULL DEFAULT 'unknown'/,
  );
  assert.match(
    fake.statements.join('\n'),
    /ADD COLUMN notification_channel_version INTEGER NOT NULL DEFAULT 0/,
  );
  assert.match(fake.statements.join('\n'), /ADD COLUMN all_day_notify_time/);
  assert.match(
    fake.statements.join('\n'),
    /ADD COLUMN raise_to_speak_onboarding_completed INTEGER NOT NULL DEFAULT 0/,
  );
  assert.match(fake.statements.join('\n'), /theme TEXT NOT NULL DEFAULT 'lavender'/);
  assert.match(fake.statements.join('\n'), /0, 0, 0, 'unknown', 0, 'lavender'/);
  assert.doesNotMatch(
    fake.statements.join('\n'),
    /UPDATE app_settings SET raise_to_speak_onboarding_completed = 1/,
  );
  assert.match(
    fake.statements.join('\n'),
    /ADD COLUMN home_view_mode TEXT NOT NULL DEFAULT 'bubble'/,
  );
});

test('legacy database adds the notification sound column once', async () => {
  const fake = makeDatabase(1, ['id', 'theme']);
  await runDatabaseMigrations(fake.database);
  assert.equal(fake.getVersion(), 9);
  assert.equal(
    fake.statements.filter((statement) =>
      statement.includes('ADD COLUMN notification_sound_enabled'),
    ).length,
    1,
  );
  assert.equal(
    fake.statements.filter((statement) => statement.includes('ADD COLUMN noon_target_time')).length,
    1,
  );
});

test('migration from v8 adds home view mode only once', async () => {
  const fake = makeDatabase(8, [
    'id',
    'notification_sound_enabled',
    'noon_target_time',
    'evening_target_time',
    'night_target_time',
    'raise_to_speak_enabled',
    'raise_to_speak_intro_seen',
    'raise_to_speak_onboarding_completed',
    'notification_permission_intro_seen',
    'analytics_consent',
    'notification_channel_version',
    'all_day',
    'all_day_notify_time',
  ]);
  await runDatabaseMigrations(fake.database);
  assert.deepEqual(fake.statements, [
    "ALTER TABLE app_settings ADD COLUMN home_view_mode TEXT NOT NULL DEFAULT 'bubble';",
    'PRAGMA user_version = 9;',
  ]);
  await runDatabaseMigrations(fake.database);
  assert.equal(fake.statements.length, 2);
});

test('current database repairs a missing all-day reminder column', async () => {
  const fake = makeTableAwareDatabase(9, {
    reminders: ['id'],
    app_settings: [
      'id',
      'analytics_consent',
      'notification_channel_version',
      'all_day_notify_time',
      'raise_to_speak_onboarding_completed',
    ],
  });

  await runDatabaseMigrations(fake.database);

  assert.equal(fake.getVersion(), 9);
  assert.deepEqual(fake.getColumns('reminders'), ['id', 'all_day']);
  assert.deepEqual(fake.getColumns('app_settings'), [
    'id',
    'analytics_consent',
    'notification_channel_version',
    'all_day_notify_time',
    'raise_to_speak_onboarding_completed',
    'home_view_mode',
  ]);
});

test('current database repairs missing all-day settings and compatibility columns', async () => {
  const fake = makeTableAwareDatabase(9, {
    reminders: ['id', 'all_day'],
    app_settings: ['id'],
  });

  await runDatabaseMigrations(fake.database);

  assert.equal(fake.getVersion(), 9);
  assert.deepEqual(fake.getColumns('reminders'), ['id', 'all_day']);
  assert.deepEqual(fake.getColumns('app_settings'), [
    'id',
    'analytics_consent',
    'notification_channel_version',
    'all_day_notify_time',
    'raise_to_speak_onboarding_completed',
    'home_view_mode',
  ]);
});

test('legacy version 5 database repairs a missing analytics consent column', async () => {
  const fake = makeDatabase(5, [
    'id',
    'notification_sound_enabled',
    'noon_target_time',
    'evening_target_time',
    'night_target_time',
    'raise_to_speak_enabled',
    'raise_to_speak_intro_seen',
    'notification_permission_intro_seen',
  ]);

  await runDatabaseMigrations(fake.database);

  assert.equal(fake.getVersion(), 9);
  assert.equal(
    fake.statements.filter((statement) => statement.includes('ADD COLUMN analytics_consent'))
      .length,
    1,
  );
  assert.match(
    fake.statements.join('\n'),
    /ADD COLUMN notification_channel_version INTEGER NOT NULL DEFAULT 0/,
  );
});

test('v2 database adds all quick-add preset columns with current defaults', async () => {
  const fake = makeDatabase(2, ['id', 'notification_sound_enabled']);
  await runDatabaseMigrations(fake.database);

  assert.equal(fake.getVersion(), 9);
  const migration = fake.statements.join('\n');
  assert.match(migration, /ADD COLUMN noon_target_time TEXT NOT NULL DEFAULT '12:00'/);
  assert.match(migration, /ADD COLUMN evening_target_time TEXT NOT NULL DEFAULT '18:00'/);
  assert.match(migration, /ADD COLUMN night_target_time TEXT NOT NULL DEFAULT '20:00'/);
});

test('v3 database adds raise-to-speak settings disabled by default', async () => {
  const fake = makeDatabase(3, [
    'id',
    'notification_sound_enabled',
    'noon_target_time',
    'evening_target_time',
    'night_target_time',
  ]);
  await runDatabaseMigrations(fake.database);

  assert.equal(fake.getVersion(), 9);
  const migration = fake.statements.join('\n');
  assert.match(migration, /ADD COLUMN raise_to_speak_enabled INTEGER NOT NULL DEFAULT 0/);
  assert.match(migration, /ADD COLUMN raise_to_speak_intro_seen INTEGER NOT NULL DEFAULT 0/);
});

test('v4 database adds analytics consent and leaves notification compatibility to database startup', async () => {
  const fake = makeDatabase(4, [
    'id',
    'notification_sound_enabled',
    'noon_target_time',
    'evening_target_time',
    'night_target_time',
    'raise_to_speak_enabled',
    'raise_to_speak_intro_seen',
  ]);
  await runDatabaseMigrations(fake.database);

  assert.equal(fake.getVersion(), 9);
  assert.match(
    fake.statements.join('\n'),
    /ADD COLUMN analytics_consent TEXT NOT NULL DEFAULT 'unknown'/,
  );
  assert.match(fake.statements.join('\n'), /PRAGMA user_version = 6/);
});

test('existing v7 database with zero reminders marks raise-to-speak onboarding completed without changing existing flags', async () => {
  const fake = makeTableAwareDatabase(7, {
    reminders: ['id', 'all_day'],
    app_settings: [
      'id',
      'analytics_consent',
      'notification_channel_version',
      'all_day_notify_time',
      'raise_to_speak_enabled',
      'raise_to_speak_intro_seen',
    ],
  });

  await runDatabaseMigrations(fake.database);

  assert.equal(fake.getVersion(), 9);
  assert.ok(fake.getColumns('app_settings').includes('raise_to_speak_onboarding_completed'));
  const migrationSql = fake.statements.join('\n');
  assert.match(migrationSql, /UPDATE app_settings SET raise_to_speak_onboarding_completed = 1;/);
  assert.doesNotMatch(migrationSql, /SET raise_to_speak_enabled/);
  assert.doesNotMatch(migrationSql, /SET raise_to_speak_intro_seen/);
  assert.match(migrationSql, /0, 0, 1, 'unknown', 0, 'lavender'/);
});

test('existing app_settings table at user_version 0 is treated as an existing database for onboarding', async () => {
  const fake = makeTableAwareDatabase(0, {
    reminders: ['id'],
    app_settings: ['id', 'theme'],
  });

  await runDatabaseMigrations(fake.database);

  assert.equal(fake.getVersion(), 9);
  assert.match(
    fake.statements.join('\n'),
    /UPDATE app_settings SET raise_to_speak_onboarding_completed = 1;/,
  );
});

function makeTableAwareDatabase(
  userVersion: number,
  initialColumns: Record<'reminders' | 'app_settings', string[]>,
) {
  let version = userVersion;
  const columns = {
    reminders: [...initialColumns.reminders],
    app_settings: [...initialColumns.app_settings],
  };
  const statements: string[] = [];
  const database: MigrationDatabase = {
    execAsync: async (sql) => {
      statements.push(sql);
      const versionMatch = sql.match(/PRAGMA user_version = (\d+)/);
      if (versionMatch) version = Number(versionMatch[1]);

      const columnMatch = sql.match(/ALTER TABLE (reminders|app_settings)\s+ADD COLUMN (\w+)/);
      if (columnMatch) columns[columnMatch[1] as keyof typeof columns].push(columnMatch[2]);
    },
    getFirstAsync: async <T>() => ({ user_version: version }) as T,
    getAllAsync: async <T>(sql: string) => {
      const table = sql.match(/table_info\((reminders|app_settings)\)/)?.[1] as
        keyof typeof columns | undefined;
      return (table ? columns[table] : []).map((name) => ({ name })) as T[];
    },
  };

  return {
    database,
    statements,
    getVersion: () => version,
    getColumns: (table: keyof typeof columns) => columns[table],
  };
}
