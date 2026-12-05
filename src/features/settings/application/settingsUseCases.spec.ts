import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { AppSettings, UpdateAppSettingsInput } from '../domain/appSettings';
import { createSettingsUseCases } from './settingsUseCases';

const baseSettings: AppSettings = {
  id: 'default',
  homeViewMode: 'bubble',
  previousNotifyTime: '20:00',
  defaultTargetTime: '08:00',
  noonTargetTime: '12:00',
  eveningTargetTime: '18:00',
  nightTargetTime: '20:00',
  autoDeleteEnabled: true,
  notificationPermissionIntroSeen: false,
  raiseToSpeakEnabled: false,
  raiseToSpeakIntroSeen: false,
  raiseToSpeakOnboardingCompleted: false,
  analyticsConsent: 'unknown',
  theme: 'lavender',
};

function createDependencies(options?: {
  update?: (input: UpdateAppSettingsInput) => Promise<AppSettings>;
  setCaptureEnabled?: (enabled: boolean) => Promise<boolean>;
}) {
  const events: string[] = [];
  let settings = baseSettings;

  return {
    events,
    dependencies: {
      settings: {
        async get() {
          return settings;
        },
        async update(input: UpdateAppSettingsInput) {
          events.push(`persist:${JSON.stringify(input)}`);
          settings = options?.update ? await options.update(input) : { ...settings, ...input };
          return settings;
        },
      },
      widget: {
        async sync() {
          events.push('widget:sync');
        },
      },
      reminders: {
        async cleanup() {
          events.push('reminders:cleanup');
          return 0;
        },
      },
      analytics: {
        async setCaptureEnabled(enabled: boolean) {
          events.push(`analytics:${enabled}`);
          return options?.setCaptureEnabled ? options.setCaptureEnabled(enabled) : enabled;
        },
      },
    },
  };
}

test('theme update persists before syncing the widget once', async () => {
  const { dependencies, events } = createDependencies();
  const useCases = createSettingsUseCases(dependencies);

  const settings = await useCases.update({ theme: 'mint' });

  assert.equal(settings.theme, 'mint');
  assert.deepEqual(events, ['persist:{"theme":"mint"}', 'widget:sync']);
});

test('home view mode only updates app settings', async () => {
  const { dependencies, events } = createDependencies();
  const settings = await createSettingsUseCases(dependencies).update({ homeViewMode: 'list' });

  assert.equal(settings.homeViewMode, 'list');
  assert.deepEqual(events, ['persist:{"homeViewMode":"list"}']);
});

test('auto-delete update persists before reconciling expired reminders', async () => {
  const { dependencies, events } = createDependencies();
  const useCases = createSettingsUseCases(dependencies);

  const settings = await useCases.update({ autoDeleteEnabled: false });

  assert.equal(settings.autoDeleteEnabled, false);
  assert.deepEqual(events, ['persist:{"autoDeleteEnabled":false}', 'reminders:cleanup']);
});

test('analytics consent is persisted before capture is enabled', async () => {
  const { dependencies, events } = createDependencies();
  const useCases = createSettingsUseCases(dependencies);

  const settings = await useCases.updateAnalyticsConsent('granted');

  assert.equal(settings.analyticsConsent, 'granted');
  assert.deepEqual(events, ['persist:{"analyticsConsent":"granted"}', 'analytics:true']);
});

test('denied analytics consent persists before capture is disabled', async () => {
  const { dependencies, events } = createDependencies();
  const useCases = createSettingsUseCases(dependencies);

  const settings = await useCases.updateAnalyticsConsent('denied');

  assert.equal(settings.analyticsConsent, 'denied');
  assert.deepEqual(events, ['persist:{"analyticsConsent":"denied"}', 'analytics:false']);
});

test('failed analytics enablement disables capture and restores the previous consent', async () => {
  const { dependencies, events } = createDependencies({
    setCaptureEnabled: async () => false,
  });
  const useCases = createSettingsUseCases(dependencies);

  await assert.rejects(() => useCases.updateAnalyticsConsent('granted'));

  assert.deepEqual(events, [
    'persist:{"analyticsConsent":"granted"}',
    'analytics:true',
    'analytics:false',
    'persist:{"analyticsConsent":"unknown"}',
  ]);
});

test('failed consent persistence leaves capture disabled without a rollback write', async () => {
  const { dependencies, events } = createDependencies({
    update: async () => {
      throw new Error('persistence failed');
    },
  });
  const useCases = createSettingsUseCases(dependencies);

  await assert.rejects(() => useCases.updateAnalyticsConsent('granted'));

  assert.deepEqual(events, ['persist:{"analyticsConsent":"granted"}', 'analytics:false']);
});

test('raise-to-speak onboarding completion persists enabled and skipped outcomes', async () => {
  const { dependencies, events } = createDependencies();
  const useCases = createSettingsUseCases(dependencies);

  const enabled = await useCases.update({
    raiseToSpeakEnabled: true,
    raiseToSpeakIntroSeen: true,
    raiseToSpeakOnboardingCompleted: true,
  });
  assert.equal(enabled.raiseToSpeakEnabled, true);
  assert.equal(enabled.raiseToSpeakIntroSeen, true);
  assert.equal(enabled.raiseToSpeakOnboardingCompleted, true);

  const skipped = await useCases.update({
    raiseToSpeakEnabled: false,
    raiseToSpeakOnboardingCompleted: true,
  });
  assert.equal(skipped.raiseToSpeakEnabled, false);
  assert.equal(skipped.raiseToSpeakOnboardingCompleted, true);
  assert.equal(events.length, 2);
});
