import { test } from 'node:test';

import {
  assertSourceContract,
  assertSourceIncludes,
  readSource,
} from '../test-utils/sourceAssertions';

const source = readSource(import.meta.url, './AppProviders.tsx');

test('app resume cleans expired reminders, migrates legacy channels, retries pending notifications, and refreshes caches in order', () => {
  assertSourceIncludes(source, [
    /AppState\.addEventListener\('change'/,
    /state === 'active'/,
    /appServices\.reminders\.cleanup\(\)[\s\S]*appServices\.reminders\.migrateLegacyNotificationChannels\(\)[\s\S]*appServices\.reminders\.retryPendingNotifications\(\)[\s\S]*focusManager\.setFocused\(true\)[\s\S]*invalidateQueries\(\{ queryKey: activeRemindersQueryKey \}\)[\s\S]*invalidateQueries\(\{ queryKey: departureNoticesQueryKey \}\)/,
    /Failed to clean up expired reminders after app resume/,
    /Failed to migrate legacy notification channels after app resume/,
    /Failed to retry pending reminder notifications after app resume/,
  ]);
});

test('analytics tracks Expo Router pathnames manually only after the consent gate', () => {
  assertSourceIncludes(source, [
    /import \{ usePathname \} from 'expo-router';/,
    /const pathname = usePathname\(\);/,
    /const previousPathnameRef = useRef<string \| null>\(null\);/,
    /if \(previousPathnameRef\.current === pathname\) return;/,
    /appServices\.analytics\.captureScreen\(pathname\);/,
    /AnalyticsConsentGate/,
  ]);
  assertSourceContract(source, {
    excludes: [
      /PostHogProvider/,
      /useGlobalSearchParams/,
      /useLocalSearchParams/,
      /analyticsConsent/,
      /settingsQuery/,
      /<Modal/,
    ],
  });
});
