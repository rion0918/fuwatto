import type { AppSettings } from '../../settings/domain/appSettings';
import type { ProAccessState } from '../../purchases/application/purchaseService';
import type { CreateReminderDraft, Reminder, ReminderDepartureNotice } from '../domain/reminder';

export type ReminderNotificationIds = Pick<
  Reminder,
  'previousNotificationId' | 'targetNotificationId'
>;

export type ReminderNotificationFailureReason =
  'notification-permission-denied' | 'target-time-passed' | 'scheduling-failed';

export type ReminderNotificationScheduleResult =
  | {
      status: 'scheduled';
      ids: ReminderNotificationIds;
    }
  | {
      status: 'partial';
      reason: 'previous-scheduling-failed';
      ids: ReminderNotificationIds;
    }
  | {
      status: 'not-scheduled';
      reason: ReminderNotificationFailureReason;
      ids: ReminderNotificationIds;
    };

export type ReminderNotificationScheduleOptions = {
  permissionMode?: 'request' | 'check-only';
};

export type ReminderSingleNotificationScheduleResult =
  | {
      status: 'scheduled';
      notificationId: string;
    }
  | {
      status: 'skipped';
      reason: 'time-passed';
      notificationId: null;
    }
  | {
      status: 'not-scheduled';
      reason: 'notification-permission-denied' | 'scheduling-failed';
      notificationId: null;
    };

export type ReminderTargetScheduleUpdate = Pick<
  Reminder,
  'targetAt' | 'targetNotifyAt' | 'targetNotificationId'
>;

export type ReminderScheduleUpdate = Pick<
  Reminder,
  | 'allDay'
  | 'targetAt'
  | 'previousNotifyAt'
  | 'targetNotifyAt'
  | 'expiresAt'
  | 'previousNotificationId'
  | 'targetNotificationId'
  | 'status'
>;

export type ReminderPreviousScheduleUpdate = Pick<
  Reminder,
  'previousNotifyAt' | 'previousNotificationId'
>;

export type NotificationSlot = 'previous' | 'target';

export type PendingNotificationCancellation = {
  reminderId: string;
  slot: NotificationSlot;
  notificationId: string;
};

export type ReminderRepository = {
  listActive(now?: Date): Promise<Reminder[]>;
  listVisible(includeExpired: boolean, now?: Date): Promise<Reminder[]>;
  listExpired(now?: Date): Promise<Reminder[]>;
  listRetainedExpired(): Promise<Reminder[]>;
  getById(id: string): Promise<Reminder | null>;
  insert(draft: CreateReminderDraft): Promise<Reminder>;
  updateNotificationIds(id: string, ids: ReminderNotificationIds): Promise<Reminder | null>;
  updateTitle(id: string, title: string): Promise<Reminder | null>;
  updateSchedule(id: string, update: ReminderScheduleUpdate): Promise<Reminder | null>;
  // A cancelled ID guards the slot update and retires its recovery record atomically.
  updateTargetSchedule(
    id: string,
    update: ReminderTargetScheduleUpdate,
    cancelledNotificationId?: string,
  ): Promise<Reminder | null>;
  updatePreviousSchedule(
    id: string,
    update: ReminderPreviousScheduleUpdate,
    cancelledNotificationId?: string,
  ): Promise<Reminder | null>;
  listPendingNotificationCancellations(): Promise<PendingNotificationCancellation[]>;
  recordPendingNotificationCancellation(
    cancellation: PendingNotificationCancellation,
  ): Promise<void>;
  completePendingNotificationCancellation(
    cancellation: PendingNotificationCancellation,
  ): Promise<void>;
  markExpired(id: string, now: Date): Promise<void>;
  deleteExpiredWithNotice(ids: string[], now: Date): Promise<number>;
  listDepartureNotices(): Promise<ReminderDepartureNotice[]>;
  acknowledgeDepartureNotices(ids: string[]): Promise<void>;
  deleteMany(ids: string[]): Promise<void>;
  deleteById(id: string): Promise<void>;
};

export type ReminderNotificationGateway = {
  schedule(
    reminder: Reminder,
    options: ReminderNotificationScheduleOptions,
  ): Promise<ReminderNotificationScheduleResult>;
  scheduleTest(
    reminder: Reminder,
    options: ReminderNotificationScheduleOptions,
  ): Promise<ReminderNotificationScheduleResult>;
  scheduleTarget(
    reminder: Reminder,
    options: ReminderNotificationScheduleOptions,
  ): Promise<ReminderSingleNotificationScheduleResult>;
  schedulePrevious(
    reminder: Reminder,
    options: ReminderNotificationScheduleOptions,
  ): Promise<ReminderSingleNotificationScheduleResult>;
  getLegacyScheduledNotificationIds(notificationIds: (string | null)[]): Promise<Set<string>>;
  getScheduledNotificationIds?(): Promise<Set<string>>;
  deleteLegacyChannels?(): Promise<void>;
  cancel(reminder: Reminder): Promise<void>;
  cancelOne(notificationId: string | null): Promise<void>;
};

export type ReminderNotificationChannelMigrationGateway = {
  getVersion(): Promise<number>;
  setVersion(version: number): Promise<void>;
};

export type ReminderSettingsGateway = {
  get(): Promise<AppSettings>;
  updatePreviousNotifyTime(previousNotifyTime: string): Promise<AppSettings>;
  updateAllDayNotifyTime?(allDayNotifyTime: string): Promise<AppSettings>;
};

export type WidgetSyncGateway = {
  sync(): Promise<void>;
};

export type ProAccessGateway = {
  getState(): Promise<ProAccessState>;
};

export type ReminderApplicationDependencies = {
  reminders: ReminderRepository;
  notifications: ReminderNotificationGateway;
  settings: ReminderSettingsGateway;
  widget: WidgetSyncGateway;
  proAccess: ProAccessGateway;
  notificationChannelMigration: ReminderNotificationChannelMigrationGateway;
};
