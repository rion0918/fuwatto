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

  function enqueueNotificationSync<T>(task: () => Promise<T>): Promise<T> {
    const next = notificationSyncQueue.then(task, task);
    notificationSyncQueue = next.catch(() => {});
    return next;
  }

  async function cancelExistingNotificationsForUpdate(
    id: string,
    reminder: Reminder,
  ): Promise<boolean> {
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
    const clearedAny =
      remainingIds.previousNotificationId !== reminder.previousNotificationId ||
      remainingIds.targetNotificationId !== reminder.targetNotificationId;
    if (clearedAny) {
      // Keep recovery possible with the existing reminder even if saving the update fails.
      await reminders.updateNotificationIds(id, remainingIds);
    }
    if (previousCancellation.status === 'rejected') throw previousCancellation.reason;
    if (targetCancellation.status === 'rejected') throw targetCancellation.reason;
    return clearedAny;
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
        await notifications.cancel({ ...targetReminder, ...scheduledIds }).catch((cancelError) => {
          console.warn(messages.cancelFailure, cancelError);
        });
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
        let scheduledNotificationIds: Set<string> | null = null;
        if (
          notifications.getScheduledNotificationIds &&
          activeReminders.some(
            (activeReminder) =>
              (activeReminder.targetNotificationId !== null &&
                new Date(activeReminder.targetNotifyAt).getTime() > referenceNow.getTime()) ||
              (activeReminder.previousNotificationId !== null &&
                new Date(activeReminder.previousNotifyAt).getTime() > referenceNow.getTime()),
          )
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
          try {
            const expectedPreviousNotifyAt = buildPreviousNotifyAt(
              reminder.targetAt,
              currentSettings.previousNotifyTime,
            ).toISOString();

            if (reminder.previousNotifyAt !== expectedPreviousNotifyAt) {
              const oldPreviousNotificationId = reminder.previousNotificationId;
              const reconciled = await reminders.updatePreviousSchedule(reminder.id, {
                previousNotifyAt: expectedPreviousNotifyAt,
                previousNotificationId: null,
              });
              if (!reconciled) {
                remaining += 1;
                continue;
              }
              reminder = reconciled;
              await notifications.cancelOne(oldPreviousNotificationId);
            }

            if (reminder.allDay === true) {
              const expectedTargetNotifyAt = buildAllDayTargetNotifyAt(
                reminder.targetAt,
                currentSettings.allDayNotifyTime ?? '09:00',
              ).toISOString();

              if (reminder.targetNotifyAt !== expectedTargetNotifyAt) {
                const oldTargetNotificationId = reminder.targetNotificationId;
                const reconciled = await reminders.updateTargetSchedule(reminder.id, {
                  targetAt: reminder.targetAt,
                  targetNotifyAt: expectedTargetNotifyAt,
                  targetNotificationId: null,
                });
                if (!reconciled) {
                  remaining += 1;
                  continue;
                }
                reminder = reconciled;
                await notifications.cancelOne(oldTargetNotificationId);
              }
            }

            const targetIsFuture =
              new Date(reminder.targetNotifyAt).getTime() > referenceNow.getTime();
            const targetMissingFromOs =
              reminder.targetNotificationId !== null &&
              scheduledNotificationIds !== null &&
              !scheduledNotificationIds.has(reminder.targetNotificationId);

            if (targetIsFuture && (reminder.targetNotificationId === null || targetMissingFromOs)) {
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

            const previousIsFuture =
              new Date(reminder.previousNotifyAt).getTime() > referenceNow.getTime();
            const previousMissingFromOs =
              reminder.previousNotificationId !== null &&
              scheduledNotificationIds !== null &&
              !scheduledNotificationIds.has(reminder.previousNotificationId);

            if (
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

        await notifications.cancel(reminder);
        await reminders.deleteById(id);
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
            const [previousResult, targetResult] = await Promise.allSettled([
              hasPrevious
                ? notifications.cancelOne(reminder.previousNotificationId)
                : Promise.resolve(),
              hasTarget
                ? notifications.cancelOne(reminder.targetNotificationId)
                : Promise.resolve(),
            ]);

            return {
              reminder,
              previousCancelled: hasPrevious && previousResult.status === 'fulfilled',
              targetCancelled: hasTarget && targetResult.status === 'fulfilled',
              failed: previousResult.status === 'rejected' || targetResult.status === 'rejected',
              failureReason:
                previousResult.status === 'rejected'
                  ? previousResult.reason
                  : targetResult.status === 'rejected'
                    ? targetResult.reason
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

        const cancelledExistingNotifications = await cancelExistingNotificationsForUpdate(
          id,
          reminder,
        );

        const now = options?.now ?? new Date();
        let updatedReminder: Reminder | null;
        try {
          updatedReminder = await reminders.updateTitle(id, normalizedTitle);
        } catch (saveError) {
          if (cancelledExistingNotifications) {
            await scheduleNotificationsForTitleUpdate(
              {
                ...reminder,
                previousNotificationId: null,
                targetNotificationId: null,
              },
              now,
              {
                cancelFailure: 'Failed to cancel restored notifications after title update failure',
                refreshFailure:
                  'Failed to restore reminder notifications after title update failure',
              },
            );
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
            const updatedReminder = await reminders.updatePreviousSchedule(reminder.id, {
              previousNotifyAt: nextPreviousNotifyAt,
              previousNotificationId: null,
            });
            if (!updatedReminder) {
              failedReminderCount += 1;
              continue;
            }

            changedReminderCount += 1;
            await notifications.cancelOne(reminder.previousNotificationId);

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

            const reminderWithNotification = await reminders.updatePreviousSchedule(reminder.id, {
              previousNotifyAt: nextPreviousNotifyAt,
              previousNotificationId: notification.notificationId,
            });
            if (!reminderWithNotification) {
              await notifications.cancelOne(notification.notificationId);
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
            const updated = await reminders.updateTargetSchedule(reminder.id, {
              targetAt: reminder.targetAt,
              targetNotifyAt: nextTargetNotifyAt,
              targetNotificationId: null,
            });
            if (!updated) {
              failedReminderCount += 1;
              continue;
            }
            changedReminderCount += 1;
            await notifications.cancelOne(reminder.targetNotificationId);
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
            const saved = await reminders.updateTargetSchedule(reminder.id, {
              targetAt: reminder.targetAt,
              targetNotifyAt: nextTargetNotifyAt,
              targetNotificationId: result.notificationId,
            });
            if (!saved) {
              await notifications.cancelOne(result.notificationId);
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
