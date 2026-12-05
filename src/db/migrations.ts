export type MigrationDatabase = {
  execAsync(sql: string): Promise<unknown>;
  getFirstAsync<T>(sql: string): Promise<T | null>;
  getAllAsync<T>(sql: string): Promise<T[]>;
};

const CURRENT_DATABASE_VERSION = 9;
const ADD_HOME_VIEW_MODE =
  "ALTER TABLE app_settings ADD COLUMN home_view_mode TEXT NOT NULL DEFAULT 'bubble';";

async function repairCurrentSchema(database: MigrationDatabase) {
  const reminderColumns = await database.getAllAsync<{ name: string }>(
    'PRAGMA table_info(reminders)',
  );
  if (!reminderColumns.some((column) => column.name === 'all_day')) {
    await database.execAsync(
      'ALTER TABLE reminders ADD COLUMN all_day INTEGER NOT NULL DEFAULT 0;',
    );
  }

  let settingsColumns = await database.getAllAsync<{ name: string }>(
    'PRAGMA table_info(app_settings)',
  );
  const settingsRepairs = [
    [
      'analytics_consent',
      "ALTER TABLE app_settings ADD COLUMN analytics_consent TEXT NOT NULL DEFAULT 'unknown';",
    ],
    [
      'notification_channel_version',
      'ALTER TABLE app_settings ADD COLUMN notification_channel_version INTEGER NOT NULL DEFAULT 0;',
    ],
    [
      'all_day_notify_time',
      "ALTER TABLE app_settings ADD COLUMN all_day_notify_time TEXT NOT NULL DEFAULT '09:00';",
    ],
    [
      'raise_to_speak_onboarding_completed',
      'ALTER TABLE app_settings ADD COLUMN raise_to_speak_onboarding_completed INTEGER NOT NULL DEFAULT 0;',
    ],
    ['home_view_mode', ADD_HOME_VIEW_MODE],
  ] as const;

  for (const [name, statement] of settingsRepairs) {
    if (settingsColumns.some((column) => column.name === name)) continue;
    await database.execAsync(statement);
    settingsColumns = [...settingsColumns, { name }];
  }
}

export async function runDatabaseMigrations(database: MigrationDatabase) {
  const result = await database.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  const initialVersion = result?.user_version ?? 0;
  let version = initialVersion;
  if (version >= 8) {
    await repairCurrentSchema(database);
    if (version < CURRENT_DATABASE_VERSION) {
      await database.execAsync(`PRAGMA user_version = ${CURRENT_DATABASE_VERSION};`);
    }
    return;
  }

  const initialSettingsColumns = await database.getAllAsync<{ name: string }>(
    'PRAGMA table_info(app_settings)',
  );
  const isExistingDatabase = initialVersion >= 1 || initialSettingsColumns.length > 0;

  if (version < 1) {
    await database.execAsync(`
      PRAGMA journal_mode = DELETE;

      CREATE TABLE IF NOT EXISTS reminders (
        id TEXT PRIMARY KEY NOT NULL,
        title TEXT NOT NULL,
        target_at TEXT NOT NULL,
        previous_notify_at TEXT NOT NULL,
        target_notify_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        previous_notification_id TEXT,
        target_notification_id TEXT,
        status TEXT NOT NULL DEFAULT 'active',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS app_settings (
        id TEXT PRIMARY KEY NOT NULL,
        previous_notify_time TEXT NOT NULL DEFAULT '20:00',
        default_target_time TEXT NOT NULL DEFAULT '08:00',
        auto_delete_enabled INTEGER NOT NULL DEFAULT 1,
        notification_sound_enabled INTEGER NOT NULL DEFAULT 1,
        notification_permission_intro_seen INTEGER NOT NULL DEFAULT 0,
        analytics_consent TEXT NOT NULL DEFAULT 'unknown',
        theme TEXT NOT NULL DEFAULT 'lavender'
      );

      PRAGMA user_version = 1;
    `);
    version = 1;
  }

  if (version < 2) {
    const columns = await database.getAllAsync<{ name: string }>('PRAGMA table_info(app_settings)');
    if (!columns.some((column) => column.name === 'notification_sound_enabled')) {
      await database.execAsync(`
        ALTER TABLE app_settings
        ADD COLUMN notification_sound_enabled INTEGER NOT NULL DEFAULT 1;
      `);
    }
    await database.execAsync(`PRAGMA user_version = 2;`);
    version = 2;
  }

  if (version < 3) {
    const columns = await database.getAllAsync<{ name: string }>('PRAGMA table_info(app_settings)');
    const newColumns = [
      ['noon_target_time', "TEXT NOT NULL DEFAULT '12:00'"] as const,
      ['evening_target_time', "TEXT NOT NULL DEFAULT '18:00'"] as const,
      ['night_target_time', "TEXT NOT NULL DEFAULT '20:00'"] as const,
    ];

    for (const [name, definition] of newColumns) {
      if (columns.some((column) => column.name === name)) {
        continue;
      }

      await database.execAsync(`
        ALTER TABLE app_settings
        ADD COLUMN ${name} ${definition};
      `);
    }
    await database.execAsync(`PRAGMA user_version = 3;`);
    version = 3;
  }

  if (version < 4) {
    const columns = await database.getAllAsync<{ name: string }>('PRAGMA table_info(app_settings)');
    const newColumns = [
      ['raise_to_speak_enabled', 'INTEGER NOT NULL DEFAULT 0'] as const,
      ['raise_to_speak_intro_seen', 'INTEGER NOT NULL DEFAULT 0'] as const,
    ];

    for (const [name, definition] of newColumns) {
      if (columns.some((column) => column.name === name)) {
        continue;
      }

      await database.execAsync(`
        ALTER TABLE app_settings
        ADD COLUMN ${name} ${definition};
      `);
    }
    await database.execAsync(`PRAGMA user_version = 4;`);
    version = 4;
  }

  const columns = await database.getAllAsync<{ name: string }>('PRAGMA table_info(app_settings)');
  if (!columns.some((column) => column.name === 'analytics_consent')) {
    await database.execAsync(`
      ALTER TABLE app_settings
      ADD COLUMN analytics_consent TEXT NOT NULL DEFAULT 'unknown';
    `);
  }
  await database.execAsync(`PRAGMA user_version = 5;`);

  const currentColumns = await database.getAllAsync<{ name: string }>(
    'PRAGMA table_info(app_settings)',
  );
  if (!currentColumns.some((column) => column.name === 'notification_channel_version')) {
    await database.execAsync(`
      ALTER TABLE app_settings
      ADD COLUMN notification_channel_version INTEGER NOT NULL DEFAULT 0;
    `);
  }
  await database.execAsync(`PRAGMA user_version = 6;`);

  if (version < 7) {
    const reminderColumns = await database.getAllAsync<{ name: string }>(
      'PRAGMA table_info(reminders)',
    );
    if (!reminderColumns.some((column) => column.name === 'all_day')) {
      await database.execAsync(
        'ALTER TABLE reminders ADD COLUMN all_day INTEGER NOT NULL DEFAULT 0;',
      );
    }
    const settingsColumns = await database.getAllAsync<{ name: string }>(
      'PRAGMA table_info(app_settings)',
    );
    if (!settingsColumns.some((column) => column.name === 'all_day_notify_time')) {
      await database.execAsync(
        "ALTER TABLE app_settings ADD COLUMN all_day_notify_time TEXT NOT NULL DEFAULT '09:00';",
      );
    }
    await database.execAsync(`PRAGMA user_version = 7;`);
    version = 7;
  }

  if (version < 8) {
    const settingsColumns = await database.getAllAsync<{ name: string }>(
      'PRAGMA table_info(app_settings)',
    );
    if (!settingsColumns.some((column) => column.name === 'raise_to_speak_onboarding_completed')) {
      await database.execAsync(
        'ALTER TABLE app_settings ADD COLUMN raise_to_speak_onboarding_completed INTEGER NOT NULL DEFAULT 0;',
      );
    }
    if (isExistingDatabase) {
      await database.execAsync('UPDATE app_settings SET raise_to_speak_onboarding_completed = 1;');
    }
    await database.execAsync(`PRAGMA user_version = 8;`);
  }

  const settingsColumns = await database.getAllAsync<{ name: string }>(
    'PRAGMA table_info(app_settings)',
  );
  if (!settingsColumns.some((column) => column.name === 'home_view_mode')) {
    await database.execAsync(ADD_HOME_VIEW_MODE);
  }
  const onboardingCompletedValue = isExistingDatabase ? 1 : 0;
  await database.execAsync(`
    INSERT OR IGNORE INTO app_settings (
      id,
      previous_notify_time,
      all_day_notify_time,
      default_target_time,
      noon_target_time,
      evening_target_time,
      night_target_time,
      auto_delete_enabled,
      raise_to_speak_enabled,
      raise_to_speak_intro_seen,
      raise_to_speak_onboarding_completed,
      analytics_consent,
      notification_channel_version,
      theme
    ) VALUES ('default', '20:00', '09:00', '08:00', '12:00', '18:00', '20:00', 1, 0, 0, ${onboardingCompletedValue}, 'unknown', 0, 'lavender');
  `);
  await database.execAsync(`PRAGMA user_version = ${CURRENT_DATABASE_VERSION};`);
}
