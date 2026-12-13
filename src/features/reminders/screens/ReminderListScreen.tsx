import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Alert, BackHandler, Pressable, Platform, StyleSheet, Text, View } from 'react-native';

import { useAppServices } from '../../../bootstrap/appServicesContext';
import { AppScreen } from '../../../shared/components/AppScreen';
import { DEFAULT_TIME_PRESETS } from '../../../shared/utils/timePresets';
import { palette } from '../../../constants/colors';
import { useAppSettingsQuery as useAppSettings } from '../../settings/presentation/useAppSettingsQuery';
import { ReminderDetailSheet } from '../components/ReminderDetailSheet';
import { ReminderListView } from '../components/ReminderListView';
import { ReminderSelectionBar } from '../components/ReminderSelectionBar';
import { useRemindersQuery as useReminders } from '../presentation/useRemindersQuery';
import type { Reminder } from '../domain/reminder';
import { filterReminders, resolveReminderListFilter } from '../domain/reminderFilter';
import { triggerReminderSelectionHaptic } from '../utils/reminderSelectionFeedback';
import {
  executeReminderBulkDelete,
  retainVisibleReminderSelection,
  startReminderSelection,
  toggleAllReminderSelection,
  toggleReminderSelection as toggleReminderSelectionIds,
} from './reminderListSelection';

function handleBack(router: ReturnType<typeof useRouter>) {
  if (router.canGoBack()) {
    router.back();
    return;
  }

  router.replace('/');
}

export function ReminderListScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ filter?: string }>();
  const analytics = useAppServices().analytics;
  const purchases = useAppServices().purchases;
  const { settings, refresh: refreshSettings } = useAppSettings();
  const {
    reminders,
    loading,
    error,
    refresh,
    deleteReminder,
    deleteReminders,
    isDeletingReminders,
    updateReminderTitle,
    updateReminderSchedule,
  } = useReminders();
  const [selectedReminderId, setSelectedReminderId] = useState<string | null>(null);
  const [isSelectionMode, setIsSelectionMode] = useState(false);
  const [selectedReminderIds, setSelectedReminderIds] = useState<Set<string>>(() => new Set());
  const selectedReminder = reminders.find((reminder) => reminder.id === selectedReminderId) ?? null;
  const selectedReminderRef = useRef<Reminder | null>(null);
  const isSelectionModeRef = useRef(false);
  const isDeletingRemindersRef = useRef(false);
  const listFilter = resolveReminderListFilter(params.filter);
  const displayedReminders = useMemo(
    () => filterReminders(reminders, listFilter),
    [listFilter, reminders],
  );
  const selectedCount = selectedReminderIds.size;
  const isPastView = listFilter === 'past';
  const allRemindersSelected =
    displayedReminders.length > 0 && selectedCount === displayedReminders.length;
  const timePresets = useMemo(
    () =>
      settings
        ? [
            { label: '朝', time: settings.defaultTargetTime },
            { label: '昼', time: settings.noonTargetTime },
            { label: '夕', time: settings.eveningTargetTime },
            { label: '夜', time: settings.nightTargetTime },
          ]
        : DEFAULT_TIME_PRESETS,
    [settings],
  );

  useFocusEffect(
    useCallback(() => {
      void refresh();
    }, [refresh]),
  );

  useFocusEffect(
    useCallback(() => {
      void refreshSettings();
    }, [refreshSettings]),
  );

  const cancelSelection = useCallback(() => {
    setIsSelectionMode(false);
    setSelectedReminderIds(new Set());
  }, []);

  const enterSelectionMode = useCallback((id: string) => {
    setSelectedReminderId(null);
    setIsSelectionMode(true);
    setSelectedReminderIds(startReminderSelection(id));
    void triggerReminderSelectionHaptic();
  }, []);

  const toggleReminderSelection = useCallback((id: string) => {
    void triggerReminderSelectionHaptic();
    setSelectedReminderIds((current) => toggleReminderSelectionIds(current, id));
  }, []);

  const toggleSelectAll = useCallback(() => {
    void triggerReminderSelectionHaptic();
    setSelectedReminderIds((current) =>
      toggleAllReminderSelection(
        current,
        displayedReminders.map((reminder) => reminder.id),
      ),
    );
  }, [displayedReminders]);

  useEffect(() => {
    setSelectedReminderIds((current) =>
      retainVisibleReminderSelection(
        current,
        displayedReminders.map((reminder) => reminder.id),
      ),
    );
  }, [displayedReminders]);

  useEffect(() => {
    selectedReminderRef.current = selectedReminder;
  }, [selectedReminder]);

  useEffect(() => {
    isSelectionModeRef.current = isSelectionMode;
  }, [isSelectionMode]);

  useEffect(() => {
    isDeletingRemindersRef.current = isDeletingReminders;
  }, [isDeletingReminders]);

  useFocusEffect(
    useCallback(() => {
      if (Platform.OS !== 'android') return undefined;

      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        if (isDeletingRemindersRef.current) return true;
        if (selectedReminderRef.current) {
          setSelectedReminderId(null);
          return true;
        }
        if (isSelectionModeRef.current) {
          cancelSelection();
          return true;
        }
        return false;
      });

      return () => subscription.remove();
    }, [cancelSelection]),
  );

  const handleDeleteReminder = useCallback(
    async (reminder: Reminder) => {
      try {
        const deleted = await deleteReminder(reminder.id);

        if (!deleted) {
          throw new Error('Reminder was not found');
        }

        analytics.captureReminderDeleted({ surface: 'reminders_list', count: 1 });
        setSelectedReminderId(null);
      } catch (deleteError) {
        console.warn('Failed to delete reminder from list', deleteError);
        Alert.alert('削除できませんでした', '時間をおいてもう一度お試しください。');
      }
    },
    [analytics, deleteReminder],
  );

  const handleBulkDelete = useCallback(
    async (ids: string[]) => {
      const result = await executeReminderBulkDelete(ids, deleteReminders);

      if (result.ok) {
        analytics.captureReminderDeleted({
          surface: 'reminders_list',
          count: result.deletedIds.length,
        });
        cancelSelection();
        return;
      }

      console.warn('Failed to delete reminders from list', result.error);
      Alert.alert('削除できませんでした', '時間をおいてもう一度お試しください。');
    },
    [analytics, cancelSelection, deleteReminders],
  );

  const handleBulkDeletePress = useCallback(() => {
    if (selectedCount === 0 || isDeletingReminders) return;
    const ids = [...selectedReminderIds];

    Alert.alert(
      '選択したリマインドを削除しますか？',
      `${selectedCount}件のリマインドを削除します。この操作は取り消せません。`,
      [
        { text: 'キャンセル', style: 'cancel' },
        {
          text: `${selectedCount}件を削除`,
          style: 'destructive',
          onPress: () => void handleBulkDelete(ids),
        },
      ],
    );
  }, [handleBulkDelete, isDeletingReminders, selectedCount, selectedReminderIds]);

  const handleHeaderBack = useCallback(() => {
    if (isSelectionMode) {
      cancelSelection();
      return;
    }

    handleBack(router);
  }, [cancelSelection, isSelectionMode, router]);

  const handleUpdateReminderTitle = useCallback(
    async (reminder: Reminder, title: string) => {
      const updatedReminder = await updateReminderTitle(reminder.id, title);

      if (!updatedReminder) {
        throw new Error('Reminder was not found');
      }

      analytics.captureReminderEdited({
        surface: 'reminders_list',
        field: 'title',
      });
      return updatedReminder;
    },
    [analytics, updateReminderTitle],
  );

  const handleUpdateReminderSchedule = useCallback(
    async (
      reminder: Reminder,
      input: { targetDate: string; targetTime: string; allDay?: boolean },
    ) => {
      const result = await updateReminderSchedule(reminder.id, input);

      if (!result) {
        throw new Error('Reminder was not found');
      }

      if (result.notification.status !== 'unchanged') {
        analytics.captureReminderEdited({
          surface: 'reminders_list',
          field: 'schedule',
          notificationStatus: result.notification.status,
          notificationReason:
            'reason' in result.notification ? result.notification.reason : undefined,
        });
      }
      return result;
    },
    [analytics, updateReminderSchedule],
  );

  const handleOpenScheduleProPaywall = useCallback(async () => {
    analytics.captureProPaywallRequested({ placement: 'active_limit' });
    const result = await purchases.presentProPaywallIfNeeded();
    analytics.captureProPaywallResult({ placement: 'active_limit', outcome: result });

    if (result === 'cancelled') return false;
    if (result === 'error') {
      Alert.alert(
        'Proを確認できませんでした',
        '通信状況を確認して、時間をおいてもう一度お試しください。',
      );
      return false;
    }

    const accessState = await purchases.getProAccessState();
    return result === 'purchased' || result === 'restored' || accessState !== 'free';
  }, [analytics, purchases]);

  return (
    <AppScreen theme={settings?.theme ?? 'lavender'}>
      <View pointerEvents="none" className="absolute inset-0">
        <View
          className="absolute rounded-full border border-[rgba(255,255,255,0.46)] bg-[rgba(255,255,255,0.22)]"
          style={styles.ambientOne}
        />
        <View
          className="absolute rounded-full border border-[rgba(255,255,255,0.46)] bg-[rgba(237,230,255,0.22)]"
          style={styles.ambientTwo}
        />
      </View>

      <View className="h-[52px] flex-row items-center justify-between">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={isSelectionMode ? '選択モードを閉じる' : 'ホームに戻る'}
          hitSlop={6}
          onPress={handleHeaderBack}
          disabled={isDeletingReminders}
          className="h-[48px] w-[48px] items-center justify-center rounded-[24px] border border-app-line bg-app-white"
          style={({ pressed }) => (pressed ? styles.headerButtonPressed : null)}
        >
          <Ionicons
            name={isSelectionMode ? 'close' : 'chevron-back'}
            size={24}
            color={palette.ink}
          />
        </Pressable>
        <Text className="text-[16px] font-semibold leading-[23px] text-app-ink">
          {isSelectionMode ? `${selectedCount}件選択中` : isPastView ? '過ぎた予定' : 'すべての泡'}
        </Text>
        <View className="w-[48px]" />
      </View>

      <View
        className="mb-[14px] mt-[16px] min-h-[88px] flex-row items-center justify-between gap-[14px] rounded-[24px] border border-app-line bg-app-white px-[18px] py-[16px]"
        style={styles.softShadow}
      >
        <View className="min-w-0 flex-1">
          <Text
            numberOfLines={1}
            className="text-[12px] font-medium leading-[18px] text-app-ink-secondary"
          >
            {isPastView ? '時刻を過ぎた予定' : '表示中の泡'}
          </Text>
          <Text
            className="mt-[3px] text-[19px] font-semibold leading-[26px] text-app-ink"
            numberOfLines={2}
          >
            {isPastView ? '残してある泡' : 'リマインドを一覧で見る'}
          </Text>
        </View>
        <View className="min-h-[42px] min-w-[58px] max-w-[34%] shrink-0 items-center justify-center rounded-[16px] border border-app-line bg-app-lavender px-[12px]">
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.82}
            className="text-[14px] font-bold text-app-ink"
            style={[styles.noFontPadding, styles.tabularTime]}
          >
            {displayedReminders.length}件
          </Text>
        </View>
      </View>

      <ReminderListView
        reminders={displayedReminders}
        loading={loading}
        error={error}
        emptyTitle={isPastView ? '過ぎた予定はありません' : '浮いている泡はありません'}
        emptyMessage={
          isPastView ? 'これからの予定はホームで確認できます' : 'ホームからふわっと追加しましょう'
        }
        isPastView={isPastView}
        selectionMode={isSelectionMode}
        selectedReminderIds={selectedReminderIds}
        interactionDisabled={isDeletingReminders}
        onReminderLongPress={(reminder) => enterSelectionMode(reminder.id)}
        onReminderPress={(reminder) => {
          if (isSelectionMode) {
            toggleReminderSelection(reminder.id);
          } else {
            setSelectedReminderId(reminder.id);
          }
        }}
      />

      {isSelectionMode && !loading && !error && displayedReminders.length > 0 ? (
        <ReminderSelectionBar
          selectedCount={selectedCount}
          allSelected={allRemindersSelected}
          busy={isDeletingReminders}
          onToggleAll={toggleSelectAll}
          onDelete={handleBulkDeletePress}
          style={styles.selectionActions}
        />
      ) : null}

      <ReminderDetailSheet
        reminder={selectedReminder}
        theme={settings?.theme ?? 'lavender'}
        previousNotifyTime={settings?.previousNotifyTime}
        allDayNotifyTime={settings?.allDayNotifyTime}
        timePresets={timePresets}
        onClose={(closedReminderId) =>
          setSelectedReminderId((current) => (current === closedReminderId ? null : current))
        }
        onDelete={handleDeleteReminder}
        onUpdateTitle={handleUpdateReminderTitle}
        onUpdateSchedule={handleUpdateReminderSchedule}
        onOpenProPaywall={handleOpenScheduleProPaywall}
      />
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  ambientOne: {
    top: 96,
    right: -28,
    width: 112,
    height: 112,
  },
  ambientTwo: {
    left: -24,
    bottom: 118,
    width: 76,
    height: 76,
  },
  softShadow: {
    shadowColor: palette.ink,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 10,
    elevation: 1,
  },
  noFontPadding: {
    includeFontPadding: false,
  },
  tabularTime: {
    fontVariant: ['tabular-nums'],
  },
  headerButtonPressed: {
    opacity: 0.78,
    transform: [{ translateY: 1 }, { scale: 0.94 }],
  },
  selectionActions: {
    marginTop: 10,
    marginBottom: 8,
  },
});
