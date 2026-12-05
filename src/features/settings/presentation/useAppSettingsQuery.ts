import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { useAppServices } from '../../../bootstrap/appServicesContext';
import {
  activeRemindersQueryKey,
  departureNoticesQueryKey,
} from '../../reminders/presentation/reminderQueryMutations';
import type { AppSettings } from '../domain/appSettings';

export const currentSettingsQueryKey = ['settings', 'current'] as const;

export function useAppSettingsQuery() {
  const services = useAppServices();
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: currentSettingsQueryKey,
    queryFn: services.settings.get,
    retry: false,
  });
  const mutation = useMutation({
    mutationFn: services.settings.update,
    onSuccess: (_settings, input) => {
      if (input.autoDeleteEnabled !== undefined) {
        void queryClient.invalidateQueries({ queryKey: activeRemindersQueryKey });
        void queryClient.invalidateQueries({ queryKey: departureNoticesQueryKey });
      }
      return queryClient.invalidateQueries({ queryKey: currentSettingsQueryKey });
    },
  });
  const previousNotifyTimeMutation = useMutation({
    mutationFn: (previousNotifyTime: string) =>
      services.reminders.updatePreviousNotifyTime(previousNotifyTime),
    onSuccess: (result) => {
      queryClient.setQueryData<AppSettings>(currentSettingsQueryKey, (current) => ({
        ...(current ?? result.settings),
        previousNotifyTime: result.settings.previousNotifyTime,
      }));
      void queryClient.invalidateQueries({ queryKey: activeRemindersQueryKey });
    },
  });
  const allDayNotifyTimeMutation = useMutation({
    mutationFn: (allDayNotifyTime: string) =>
      services.reminders.updateAllDayNotifyTime(allDayNotifyTime),
    onSuccess: (result) => {
      queryClient.setQueryData<AppSettings>(currentSettingsQueryKey, (current) => ({
        ...(current ?? result.settings),
        allDayNotifyTime: result.settings.allDayNotifyTime,
      }));
      void queryClient.invalidateQueries({ queryKey: activeRemindersQueryKey });
    },
  });
  const analyticsConsentMutation = useMutation({
    mutationFn: services.settings.updateAnalyticsConsent,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: currentSettingsQueryKey }),
  });
  const retryPendingNotificationsMutation = useMutation({
    mutationFn: () => services.reminders.retryPendingNotifications(),
  });

  return {
    settings: query.data ?? null,
    loading: query.isLoading,
    refresh: query.refetch,
    update: mutation.mutateAsync,
    updateAnalyticsConsent: analyticsConsentMutation.mutateAsync,
    updatePreviousNotifyTime: previousNotifyTimeMutation.mutateAsync,
    updateAllDayNotifyTime: allDayNotifyTimeMutation.mutateAsync,
    retryPendingNotifications: retryPendingNotificationsMutation.mutateAsync,
    isUpdatingPreviousNotifyTime: previousNotifyTimeMutation.isPending,
    isUpdatingAllDayNotifyTime: allDayNotifyTimeMutation.isPending,
  };
}
