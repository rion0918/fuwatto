import { type PropsWithChildren, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { usePathname } from 'expo-router';
import { focusManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';

import {
  activeRemindersQueryKey,
  departureNoticesQueryKey,
} from '../features/reminders/presentation/reminderQueryMutations';
import { AnalyticsConsentGate } from '../features/settings/components/AnalyticsConsentGate';
import { appServices } from './appServices';
import { AppServicesProvider } from './appServicesContext';

const trackedPathnames = new Set(['/', '/reminders-list', '/settings']);

export function AppProviders({ children }: PropsWithChildren) {
  const pathname = usePathname();
  const previousPathnameRef = useRef<string | null>(null);
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
      }),
  );

  useEffect(() => {
    if (!trackedPathnames.has(pathname)) return;
    if (previousPathnameRef.current === pathname) return;

    previousPathnameRef.current = pathname;
    appServices.analytics.captureScreen(pathname);
  }, [pathname]);

  useEffect(() => {
    let wasBackgrounded = false;
    let isDisposed = false;
    let isForeground = false;
    let resumeSequence = 0;
    let resumeSyncQueue: Promise<void> = Promise.resolve();

    const subscription = AppState.addEventListener('change', (state) => {
      const isActive = state === 'active';
      if (state === 'background') wasBackgrounded = true;
      if (!isActive) {
        isForeground = false;
        resumeSequence += 1;
        focusManager.setFocused(false);
        return;
      }

      isForeground = true;
      if (wasBackgrounded) {
        appServices.analytics.captureAppActive({ source: 'resume' });
        wasBackgrounded = false;
      }

      const sequence = ++resumeSequence;
      const runResumeSync = async () => {
        if (isDisposed || !isForeground || sequence !== resumeSequence) return;
        try {
          await appServices.reminders.cleanup();
        } catch (error) {
          console.warn('Failed to clean up expired reminders after app resume', error);
        }

        if (isDisposed || !isForeground || sequence !== resumeSequence) return;
        try {
          await appServices.reminders.migrateLegacyNotificationChannels();
        } catch (error) {
          console.warn('Failed to migrate legacy notification channels after app resume', error);
        }

        if (isDisposed || !isForeground || sequence !== resumeSequence) return;
        try {
          await appServices.reminders.retryPendingNotifications();
        } catch (error) {
          console.warn('Failed to retry pending reminder notifications after app resume', error);
        }

        if (isDisposed || !isForeground || sequence !== resumeSequence) return;
        focusManager.setFocused(true);
        void queryClient.invalidateQueries({ queryKey: activeRemindersQueryKey });
        void queryClient.invalidateQueries({ queryKey: departureNoticesQueryKey });
      };

      resumeSyncQueue = resumeSyncQueue.then(runResumeSync, runResumeSync);
    });
    return () => {
      isDisposed = true;
      subscription.remove();
    };
  }, [queryClient]);

  return (
    <AppServicesProvider>
      <QueryClientProvider client={queryClient}>
        <AnalyticsConsentGate>{children}</AnalyticsConsentGate>
      </QueryClientProvider>
    </AppServicesProvider>
  );
}
