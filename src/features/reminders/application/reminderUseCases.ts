import {
  normalizeReminderTitle,
  isReminderExpired,
  type CreateReminderInput,
  type Reminder,
} from '../domain/reminder';
import { FREE_ACTIVE_REMINDER_LIMIT } from '../../purchases/domain/proAccess';
import {
  buildAllDayTargetNotifyAt,
  buildPreviousNotifyAt,
  buildReminderSchedule,
  validateReminderScheduleInput,
} from '../domain/reminderSchedule';
import type {
  NotificationSlot,
  PendingNotificationCancellation,
  ReminderApplicationDependencies,
  ReminderNotificationIds,
  ReminderNotificationScheduleResult,
  ReminderNotificationScheduleOptions,
} from './ports';

export type { CreateReminderInput } from '../domain/reminder';

type CreateReminderOptions = {
  useTestNotifications?: boolean;
  permissionMode?: ReminderNotificationScheduleOptions['permissionMode'];
  now?: Date;
};

export type CreateReminderResult = {
  reminder: Reminder;
  notification: ReminderNotificationScheduleResult;
};

type ScheduleUpdateOptions = {
  now?: Date;
};

type TitleUpdateOptions = {
  now?: Date;
};

export type UpdateReminderScheduleInput = {
  targetDate: string;
  targetTime: string;
  allDay?: boolean;
};

export type UpdateReminderScheduleResult = {
  reminder: Reminder;
  notification: ReminderNotificationScheduleResult | { status: 'unchanged' };
};

export type UpdatePreviousNotifyTimeResult = {
  settings: Awaited<ReturnType<ReminderApplicationDependencies['settings']['get']>>;
  changedReminderCount: number;
  skippedPastCount: number;
  failedReminderCount: number;
};

export { FREE_ACTIVE_REMINDER_LIMIT } from '../../purchases/domain/proAccess';

export class ActiveReminderLimitReachedError extends Error {
  constructor() {
    super(`Free users can keep up to ${FREE_ACTIVE_REMINDER_LIMIT} active reminders`);
    this.name = 'ActiveReminderLimitReachedError';
  }
}

const schedulingFailedResult: ReminderNotificationScheduleResult = {
  status: 'not-scheduled',
  reason: 'scheduling-failed',
  ids: {
    previousNotificationId: null,
    targetNotificationId: null,
  },
};

const CURRENT_NOTIFICATION_CHANNEL_VERSION = 2;

export function createReminderUseCases(dependencies: ReminderApplicationDependencies) {
  const { reminders, notifications, settings, widget, proAccess, notificationChannelMigration } =
    dependencies;
  // Serialize notification mutations and reconciliation per service instance so concurrent
  // startup, resume, permission recovery, and edit flows never double-schedule OS notifications.
  let notificationSyncQueue: Promise<unknown> = Promise.resolve();

  type UnpersistedNotificationRecord = {
    notificationId: string;
    title: string;
    notifyAt: string;
    allDay: boolean;
  };
  type UnpersistedReminderNotifications = {
    previous: UnpersistedNotificationRecord[];
    target: UnpersistedNotificationRecord[];
  };
  type InvalidatedDbNotificationIds = {
    previous?: string;
    target?: string;
  };
  type OsCancellationResult = {
    remainingIds: ReminderNotificationIds;
    cancelledPrevious: boolean;
    cancelledTarget: boolean;
    cancellationError: unknown;
    hasCancellationError: boolean;
  };
  const unpersistedNotificationsByReminderId = new Map<string, UnpersistedReminderNotifications>();
  const invalidatedDbNotificationIdsByReminderId = new Map<string, InvalidatedDbNotificationIds>();

  function enqueueNotificationSync<T>(task: () => Promise<T>): Promise<T> {
    const next = notificationSyncQueue.then(task, task);
    notificationSyncQueue = next.catch(() => {});
    return next;
  }

  function trackInvalidatedDbNotificationId(
    reminderId: string,
    slot: NotificationSlot,
    notificationId: string,
  ): void {
    const existing = invalidatedDbNotificationIdsByReminderId.get(reminderId) ?? {};
    existing[slot] = notificationId;
    invalidatedDbNotificationIdsByReminderId.set(reminderId, existing);
  }

  function clearInvalidatedDbNotificationId(reminderId: string, slot: NotificationSlot): void {
    const existing = invalidatedDbNotificationIdsByReminderId.get(reminderId);
    if (!existing || existing[slot] === undefined) return;
    delete existing[slot];
    if (existing.previous === undefined && existing.target === undefined) {
      invalidatedDbNotificationIdsByReminderId.delete(reminderId);
    } else {
      invalidatedDbNotificationIdsByReminderId.set(reminderId, existing);
    }
  }

  function clearInvalidatedDbNotificationIds(reminderId: string): void {
    invalidatedDbNotificationIdsByReminderId.delete(reminderId);
  }

  async function replaceNotificationTime(
    reminder: Reminder,
    slot: NotificationSlot,
    notifyAt: string,
    confirmedMissing = false,
  ): Promise<Reminder | null> {
    const oldId =
      slot === 'previous' ? reminder.previousNotificationId : reminder.targetNotificationId;
    if (oldId !== null) {
      await reminders.recordPendingNotificationCancellation({
        reminderId: reminder.id,
        slot,
        notificationId: oldId,
      });
    }
    if (oldId !== invalidatedDbNotificationIdsByReminderId.get(reminder.id)?.[slot]) {
      if (!confirmedMissing) await notifications.cancelOne(oldId);
      if (oldId !== null) trackInvalidatedDbNotificationId(reminder.id, slot, oldId);
    }

    const updated =
      slot === 'previous'
        ? await reminders.updatePreviousSchedule(
            reminder.id,
            {
              previousNotifyAt: notifyAt,
              previousNotificationId: null,
            },
            oldId ?? undefined,
          )
        : await reminders.updateTargetSchedule(
            reminder.id,
            {
              targetAt: reminder.targetAt,
              targetNotifyAt: notifyAt,
              targetNotificationId: null,
            },
            oldId ?? undefined,
          );
    if (updated) clearInvalidatedDbNotificationId(reminder.id, slot);
    return updated;
  }

  async function finishPendingNotificationCancellation(
    cancellation: PendingNotificationCancellation,
    scheduledNotificationIds: Set<string> | null,
  ) {
    if (scheduledNotificationIds?.has(cancellation.notificationId) !== false) {
      await notifications.cancelOne(cancellation.notificationId);
    }
    await reminders.completePendingNotificationCancellation(cancellation);
  }

  async function reconcileSharedNotificationTime(
    reminder: Reminder,
    slot: NotificationSlot,
    expectedNotifyAt: string,
    pendingCancellations: PendingNotificationCancellation[],
    scheduledNotificationIds: Set<string> | null,
  ): Promise<Reminder | null> {
    const notifyAt = slot === 'previous' ? reminder.previousNotifyAt : reminder.targetNotifyAt;
    const currentId =
      slot === 'previous' ? reminder.previousNotificationId : reminder.targetNotificationId;
    try {
      let currentCancellationPending = false;
      for (const cancellation of pendingCancellations) {
        if (cancellation.slot !== slot) continue;
        if (cancellation.notificationId === currentId) {
          currentCancellationPending = true;
        } else {
          await finishPendingNotificationCancellation(cancellation, scheduledNotificationIds);
        }
      }
      if (notifyAt === expectedNotifyAt && !currentCancellationPending) return reminder;
      return await replaceNotificationTime(
        reminder,
        slot,
        expectedNotifyAt,
        currentCancellationPending &&
          currentId !== null &&
          scheduledNotificationIds?.has(currentId) === false,
      );
    } catch (error) {
      console.warn(`Failed to reconcile shared ${slot} notification time`, error);
      return null;
    }
  }

  function trackUnpersistedNotification(
    reminderId: string,
    slot: NotificationSlot,
    record: UnpersistedNotificationRecord,
  ): void {
    const existing = unpersistedNotificationsByReminderId.get(reminderId) ?? {
      previous: [],
      target: [],
    };
    if (!existing[slot].some((item) => item.notificationId === record.notificationId)) {
      existing[slot] = [...existing[slot], record];
    }
    unpersistedNotificationsByReminderId.set(reminderId, existing);
  }

  function setUnpersistedSlotRecords(
    reminderId: string,
    slot: NotificationSlot,
    records: UnpersistedNotificationRecord[],
  ): void {
    const existing = unpersistedNotificationsByReminderId.get(reminderId);
    if (!existing) return;
    existing[slot] = records;
    if (existing.previous.length === 0 && existing.target.length === 0) {
      unpersistedNotificationsByReminderId.delete(reminderId);
    } else {
      unpersistedNotificationsByReminderId.set(reminderId, existing);
    }
  }

  async function cancelTrackedUnpersistedNotifications(reminderId: string): Promise<boolean> {
    const existing = unpersistedNotificationsByReminderId.get(reminderId);
    if (!existing) return false;
    const entries: { slot: NotificationSlot; record: UnpersistedNotificationRecord }[] = [
      ...existing.previous.map((record) => ({ slot: 'previous' as const, record })),
      ...existing.target.map((record) => ({ slot: 'target' as const, record })),
    ];
    if (entries.length === 0) return false;

    const outcomes = await Promise.allSettled(
      entries.map(({ record }) => notifications.cancelOne(record.notificationId)),
    );
    const remainingPrevious: UnpersistedNotificationRecord[] = [];
    const remainingTarget: UnpersistedNotificationRecord[] = [];
    let cancelledAny = false;
    let firstFailure: { rejected: true; reason: unknown } | null = null;

    entries.forEach(({ slot, record }, index) => {
      const outcome = outcomes[index];
      if (outcome.status === 'fulfilled') {
        cancelledAny = true;
      } else {
        if (!firstFailure) {
          firstFailure = { rejected: true, reason: outcome.reason };
        }
        if (slot === 'previous') {
          remainingPrevious.push(record);
        } else {
          remainingTarget.push(record);
        }
      }
    });

    setUnpersistedSlotRecords(reminderId, 'previous', remainingPrevious);
    setUnpersistedSlotRecords(reminderId, 'target', remainingTarget);

    if (firstFailure) {
      throw (firstFailure as { rejected: true; reason: unknown }).reason;
    }
    return cancelledAny;
  }

  async function reconcileUnpersistedSlot(
    initialReminder: Reminder,
    slot: NotificationSlot,
    referenceNow: Date,
    scheduledNotificationIds: Set<string> | null,
  ): Promise<{
    reminder: Reminder;
    handled: boolean;
    scheduledDelta: number;
    remainingDelta: number;
  }> {
    let reminder = initialReminder;
    const trackedRecords = unpersistedNotificationsByReminderId.get(reminder.id)?.[slot] ?? [];
    if (trackedRecords.length === 0) {
      return { reminder, handled: false, scheduledDelta: 0, remainingDelta: 0 };
    }

    const activeRecords =
      scheduledNotificationIds !== null
        ? trackedRecords.filter((record) => scheduledNotificationIds.has(record.notificationId))
        : trackedRecords;

    if (activeRecords.length === 0) {
      setUnpersistedSlotRecords(reminder.id, slot, []);
      return { reminder, handled: false, scheduledDelta: 0, remainingDelta: 0 };
    }

    const expectedNotifyAt =
      slot === 'target' ? reminder.targetNotifyAt : reminder.previousNotifyAt;
    const isFuture = new Date(expectedNotifyAt).getTime() > referenceNow.getTime();
    const currentDbId =
      slot === 'target' ? reminder.targetNotificationId : reminder.previousNotificationId;
    const invalidatedDbId = invalidatedDbNotificationIdsByReminderId.get(reminder.id)?.[slot];
    if (invalidatedDbId !== undefined && currentDbId !== invalidatedDbId) {
      clearInvalidatedDbNotificationId(reminder.id, slot);
    }
    const dbIdIsInvalidated = currentDbId !== null && invalidatedDbId === currentDbId;
    const slotNeedsLiveNotification =
      currentDbId === null ||
      dbIdIsInvalidated ||
      (scheduledNotificationIds !== null && !scheduledNotificationIds.has(currentDbId));

    const adoptCandidate =
      scheduledNotificationIds !== null && isFuture && slotNeedsLiveNotification
        ? (activeRecords.find(
            (record) =>
              record.title === reminder.title &&
              record.notifyAt === expectedNotifyAt &&
              record.allDay === (reminder.allDay ?? false),
          ) ?? null)
        : null;

    const recordsToCancel = adoptCandidate
      ? activeRecords.filter((record) => record.notificationId !== adoptCandidate.notificationId)
      : activeRecords;

    const keptRecords: UnpersistedNotificationRecord[] = [];
    if (recordsToCancel.length > 0) {
      const cancelOutcomes = await Promise.allSettled(
        recordsToCancel.map((record) => notifications.cancelOne(record.notificationId)),
      );
      recordsToCancel.forEach((record, index) => {
        if (cancelOutcomes[index].status === 'rejected') {
          keptRecords.push(record);
          console.warn(
            `Failed to cancel unpersisted ${slot} reminder notification during reconciliation`,
            cancelOutcomes[index].reason,
          );
        }
      });
    }

    if (!adoptCandidate) {
      setUnpersistedSlotRecords(reminder.id, slot, keptRecords);
      if (keptRecords.length > 0) {
        return { reminder, handled: true, scheduledDelta: 0, remainingDelta: 1 };
      }
      return { reminder, handled: false, scheduledDelta: 0, remainingDelta: 0 };
    }

    try {
      const updated =
        slot === 'target'
          ? await reminders.updateTargetSchedule(reminder.id, {
              targetAt: reminder.targetAt,
              targetNotifyAt: reminder.targetNotifyAt,
              targetNotificationId: adoptCandidate.notificationId,
            })
          : await reminders.updatePreviousSchedule(reminder.id, {
              previousNotifyAt: reminder.previousNotifyAt,
              previousNotificationId: adoptCandidate.notificationId,
            });
      if (updated) {
        reminder = updated;
        clearInvalidatedDbNotificationId(reminder.id, slot);
        setUnpersistedSlotRecords(reminder.id, slot, keptRecords);
        return {
          reminder,
          handled: true,
          scheduledDelta: 1,
          remainingDelta: keptRecords.length > 0 ? 1 : 0,
        };
      }
      try {
        await notifications.cancelOne(adoptCandidate.notificationId);
      } catch (cancelError) {
        keptRecords.push(adoptCandidate);
        console.warn(
          `Failed to cancel unpersisted ${slot} notification for missing reminder`,
          cancelError,
        );
      }
      setUnpersistedSlotRecords(reminder.id, slot, keptRecords);
      return { reminder, handled: true, scheduledDelta: 0, remainingDelta: 1 };
    } catch (persistError) {
      keptRecords.push(adoptCandidate);
      setUnpersistedSlotRecords(reminder.id, slot, keptRecords);
      console.warn(`Failed to adopt unpersisted ${slot} reminder notification id`, persistError);
      return { reminder, handled: true, scheduledDelta: 0, remainingDelta: 1 };
    }
  }

  async function cleanupUnpersistedRestoredNotifications(
    targetReminder: Reminder,
    scheduledIds: ReminderNotificationIds,
    cancelFailureMessage: string,
  ): Promise<void> {
    const slots: { slot: NotificationSlot; notificationId: string; notifyAt: string }[] = [];
    if (scheduledIds.previousNotificationId) {
      slots.push({
        slot: 'previous',
        notificationId: scheduledIds.previousNotificationId,
        notifyAt: targetReminder.previousNotifyAt,
      });
    }
    if (scheduledIds.targetNotificationId) {
      slots.push({
        slot: 'target',
        notificationId: scheduledIds.targetNotificationId,
        notifyAt: targetReminder.targetNotifyAt,
      });
    }
    if (slots.length === 0) return;

    const outcomes = await Promise.allSettled(
      slots.map(({ notificationId }) => notifications.cancelOne(notificationId)),
    );
    slots.forEach(({ slot, notificationId, notifyAt }, index) => {
      const outcome = outcomes[index];
      if (outcome.status === 'rejected') {
        trackUnpersistedNotification(targetReminder.id, slot, {
          notificationId,
          title: targetReminder.title,
          notifyAt,
          allDay: targetReminder.allDay ?? false,
        });
        console.warn(cancelFailureMessage, outcome.reason);
      }
    });
  }

  async function cancelExistingOsNotifications(reminder: Reminder): Promise<OsCancellationResult> {
    const [previousCancellation, targetCancellation] = await Promise.allSettled([
      reminder.previousNotificationId
        ? notifications.cancelOne(reminder.previousNotificationId)
        : Promise.resolve(),
      reminder.targetNotificationId
        ? notifications.cancelOne(reminder.targetNotificationId)
        : Promise.resolve(),
    ]);
    const remainingIds = {
      previousNotificationId:
        previousCancellation.status === 'rejected' ? reminder.previousNotificationId : null,
      targetNotificationId:
        targetCancellation.status === 'rejected' ? reminder.targetNotificationId : null,
    };
    const cancelledPrevious =
      reminder.previousNotificationId !== null && previousCancellation.status === 'fulfilled';
    const cancelledTarget =
      reminder.targetNotificationId !== null && targetCancellation.status === 'fulfilled';
    const hasCancellationError =
      previousCancellation.status === 'rejected' || targetCancellation.status === 'rejected';
    const cancellationError =
      previousCancellation.status === 'rejected'
        ? previousCancellation.reason
        : targetCancellation.status === 'rejected'
          ? targetCancellation.reason
          : undefined;

    return {
      remainingIds,
      cancelledPrevious,
      cancelledTarget,
      cancellationError,
      hasCancellationError,
    };
  }

  async function cancelExistingNotificationsForUpdate(
    id: string,
    reminder: Reminder,
  ): Promise<void> {
    await cancelTrackedUnpersistedNotifications(id);
    const {
      remainingIds,
      cancelledPrevious,
      cancelledTarget,
      cancellationError,
      hasCancellationError,
    } = await cancelExistingOsNotifications(reminder);
    if (cancelledPrevious || cancelledTarget) {
      // Keep recovery possible with the existing reminder even if saving the update fails.
      await reminders.updateNotificationIds(id, remainingIds);
    }
    if (hasCancellationError) throw cancellationError;
  }

  async function restoreCancelledSlotsForTitleUpdate(
    targetReminder: Reminder,
    cancelledSlots: { previous: boolean; target: boolean },
    remainingIds: ReminderNotificationIds,
    now: Date,
  ): Promise<void> {
    if (isReminderExpired(targetReminder, now)) {
      return;
    }

    let restoredTargetId: string | null = null;
    let restoredPreviousId: string | null = null;

    if (
      cancelledSlots.target &&
      new Date(targetReminder.targetNotifyAt).getTime() > now.getTime()
    ) {
      try {
        const result = await notifications.scheduleTarget(targetReminder, {
          permissionMode: 'check-only',
        });
        if (result.status === 'scheduled') {
          restoredTargetId = result.notificationId;
        }
      } catch (error) {
        console.warn(
          'Failed to restore target reminder notification after DB id clear failure',
          error,
        );
      }
    }

    if (
      cancelledSlots.previous &&
      new Date(targetReminder.previousNotifyAt).getTime() > now.getTime()
    ) {
      try {
        const result = await notifications.schedulePrevious(targetReminder, {
          permissionMode: 'check-only',
        });
        if (result.status === 'scheduled') {
          restoredPreviousId = result.notificationId;
        }
      } catch (error) {
        console.warn(
          'Failed to restore previous reminder notification after DB id clear failure',
          error,
        );
      }
    }

    if (restoredTargetId === null && restoredPreviousId === null) {
      return;
    }

    const nextIds: ReminderNotificationIds = {
      previousNotificationId:
        restoredPreviousId ??
        (cancelledSlots.previous ? null : remainingIds.previousNotificationId),
      targetNotificationId:
        restoredTargetId ?? (cancelledSlots.target ? null : remainingIds.targetNotificationId),
    };

    try {
      const persisted = await reminders.updateNotificationIds(targetReminder.id, nextIds);
      if (!persisted) {
        throw new Error('Reminder notification ids could not be persisted');
      }
      if (cancelledSlots.previous) {
        clearInvalidatedDbNotificationId(targetReminder.id, 'previous');
      }
      if (cancelledSlots.target) {
        clearInvalidatedDbNotificationId(targetReminder.id, 'target');
      }
    } catch (persistError) {
      await cleanupUnpersistedRestoredNotifications(
        targetReminder,
        {
          previousNotificationId: restoredPreviousId,
          targetNotificationId: restoredTargetId,
        },
        'Failed to cancel restored notifications after title update failure',
      );
      console.warn(
        'Failed to restore reminder notifications after DB id clear failure',
        persistError,
      );
    }
  }

  async function scheduleNotificationsForTitleUpdate(
    targetReminder: Reminder,
    now: Date,
    messages: { cancelFailure: string; refreshFailure: string },
  ): Promise<Reminder> {
    let persistedReminder = targetReminder;
    let scheduledIds: ReminderNotificationIds | null = null;
    try {
      if (!isReminderExpired(targetReminder, now)) {
        const notification = await notifications.schedule(targetReminder, {
          permissionMode: 'check-only',
        });
        const hasReplacement =
          notification.ids.previousNotificationId !== null ||
          notification.ids.targetNotificationId !== null;

        if (hasReplacement) {
          scheduledIds = notification.ids;
          const reminderWithNotification = await reminders.updateNotificationIds(
            targetReminder.id,
            notification.ids,
          );
          if (reminderWithNotification) {
            persistedReminder = reminderWithNotification;
            scheduledIds = null;
          } else {
            throw new Error('Reminder notification ids could not be persisted');
          }
        }
      }
    } catch (error) {
      if (scheduledIds) {
        try {
          await notifications.cancel({ ...targetReminder, ...scheduledIds });
        } catch (cancelError) {
          if (scheduledIds.previousNotificationId) {
            trackUnpersistedNotification(targetReminder.id, 'previous', {
              notificationId: scheduledIds.previousNotificationId,
              title: targetReminder.title,
              notifyAt: targetReminder.previousNotifyAt,
              allDay: targetReminder.allDay ?? false,
            });
          }
          if (scheduledIds.targetNotificationId) {
            trackUnpersistedNotification(targetReminder.id, 'target', {
              notificationId: scheduledIds.targetNotificationId,
              title: targetReminder.title,
              notifyAt: targetReminder.targetNotifyAt,
              allDay: targetReminder.allDay ?? false,
            });
          }
          console.warn(messages.cancelFailure, cancelError);
        }
      }
      console.warn(messages.refreshFailure, error);
    }

    return persistedReminder;
  }

  return {
    listActive: (now?: Date) => reminders.listActive(now),

    listVisible: (now?: Date) => reminders.listVisible(true, now),

    async create(
      input: CreateReminderInput,
      options?: CreateReminderOptions,
    ): Promise<CreateReminderResult> {
      const title = normalizeReminderTitle(input.title);
      const requestedAt = options?.now ?? new Date();
      validateReminderScheduleInput({
        ...input,
        previousNotifyTime: '00:00',
        now: requestedAt,
      });

      return enqueueNotificationSync(async () => {
        const accessState = await proAccess.getState();
        if (accessState === 'free') {
          const activeReminders = await reminders.listActive(requestedAt);
          if (activeReminders.length >= FREE_ACTIVE_REMINDER_LIMIT) {
            throw new ActiveReminderLimitReachedError();
          }
        }
        const currentSettings = await settings.get();
        const requestedAllDay = input.allDay ?? false;
        const schedule = buildReminderSchedule({
          dateOffset: input.dateOffset,
          customTargetDate: input.customTargetDate,
          targetTime: input.targetTime,
          allDay: requestedAllDay,
          allDayNotifyTime: currentSettings.allDayNotifyTime ?? '09:00',
          previousNotifyTime: currentSettings.previousNotifyTime,
          now: requestedAt,
        });
        const validationNow = options?.now ?? new Date();
        if (
          (requestedAllDay && schedule.expiresAt.getTime() <= validationNow.getTime()) ||
          (!requestedAllDay && schedule.targetAt.getTime() <= validationNow.getTime())
        ) {
          throw new Error('Reminder target time must be in the future');
        }
        const reminder = await reminders.insert({
          title,
          allDay: requestedAllDay,
          targetAt: schedule.targetAt.toISOString(),
          previousNotifyAt: schedule.previousNotifyAt.toISOString(),
          targetNotifyAt: schedule.targetNotifyAt.toISOString(),
          expiresAt: schedule.expiresAt.toISOString(),
        });

        let notification = schedulingFailedResult;
        let persistedReminder = reminder;

        try {
          notification = options?.useTestNotifications
            ? await notifications.scheduleTest(reminder, {
                permissionMode: options?.permissionMode,
              })
            : await notifications.schedule(reminder, {
                permissionMode: options?.permissionMode,
              });

          if (
            notification.ids.previousNotificationId !== null ||
            notification.ids.targetNotificationId !== null
          ) {
            persistedReminder =
              (await reminders.updateNotificationIds(reminder.id, notification.ids)) ?? reminder;
          }
        } catch (error) {
          console.warn('Failed to schedule reminder notifications', error);
        }

        await widget.sync();
        return { reminder: persistedReminder, notification };
      });
    },

    retryPendingNotifications(now?: Date) {
      return enqueueNotificationSync(async () => {
        const referenceNow = now ?? new Date();
        const activeReminders = await reminders.listActive(referenceNow);
        const currentSettings = await settings.get();
        const pendingCancellations = await reminders.listPendingNotificationCancellations();
        const pendingByReminderId = new Map<string, PendingNotificationCancellation[]>();
        for (const cancellation of pendingCancellations) {
          const pending = pendingByReminderId.get(cancellation.reminderId) ?? [];
          pending.push(cancellation);
          pendingByReminderId.set(cancellation.reminderId, pending);
        }
        let scheduledNotificationIds: Set<string> | null = null;
        if (
          notifications.getScheduledNotificationIds &&
          (unpersistedNotificationsByReminderId.size > 0 ||
            pendingCancellations.length > 0 ||
            activeReminders.some(
              (activeReminder) =>
                (activeReminder.targetNotificationId !== null &&
                  new Date(activeReminder.targetNotifyAt).getTime() > referenceNow.getTime()) ||
                (activeReminder.previousNotificationId !== null &&
                  new Date(activeReminder.previousNotifyAt).getTime() > referenceNow.getTime()),
            ))
        ) {
          try {
            scheduledNotificationIds = await notifications.getScheduledNotificationIds();
          } catch (error) {
            console.warn('Failed to inspect scheduled reminder notifications', error);
          }
        }
        let scheduled = 0;
        let remaining = 0;

        for (const activeReminder of activeReminders) {
          let reminder = activeReminder;
          const reminderCancellations = pendingByReminderId.get(reminder.id) ?? [];
          pendingByReminderId.delete(reminder.id);
          try {
            const expectedPreviousNotifyAt = buildPreviousNotifyAt(
              reminder.targetAt,
              currentSettings.previousNotifyTime,
            ).toISOString();

            const previousWithExpectedTime = await reconcileSharedNotificationTime(
              reminder,
              'previous',
              expectedPreviousNotifyAt,
              reminderCancellations,
              scheduledNotificationIds,
            );
            if (previousWithExpectedTime) reminder = previousWithExpectedTime;
            else remaining += 1;

            const expectedTargetNotifyAt =
              reminder.allDay === true
                ? buildAllDayTargetNotifyAt(
                    reminder.targetAt,
                    currentSettings.allDayNotifyTime ?? '09:00',
                  ).toISOString()
                : reminder.targetNotifyAt;
            const targetWithExpectedTime = await reconcileSharedNotificationTime(
              reminder,
              'target',
              expectedTargetNotifyAt,
              reminderCancellations,
              scheduledNotificationIds,
            );
            if (targetWithExpectedTime) {
              reminder = targetWithExpectedTime;

              const targetReconcile = await reconcileUnpersistedSlot(
                reminder,
                'target',
                referenceNow,
                scheduledNotificationIds,
              );
              reminder = targetReconcile.reminder;
              scheduled += targetReconcile.scheduledDelta;
              remaining += targetReconcile.remainingDelta;

              const invalidatedTargetId = invalidatedDbNotificationIdsByReminderId.get(
                reminder.id,
              )?.target;
              if (
                invalidatedTargetId !== undefined &&
                reminder.targetNotificationId !== invalidatedTargetId
              ) {
                clearInvalidatedDbNotificationId(reminder.id, 'target');
              }
              const targetIsFuture =
                new Date(reminder.targetNotifyAt).getTime() > referenceNow.getTime();
              const targetInvalidatedInDb =
                reminder.targetNotificationId !== null &&
                reminder.targetNotificationId === invalidatedTargetId;
              const targetMissingFromOs =
                reminder.targetNotificationId !== null &&
                ((scheduledNotificationIds !== null &&
                  !scheduledNotificationIds.has(reminder.targetNotificationId)) ||
                  targetInvalidatedInDb);

              if (
                !targetReconcile.handled &&
                targetIsFuture &&
                (reminder.targetNotificationId === null || targetMissingFromOs)
              ) {
                try {
                  const targetResult = await notifications.scheduleTarget(reminder, {
                    permissionMode: 'check-only',
                  });
                  if (targetResult.status === 'scheduled') {
                    let updated: Reminder | null;
                    try {
                      updated = await reminders.updateTargetSchedule(reminder.id, {
                        targetAt: reminder.targetAt,
                        targetNotifyAt: reminder.targetNotifyAt,
                        targetNotificationId: targetResult.notificationId,
                      });
                    } catch (persistError) {
                      try {
                        await notifications.cancelOne(targetResult.notificationId);
                      } catch (cancelError) {
                        console.warn(
                          'Failed to cancel newly scheduled target notification after DB error',
                          cancelError,
                        );
                      }
                      throw persistError;
                    }
                    if (updated) {
                      reminder = updated;
                      clearInvalidatedDbNotificationId(reminder.id, 'target');
                      scheduled += 1;
                    } else {
                      await notifications.cancelOne(targetResult.notificationId);
                      remaining += 1;
                    }
                  } else {
                    if (targetMissingFromOs) {
                      try {
                        const cleared = await reminders.updateTargetSchedule(reminder.id, {
                          targetAt: reminder.targetAt,
                          targetNotifyAt: reminder.targetNotifyAt,
                          targetNotificationId: null,
                        });
                        if (cleared) {
                          reminder = cleared;
                          clearInvalidatedDbNotificationId(reminder.id, 'target');
                        }
                      } catch (clearError) {
                        console.warn('Failed to clear missing target notification id', clearError);
                      }
                    }
                    if (targetResult.status === 'not-scheduled') {
                      remaining += 1;
                    }
                  }
                } catch (targetError) {
                  console.warn('Failed to retry target reminder notification', targetError);
                  remaining += 1;
                }
              }
            } else {
              remaining += 1;
            }

            if (!previousWithExpectedTime) continue;

            const previousReconcile = await reconcileUnpersistedSlot(
              reminder,
              'previous',
              referenceNow,
              scheduledNotificationIds,
            );
            reminder = previousReconcile.reminder;
            scheduled += previousReconcile.scheduledDelta;
            remaining += previousReconcile.remainingDelta;

            const invalidatedPreviousId = invalidatedDbNotificationIdsByReminderId.get(
              reminder.id,
            )?.previous;
            if (
              invalidatedPreviousId !== undefined &&
              reminder.previousNotificationId !== invalidatedPreviousId
            ) {
              clearInvalidatedDbNotificationId(reminder.id, 'previous');
            }
            const previousIsFuture =
              new Date(reminder.previousNotifyAt).getTime() > referenceNow.getTime();
            const previousInvalidatedInDb =
              reminder.previousNotificationId !== null &&
              reminder.previousNotificationId === invalidatedPreviousId;
            const previousMissingFromOs =
              reminder.previousNotificationId !== null &&
              ((scheduledNotificationIds !== null &&
                !scheduledNotificationIds.has(reminder.previousNotificationId)) ||
                previousInvalidatedInDb);

            if (
              !previousReconcile.handled &&
              previousIsFuture &&
              (reminder.previousNotificationId === null || previousMissingFromOs)
            ) {
              const previousResult = await notifications.schedulePrevious(reminder, {
                permissionMode: 'check-only',
              });
              if (previousResult.status === 'scheduled') {
                let updated: Reminder | null;
                try {
                  updated = await reminders.updatePreviousSchedule(reminder.id, {
                    previousNotifyAt: reminder.previousNotifyAt,
                    previousNotificationId: previousResult.notificationId,
                  });
                } catch (persistError) {
                  try {
                    await notifications.cancelOne(previousResult.notificationId);
                  } catch (cancelError) {
                    console.warn(
                      'Failed to cancel newly scheduled previous notification after DB error',
                      cancelError,
                    );
                  }
                  throw persistError;
                }
                if (updated) {
                  reminder = updated;
                  clearInvalidatedDbNotificationId(reminder.id, 'previous');
                  scheduled += 1;
                } else {
                  await notifications.cancelOne(previousResult.notificationId);
                  remaining += 1;
                }
              } else {
                if (previousMissingFromOs) {
                  try {
                    const cleared = await reminders.updatePreviousSchedule(reminder.id, {
                      previousNotifyAt: reminder.previousNotifyAt,
                      previousNotificationId: null,
                    });
                    if (cleared) {
                      reminder = cleared;
                      clearInvalidatedDbNotificationId(reminder.id, 'previous');
                    }
                  } catch (clearError) {
                    console.warn('Failed to clear missing previous notification id', clearError);
                  }
                }
                if (previousResult.status === 'not-scheduled') {
                  remaining += 1;
                }
              }
            }
          } catch (error) {
            console.warn('Failed to retry reminder notifications', error);
            remaining += 1;
          }
        }

        for (const cancellations of pendingByReminderId.values()) {
          for (const cancellation of cancellations) {
            try {
              await finishPendingNotificationCancellation(cancellation, scheduledNotificationIds);
            } catch (error) {
              console.warn('Failed to recover a pending notification cancellation', error);
              remaining += 1;
            }
          }
        }

        if (unpersistedNotificationsByReminderId.size > 0) {
          const activeIds = new Set(activeReminders.map((item) => item.id));
          for (const trackedReminderId of [...unpersistedNotificationsByReminderId.keys()]) {
            if (activeIds.has(trackedReminderId)) continue;
            const entry = unpersistedNotificationsByReminderId.get(trackedReminderId);
            if (!entry) continue;
            for (const slot of ['target', 'previous'] as const) {
              const activeRecords =
                scheduledNotificationIds !== null
                  ? entry[slot].filter((record) =>
                      scheduledNotificationIds.has(record.notificationId),
                    )
                  : entry[slot];
              const keptRecords: UnpersistedNotificationRecord[] = [];
              if (activeRecords.length > 0) {
                const outcomes = await Promise.allSettled(
                  activeRecords.map((record) => notifications.cancelOne(record.notificationId)),
                );
                activeRecords.forEach((record, index) => {
                  if (outcomes[index].status === 'rejected') {
                    keptRecords.push(record);
                  }
                });
              }
              setUnpersistedSlotRecords(trackedReminderId, slot, keptRecords);
              if (keptRecords.length > 0) {
                remaining += 1;
              }
            }
          }
        }

        if (invalidatedDbNotificationIdsByReminderId.size > 0) {
          const activeIds = new Set(activeReminders.map((item) => item.id));
          for (const trackedReminderId of [...invalidatedDbNotificationIdsByReminderId.keys()]) {
            if (!activeIds.has(trackedReminderId)) {
              invalidatedDbNotificationIdsByReminderId.delete(trackedReminderId);
            }
          }
        }

        return { scheduled, remaining };
      });
    },

    migrateLegacyNotificationChannels() {
      return enqueueNotificationSync(async () => {
        if (
          (await notificationChannelMigration.getVersion()) >= CURRENT_NOTIFICATION_CHANNEL_VERSION
        ) {
          return;
        }

        const activeReminders = await reminders.listActive();
        const legacyIds = await notifications.getLegacyScheduledNotificationIds(
          activeReminders.flatMap((reminder) => [
            reminder.previousNotificationId,
            reminder.targetNotificationId,
          ]),
        );
        let migrationPending = false;

        for (const activeReminder of activeReminders) {
          let currentReminder = activeReminder;

          if (
            currentReminder.targetNotificationId &&
            legacyIds.has(currentReminder.targetNotificationId)
          ) {
            try {
              const oldNotificationId = currentReminder.targetNotificationId;
              const result = await notifications.scheduleTarget(currentReminder, {
                permissionMode: 'check-only',
              });
              if (result.status === 'scheduled') {
                let updated: Reminder | null = null;
                try {
                  updated = await reminders.updateTargetSchedule(currentReminder.id, {
                    targetAt: currentReminder.targetAt,
                    targetNotifyAt: currentReminder.targetNotifyAt,
                    targetNotificationId: result.notificationId,
                  });
                } catch (error) {
                  console.warn('Failed to persist migrated target notification', error);
                }
                if (updated) {
                  currentReminder = updated;
                  try {
                    await notifications.cancelOne(oldNotificationId);
                  } catch (error) {
                    migrationPending = true;
                    console.warn('Failed to cancel legacy target notification', error);
                    try {
                      await notifications.cancelOne(result.notificationId);
                    } catch (cleanupError) {
                      console.warn(
                        'Failed to cancel replacement target notification',
                        cleanupError,
                      );
                    }
                    try {
                      const restored = await reminders.updateTargetSchedule(currentReminder.id, {
                        targetAt: currentReminder.targetAt,
                        targetNotifyAt: currentReminder.targetNotifyAt,
                        targetNotificationId: oldNotificationId,
                      });
                      if (restored) currentReminder = restored;
                    } catch (restoreError) {
                      console.warn('Failed to restore legacy target notification id', restoreError);
                    }
                  }
                } else {
                  migrationPending = true;
                  await notifications.cancelOne(result.notificationId);
                }
              } else if (result.status === 'skipped') {
                let updated: Reminder | null = null;
                try {
                  updated = await reminders.updateTargetSchedule(currentReminder.id, {
                    targetAt: currentReminder.targetAt,
                    targetNotifyAt: currentReminder.targetNotifyAt,
                    targetNotificationId: null,
                  });
                } catch (error) {
                  console.warn('Failed to persist skipped target notification migration', error);
                }
                if (updated) {
                  currentReminder = updated;
                  try {
                    await notifications.cancelOne(oldNotificationId);
                  } catch (error) {
                    migrationPending = true;
                    console.warn('Failed to cancel legacy target notification', error);
                    try {
                      const restored = await reminders.updateTargetSchedule(currentReminder.id, {
                        targetAt: currentReminder.targetAt,
                        targetNotifyAt: currentReminder.targetNotifyAt,
                        targetNotificationId: oldNotificationId,
                      });
                      if (restored) currentReminder = restored;
                    } catch (restoreError) {
                      console.warn('Failed to restore legacy target notification id', restoreError);
                    }
                  }
                } else {
                  migrationPending = true;
                }
              } else {
                migrationPending = true;
              }
            } catch (error) {
              console.warn('Failed to migrate target notification channel', error);
              migrationPending = true;
            }
          }

          if (
            currentReminder.previousNotificationId &&
            legacyIds.has(currentReminder.previousNotificationId)
          ) {
            try {
              const oldNotificationId = currentReminder.previousNotificationId;
              const result = await notifications.schedulePrevious(currentReminder, {
                permissionMode: 'check-only',
              });
              if (result.status === 'scheduled') {
                let updated: Reminder | null = null;
                try {
                  updated = await reminders.updatePreviousSchedule(currentReminder.id, {
                    previousNotifyAt: currentReminder.previousNotifyAt,
                    previousNotificationId: result.notificationId,
                  });
                } catch (error) {
                  console.warn('Failed to persist migrated previous notification', error);
                }
                if (updated) {
                  currentReminder = updated;
                  try {
                    await notifications.cancelOne(oldNotificationId);
                  } catch (error) {
                    migrationPending = true;
                    console.warn('Failed to cancel legacy previous notification', error);
                    try {
                      await notifications.cancelOne(result.notificationId);
                    } catch (cleanupError) {
                      console.warn(
                        'Failed to cancel replacement previous notification',
                        cleanupError,
                      );
                    }
                    try {
                      const restored = await reminders.updatePreviousSchedule(currentReminder.id, {
                        previousNotifyAt: currentReminder.previousNotifyAt,
                        previousNotificationId: oldNotificationId,
                      });
                      if (restored) currentReminder = restored;
                    } catch (restoreError) {
                      console.warn(
                        'Failed to restore legacy previous notification id',
                        restoreError,
                      );
                    }
                  }
                } else {
                  migrationPending = true;
                  await notifications.cancelOne(result.notificationId);
                }
              } else if (result.status === 'skipped') {
                let updated: Reminder | null = null;
                try {
                  updated = await reminders.updatePreviousSchedule(currentReminder.id, {
                    previousNotifyAt: currentReminder.previousNotifyAt,
                    previousNotificationId: null,
                  });
                } catch (error) {
                  console.warn('Failed to persist skipped previous notification migration', error);
                }
                if (updated) {
                  currentReminder = updated;
                  try {
                    await notifications.cancelOne(oldNotificationId);
                  } catch (error) {
                    migrationPending = true;
                    console.warn('Failed to cancel legacy previous notification', error);
                    try {
                      const restored = await reminders.updatePreviousSchedule(currentReminder.id, {
                        previousNotifyAt: currentReminder.previousNotifyAt,
                        previousNotificationId: oldNotificationId,
                      });
                      if (restored) currentReminder = restored;
                    } catch (restoreError) {
                      console.warn(
                        'Failed to restore legacy previous notification id',
                        restoreError,
                      );
                    }
                  }
                } else {
                  migrationPending = true;
                }
              } else {
                migrationPending = true;
              }
            } catch (error) {
              console.warn('Failed to migrate previous notification channel', error);
              migrationPending = true;
            }
          }
        }

        if (!migrationPending) {
          try {
            await notifications.deleteLegacyChannels?.();
          } catch (error) {
            console.warn('Failed to delete legacy notification channels', error);
            migrationPending = true;
          }
          if (!migrationPending) {
            await notificationChannelMigration.setVersion(CURRENT_NOTIFICATION_CHANNEL_VERSION);
          }
        }
      });
    },

    delete(id: string) {
      return enqueueNotificationSync(async () => {
        const reminder = await reminders.getById(id);
        if (!reminder) return false;

        await cancelTrackedUnpersistedNotifications(id);
        await notifications.cancel(reminder);
        await reminders.deleteById(id);
        clearInvalidatedDbNotificationIds(id);
        await widget.sync();
        return true;
      });
    },

    async deleteMany(ids: string[]): Promise<string[]> {
      const uniqueIds = [...new Set(ids)];
      if (uniqueIds.length === 0) return [];

      return enqueueNotificationSync(async () => {
        const remindersToDelete = (
          await Promise.all(uniqueIds.map((id) => reminders.getById(id)))
        ).filter((candidate): candidate is Reminder => candidate !== null);
        if (remindersToDelete.length === 0) return [];

        const cancelOutcomes = await Promise.all(
          remindersToDelete.map(async (reminder) => {
            const hasPrevious = Boolean(reminder.previousNotificationId);
            const hasTarget = Boolean(reminder.targetNotificationId);
            const hasTracked = unpersistedNotificationsByReminderId.has(reminder.id);
            const [previousResult, targetResult, trackedResult] = await Promise.allSettled([
              hasPrevious
                ? notifications.cancelOne(reminder.previousNotificationId)
                : Promise.resolve(),
              hasTarget
                ? notifications.cancelOne(reminder.targetNotificationId)
                : Promise.resolve(),
              hasTracked ? cancelTrackedUnpersistedNotifications(reminder.id) : Promise.resolve(),
            ]);

            return {
              reminder,
              previousCancelled: hasPrevious && previousResult.status === 'fulfilled',
              targetCancelled: hasTarget && targetResult.status === 'fulfilled',
              failed:
                previousResult.status === 'rejected' ||
                targetResult.status === 'rejected' ||
                trackedResult.status === 'rejected',
              failureReason:
                previousResult.status === 'rejected'
                  ? previousResult.reason
                  : targetResult.status === 'rejected'
                    ? targetResult.reason
                    : trackedResult.status === 'rejected'
                      ? trackedResult.reason
                      : undefined,
            };
          }),
        );
        const failedCancellation = cancelOutcomes.find((outcome) => outcome.failed);
        if (failedCancellation) {
          await Promise.allSettled(
            cancelOutcomes
              .filter((outcome) => outcome.previousCancelled || outcome.targetCancelled)
              .map(async ({ reminder, previousCancelled, targetCancelled }) => {
                try {
                  await reminders.updateNotificationIds(reminder.id, {
                    previousNotificationId: previousCancelled
                      ? null
                      : reminder.previousNotificationId,
                    targetNotificationId: targetCancelled ? null : reminder.targetNotificationId,
                  });
                } catch (error) {
                  console.warn(
                    'Failed to clear cancelled reminder notification ids after bulk delete failure',
                    error,
                  );
                }
              }),
          );
          throw failedCancellation.failureReason;
        }
        const deletedIds = remindersToDelete.map((reminder) => reminder.id);
        await reminders.deleteMany(deletedIds);
        deletedIds.forEach(clearInvalidatedDbNotificationIds);
        await widget.sync();
        return deletedIds;
      });
    },

    async updateTitle(id: string, title: string, options?: TitleUpdateOptions) {
      const normalizedTitle = normalizeReminderTitle(title);

      return enqueueNotificationSync(async () => {
        const reminder = await reminders.getById(id);
        if (!reminder) return null;
        if (normalizedTitle === reminder.title) return reminder;

        const now = options?.now ?? new Date();
        const cancelledTracked = await cancelTrackedUnpersistedNotifications(id);
        const {
          remainingIds,
          cancelledPrevious,
          cancelledTarget,
          cancellationError,
          hasCancellationError,
        } = await cancelExistingOsNotifications(reminder);

        if (cancelledPrevious || cancelledTarget) {
          try {
            // Keep recovery possible with the existing reminder even if saving the update fails.
            await reminders.updateNotificationIds(id, remainingIds);
            if (cancelledPrevious) clearInvalidatedDbNotificationId(id, 'previous');
            if (cancelledTarget) clearInvalidatedDbNotificationId(id, 'target');
          } catch (clearError) {
            if (cancelledPrevious && reminder.previousNotificationId !== null) {
              trackInvalidatedDbNotificationId(id, 'previous', reminder.previousNotificationId);
            }
            if (cancelledTarget && reminder.targetNotificationId !== null) {
              trackInvalidatedDbNotificationId(id, 'target', reminder.targetNotificationId);
            }
            await restoreCancelledSlotsForTitleUpdate(
              reminder,
              {
                previous: cancelledPrevious,
                target: cancelledTarget,
              },
              remainingIds,
              now,
            );
            throw clearError;
          }
        }
        if (hasCancellationError) throw cancellationError;

        const cancelledExistingNotifications =
          cancelledTracked || cancelledPrevious || cancelledTarget;

        let updatedReminder: Reminder | null;
        try {
          updatedReminder = await reminders.updateTitle(id, normalizedTitle);
        } catch (saveError) {
          if (cancelledExistingNotifications) {
            let latestReminder: Reminder | null = null;
            try {
              latestReminder = await reminders.getById(id);
            } catch (readError) {
              console.warn('Failed to reload reminder after title update failure', readError);
            }
            if (latestReminder) {
              await scheduleNotificationsForTitleUpdate(
                {
                  ...latestReminder,
                  previousNotificationId: null,
                  targetNotificationId: null,
                },
                now,
                {
                  cancelFailure:
                    'Failed to cancel restored notifications after title update failure',
                  refreshFailure:
                    'Failed to restore reminder notifications after title update failure',
                },
              );
              if (latestReminder.title !== reminder.title) {
                try {
                  await widget.sync();
                } catch (syncError) {
                  console.warn('Failed to sync widget after title update failure', syncError);
                }
              }
            }
          }
          throw saveError;
        }
        if (!updatedReminder) return null;

        const persistedReminder = await scheduleNotificationsForTitleUpdate(updatedReminder, now, {
          cancelFailure: 'Failed to cancel replacement notifications after title update',
          refreshFailure: 'Failed to refresh reminder notifications after title update',
        });

        await widget.sync();
        return persistedReminder;
      });
    },

    updateSchedule(
      id: string,
      input: UpdateReminderScheduleInput,
      options?: ScheduleUpdateOptions,
    ): Promise<UpdateReminderScheduleResult | null> {
      return enqueueNotificationSync(async () => {
        const reminder = await reminders.getById(id);
        if (!reminder) return null;

        const now = options?.now ?? new Date();
        if (isReminderExpired(reminder, now) && (await proAccess.getState()) === 'free') {
          const activeReminders = await reminders.listActive(now);
          if (activeReminders.length >= FREE_ACTIVE_REMINDER_LIMIT) {
            throw new ActiveReminderLimitReachedError();
          }
        }
        const currentSettings = await settings.get();
        const schedule = buildReminderSchedule({
          dateOffset: 0,
          customTargetDate: input.targetDate,
          targetTime: input.targetTime,
          allDay: input.allDay ?? reminder.allDay ?? false,
          allDayNotifyTime: currentSettings.allDayNotifyTime ?? '09:00',
          previousNotifyTime: currentSettings.previousNotifyTime,
          now,
        });
        const nextTargetAt = schedule.targetAt.toISOString();
        const nextTargetNotifyAt = schedule.targetNotifyAt.toISOString();
        const nextPreviousNotifyAt = schedule.previousNotifyAt.toISOString();
        const nextExpiresAt = schedule.expiresAt.toISOString();
        const nextAllDay = input.allDay ?? reminder.allDay ?? false;

        if (
          (nextAllDay && schedule.expiresAt.getTime() <= now.getTime()) ||
          (!nextAllDay && schedule.targetAt.getTime() <= now.getTime())
        ) {
          throw new Error('Reminder target time must be in the future');
        }

        if (
          nextTargetAt === reminder.targetAt &&
          nextTargetNotifyAt === reminder.targetNotifyAt &&
          nextPreviousNotifyAt === reminder.previousNotifyAt &&
          nextAllDay === (reminder.allDay ?? false)
        ) {
          return { reminder, notification: { status: 'unchanged' } };
        }

        await cancelExistingNotificationsForUpdate(id, reminder);

        let persistedReminder = await reminders.updateSchedule(id, {
          allDay: nextAllDay,
          targetAt: nextTargetAt,
          previousNotifyAt: nextPreviousNotifyAt,
          targetNotifyAt: nextTargetNotifyAt,
          expiresAt: nextExpiresAt,
          previousNotificationId: null,
          targetNotificationId: null,
          status: 'active',
        });
        if (!persistedReminder) return null;
        clearInvalidatedDbNotificationIds(id);

        let notification = schedulingFailedResult;
        try {
          notification = await notifications.schedule(persistedReminder, {
            permissionMode: 'check-only',
          });
          const hasReplacement =
            notification.ids.previousNotificationId !== null ||
            notification.ids.targetNotificationId !== null;
          if (hasReplacement) {
            const reminderWithNotification = await reminders.updateNotificationIds(
              id,
              notification.ids,
            );
            if (reminderWithNotification) {
              persistedReminder = reminderWithNotification;
            } else {
              await notifications.cancel({ ...persistedReminder, ...notification.ids });
              notification = schedulingFailedResult;
            }
          }
        } catch (error) {
          if (
            notification.ids.previousNotificationId !== null ||
            notification.ids.targetNotificationId !== null
          ) {
            await notifications
              .cancel({ ...persistedReminder, ...notification.ids })
              .catch((cancelError) => {
                console.warn('Failed to cancel replacement notifications', cancelError);
              });
            notification = schedulingFailedResult;
          }
          console.warn('Failed to schedule reminder notifications after schedule update', error);
        }

        await widget.sync();
        return { reminder: persistedReminder, notification };
      });
    },

    async updatePreviousNotifyTime(
      previousNotifyTime: string,
      options?: ScheduleUpdateOptions,
    ): Promise<UpdatePreviousNotifyTimeResult> {
      buildPreviousNotifyAt(options?.now ?? new Date(), previousNotifyTime);

      return enqueueNotificationSync(async () => {
        const now = options?.now ?? new Date();
        const currentSettings = await settings.get();
        if (currentSettings.previousNotifyTime === previousNotifyTime) {
          return {
            settings: currentSettings,
            changedReminderCount: 0,
            skippedPastCount: 0,
            failedReminderCount: 0,
          };
        }

        const updatedSettings = await settings.updatePreviousNotifyTime(previousNotifyTime);
        const activeReminders = await reminders.listActive(now);
        let changedReminderCount = 0;
        let skippedPastCount = 0;
        let failedReminderCount = 0;

        for (const reminder of activeReminders) {
          const nextPreviousNotifyAt = buildPreviousNotifyAt(
            reminder.targetAt,
            previousNotifyTime,
          ).toISOString();
          if (nextPreviousNotifyAt === reminder.previousNotifyAt) {
            continue;
          }

          try {
            const updatedReminder = await replaceNotificationTime(
              reminder,
              'previous',
              nextPreviousNotifyAt,
            );
            if (!updatedReminder) {
              failedReminderCount += 1;
              continue;
            }

            changedReminderCount += 1;

            const oldWasUpcoming = new Date(reminder.previousNotifyAt).getTime() > now.getTime();
            const nextIsUpcoming = new Date(nextPreviousNotifyAt).getTime() > now.getTime();
            if (!nextIsUpcoming) {
              if (oldWasUpcoming) {
                skippedPastCount += 1;
              }
              continue;
            }

            const notification = await notifications.schedulePrevious(updatedReminder, {
              permissionMode: 'check-only',
            });
            if (notification.status !== 'scheduled') {
              failedReminderCount += 1;
              continue;
            }

            let reminderWithNotification: Reminder | null = null;
            try {
              reminderWithNotification = await reminders.updatePreviousSchedule(reminder.id, {
                previousNotifyAt: nextPreviousNotifyAt,
                previousNotificationId: notification.notificationId,
              });
            } finally {
              if (!reminderWithNotification) {
                await notifications.cancelOne(notification.notificationId);
              }
            }
            if (!reminderWithNotification) {
              failedReminderCount += 1;
            }
          } catch (error) {
            console.warn('Failed to apply shared previous notification time', error);
            failedReminderCount += 1;
          }
        }

        return {
          settings: updatedSettings,
          changedReminderCount,
          skippedPastCount,
          failedReminderCount,
        };
      });
    },

    async updateAllDayNotifyTime(allDayNotifyTime: string, options?: ScheduleUpdateOptions) {
      buildAllDayTargetNotifyAt(options?.now ?? new Date(), allDayNotifyTime);

      return enqueueNotificationSync(async () => {
        const now = options?.now ?? new Date();
        const currentSettings = await settings.get();
        if (currentSettings.allDayNotifyTime === allDayNotifyTime) {
          return {
            settings: currentSettings,
            changedReminderCount: 0,
            skippedPastCount: 0,
            failedReminderCount: 0,
          };
        }
        const updatedSettings = settings.updateAllDayNotifyTime
          ? await settings.updateAllDayNotifyTime(allDayNotifyTime)
          : await settings.get();
        const activeReminders = await reminders.listActive(now);
        let changedReminderCount = 0;
        let skippedPastCount = 0;
        let failedReminderCount = 0;
        for (const reminder of activeReminders.filter((item) => item.allDay === true)) {
          const nextTargetNotifyAt = buildAllDayTargetNotifyAt(
            reminder.targetAt,
            allDayNotifyTime,
          ).toISOString();
          if (nextTargetNotifyAt === reminder.targetNotifyAt) continue;
          try {
            const updated = await replaceNotificationTime(reminder, 'target', nextTargetNotifyAt);
            if (!updated) {
              failedReminderCount += 1;
              continue;
            }
            changedReminderCount += 1;
            const oldWasUpcoming = new Date(reminder.targetNotifyAt).getTime() > now.getTime();
            const nextIsUpcoming = new Date(nextTargetNotifyAt).getTime() > now.getTime();
            if (!nextIsUpcoming) {
              if (oldWasUpcoming) {
                skippedPastCount += 1;
              }
              continue;
            }
            const result = await notifications.scheduleTarget(updated, {
              permissionMode: 'check-only',
            });
            if (result.status !== 'scheduled') {
              failedReminderCount += 1;
              continue;
            }
            let saved: Reminder | null = null;
            try {
              saved = await reminders.updateTargetSchedule(reminder.id, {
                targetAt: reminder.targetAt,
                targetNotifyAt: nextTargetNotifyAt,
                targetNotificationId: result.notificationId,
              });
            } finally {
              if (!saved) {
                await notifications.cancelOne(result.notificationId);
              }
            }
            if (!saved) {
              failedReminderCount += 1;
            }
          } catch {
            failedReminderCount += 1;
          }
        }
        return {
          settings: updatedSettings,
          changedReminderCount,
          skippedPastCount,
          failedReminderCount,
        };
      });
    },

    listDepartureNotices: reminders.listDepartureNotices,

    acknowledgeDepartureNotices: reminders.acknowledgeDepartureNotices,

    async cleanup(now = new Date()) {
      const expiredReminders = await reminders.listExpired(now);
      if (expiredReminders.length === 0) return 0;

      await Promise.all(
        expiredReminders.map((reminder) => reminders.markExpired(reminder.id, now)),
      );
      await widget.sync();
      return expiredReminders.length;
    },
  };
}
