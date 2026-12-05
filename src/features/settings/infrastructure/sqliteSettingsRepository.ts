import { eq } from 'drizzle-orm';

import { db } from '../../../db/client';
import { appSettings, type AppSettingsRow, type NewAppSettingsRow } from '../../../db/schema';
import { coerceAppTheme } from '../../../shared/domain/appTheme';
import { isTimeString } from '../../../shared/utils/time';
import type { SettingsRepository } from '../application/settingsRepository';
import {
  DEFAULT_ANALYTICS_SETTINGS,
  DEFAULT_QUICK_ADD_PRESET_TIMES,
  DEFAULT_NOTIFICATION_PERMISSION_SETTINGS,
  DEFAULT_RAISE_TO_SPEAK_SETTINGS,
  resolveQuickAddPresetTimes,
  type AppSettings,
  type QuickAddPresetTimes,
} from '../domain/appSettings';

const DEFAULT_SETTINGS_ID = 'default';
const defaultSettings: NewAppSettingsRow = {
  id: DEFAULT_SETTINGS_ID,
  previousNotifyTime: '20:00',
  allDayNotifyTime: '09:00',
  ...DEFAULT_QUICK_ADD_PRESET_TIMES,
  autoDeleteEnabled: true,
  ...DEFAULT_NOTIFICATION_PERMISSION_SETTINGS,
  ...DEFAULT_RAISE_TO_SPEAK_SETTINGS,
  ...DEFAULT_ANALYTICS_SETTINGS,
  theme: 'lavender',
  homeViewMode: 'bubble',
};

type CurrentAppSettingsRow = Omit<
  AppSettingsRow,
  'notificationSoundEnabled' | 'notificationChannelVersion'
>;

function toDomain(row: CurrentAppSettingsRow): AppSettings {
  return {
    id: row.id,
    previousNotifyTime: row.previousNotifyTime,
    allDayNotifyTime: row.allDayNotifyTime,
    defaultTargetTime: row.defaultTargetTime,
    noonTargetTime: row.noonTargetTime,
    eveningTargetTime: row.eveningTargetTime,
    nightTargetTime: row.nightTargetTime,
    autoDeleteEnabled: row.autoDeleteEnabled,
    notificationPermissionIntroSeen: row.notificationPermissionIntroSeen,
    raiseToSpeakEnabled: row.raiseToSpeakEnabled,
    raiseToSpeakIntroSeen: row.raiseToSpeakIntroSeen,
    raiseToSpeakOnboardingCompleted: row.raiseToSpeakOnboardingCompleted,
    analyticsConsent: row.analyticsConsent,
    theme: coerceAppTheme(row.theme),
    homeViewMode: row.homeViewMode === 'list' ? 'list' : 'bubble',
  };
}

function readSettings() {
  const row = db
    .select({
      id: appSettings.id,
      previousNotifyTime: appSettings.previousNotifyTime,
      allDayNotifyTime: appSettings.allDayNotifyTime,
      defaultTargetTime: appSettings.defaultTargetTime,
      noonTargetTime: appSettings.noonTargetTime,
      eveningTargetTime: appSettings.eveningTargetTime,
      nightTargetTime: appSettings.nightTargetTime,
      autoDeleteEnabled: appSettings.autoDeleteEnabled,
      notificationPermissionIntroSeen: appSettings.notificationPermissionIntroSeen,
      raiseToSpeakEnabled: appSettings.raiseToSpeakEnabled,
      raiseToSpeakIntroSeen: appSettings.raiseToSpeakIntroSeen,
      raiseToSpeakOnboardingCompleted: appSettings.raiseToSpeakOnboardingCompleted,
      analyticsConsent: appSettings.analyticsConsent,
      theme: appSettings.theme,
      homeViewMode: appSettings.homeViewMode,
    })
    .from(appSettings)
    .where(eq(appSettings.id, DEFAULT_SETTINGS_ID))
    .get();
  if (row) return toDomain(row);

  db.insert(appSettings).values(defaultSettings).run();
  return toDomain(defaultSettings as CurrentAppSettingsRow);
}

export const sqliteSettingsRepository: SettingsRepository = {
  async get() {
    return readSettings();
  },
  async update(input) {
    const current = readSettings();
    const presetInput: QuickAddPresetTimes = {
      defaultTargetTime: input.defaultTargetTime ?? current.defaultTargetTime,
      noonTargetTime: input.noonTargetTime ?? current.noonTargetTime,
      eveningTargetTime: input.eveningTargetTime ?? current.eveningTargetTime,
      nightTargetTime: input.nightTargetTime ?? current.nightTargetTime,
    };
    const nextPresetTimes = resolveQuickAddPresetTimes(
      {
        defaultTargetTime: current.defaultTargetTime,
        noonTargetTime: current.noonTargetTime,
        eveningTargetTime: current.eveningTargetTime,
        nightTargetTime: current.nightTargetTime,
      },
      presetInput,
    );
    const next: AppSettings = {
      ...current,
      previousNotifyTime:
        input.previousNotifyTime && isTimeString(input.previousNotifyTime)
          ? input.previousNotifyTime
          : current.previousNotifyTime,
      allDayNotifyTime:
        input.allDayNotifyTime && isTimeString(input.allDayNotifyTime)
          ? input.allDayNotifyTime
          : current.allDayNotifyTime,
      ...nextPresetTimes,
      autoDeleteEnabled: input.autoDeleteEnabled ?? current.autoDeleteEnabled,
      notificationPermissionIntroSeen:
        input.notificationPermissionIntroSeen ?? current.notificationPermissionIntroSeen,
      raiseToSpeakEnabled: input.raiseToSpeakEnabled ?? current.raiseToSpeakEnabled,
      raiseToSpeakIntroSeen: input.raiseToSpeakIntroSeen ?? current.raiseToSpeakIntroSeen,
      raiseToSpeakOnboardingCompleted:
        input.raiseToSpeakOnboardingCompleted ?? current.raiseToSpeakOnboardingCompleted,
      analyticsConsent: input.analyticsConsent ?? current.analyticsConsent,
      theme: input.theme ?? current.theme,
      homeViewMode: input.homeViewMode ?? current.homeViewMode,
    };
    db.update(appSettings)
      .set({
        previousNotifyTime: next.previousNotifyTime,
        allDayNotifyTime: next.allDayNotifyTime,
        defaultTargetTime: next.defaultTargetTime,
        noonTargetTime: next.noonTargetTime,
        eveningTargetTime: next.eveningTargetTime,
        nightTargetTime: next.nightTargetTime,
        autoDeleteEnabled: next.autoDeleteEnabled,
        notificationPermissionIntroSeen: next.notificationPermissionIntroSeen,
        raiseToSpeakEnabled: next.raiseToSpeakEnabled,
        raiseToSpeakIntroSeen: next.raiseToSpeakIntroSeen,
        raiseToSpeakOnboardingCompleted: next.raiseToSpeakOnboardingCompleted,
        analyticsConsent: next.analyticsConsent,
        theme: next.theme,
        homeViewMode: input.homeViewMode,
      })
      .where(eq(appSettings.id, DEFAULT_SETTINGS_ID))
      .run();
    return next;
  },
};
