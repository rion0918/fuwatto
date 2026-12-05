import { and, asc, desc, eq, gt, inArray, lte, or } from 'drizzle-orm';

import { db } from '../../../db/client';
import {
  type NewReminderRow,
  type ReminderRow,
  reminders,
  reminderDepartures,
  reminderNotificationCancellations,
} from '../../../db/schema';
import { createId } from '../../../shared/utils/id';
import type {
  PendingNotificationCancellation,
  ReminderPreviousScheduleUpdate,
  ReminderRepository,
  ReminderTargetScheduleUpdate,
} from '../application/ports';
import type { Reminder } from '../domain/reminder';

function toDomain(row: ReminderRow): Reminder {
  return {
    id: row.id,
    title: row.title,
    allDay: row.allDay,
    targetAt: row.targetAt,
    previousNotifyAt: row.previousNotifyAt,
    targetNotifyAt: row.targetNotifyAt,
    expiresAt: row.expiresAt,
    previousNotificationId: row.previousNotificationId,
    targetNotificationId: row.targetNotificationId,
    status: row.status,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

async function getById(id: string) {
  const rows = await db.select().from(reminders).where(eq(reminders.id, id)).limit(1);
  return rows[0] ? toDomain(rows[0]) : null;
}

function pendingNotificationCancellationCondition({
  reminderId,
  slot,
  notificationId,
}: PendingNotificationCancellation) {
  return and(
    eq(reminderNotificationCancellations.reminderId, reminderId),
    eq(reminderNotificationCancellations.slot, slot),
    eq(reminderNotificationCancellations.notificationId, notificationId),
  );
}

async function updateNotificationSchedule(
  id: string,
  update: ReminderPreviousScheduleUpdate | ReminderTargetScheduleUpdate,
  cancelledNotificationId?: string,
) {
  // A failed readback must roll back the write before callers cancel the new notification.
  return db.transaction((transaction) => {
    const slot = 'previousNotificationId' in update ? 'previous' : 'target';
    const idColumn =
      slot === 'previous' ? reminders.previousNotificationId : reminders.targetNotificationId;
    const result = transaction
      .update(reminders)
      .set({ ...update, updatedAt: new Date().toISOString() })
      .where(
        cancelledNotificationId === undefined
          ? eq(reminders.id, id)
          : and(eq(reminders.id, id), eq(idColumn, cancelledNotificationId)),
      )
      .run();
    if (result.changes === 0) return null;
    const rows = transaction.select().from(reminders).where(eq(reminders.id, id)).limit(1).all();
    if (rows[0] && cancelledNotificationId !== undefined) {
      transaction
        .delete(reminderNotificationCancellations)
        .where(
          pendingNotificationCancellationCondition({
            reminderId: id,
            slot,
            notificationId: cancelledNotificationId,
          }),
        )
        .run();
    }
    return rows[0] ? toDomain(rows[0]) : null;
  });
}

export const sqliteReminderRepository: ReminderRepository = {
  async listActive(now = new Date()) {
    const rows = await db
      .select()
      .from(reminders)
      .where(and(eq(reminders.status, 'active'), gt(reminders.expiresAt, now.toISOString())))
      .orderBy(asc(reminders.targetAt));
    return rows.map(toDomain);
  },

  async listExpired(now = new Date()) {
    const rows = await db
      .select()
      .from(reminders)
      .where(and(eq(reminders.status, 'active'), lte(reminders.expiresAt, now.toISOString())))
      .orderBy(asc(reminders.expiresAt));
    return rows.map(toDomain);
  },

  async listVisible(includeExpired, now = new Date()) {
    const nowIso = now.toISOString();
    const activeRows = await db
      .select()
      .from(reminders)
      .where(and(eq(reminders.status, 'active'), gt(reminders.expiresAt, nowIso)))
      .orderBy(asc(reminders.targetAt));

    if (!includeExpired) return activeRows.map(toDomain);

    const expiredRows = await db
      .select()
      .from(reminders)
      .where(
        or(
          eq(reminders.status, 'expired'),
          and(eq(reminders.status, 'active'), lte(reminders.expiresAt, nowIso)),
        ),
      )
      .orderBy(desc(reminders.targetAt));

    return [...activeRows, ...expiredRows].map(toDomain);
  },

  async listRetainedExpired() {
    const rows = await db
      .select()
      .from(reminders)
      .where(eq(reminders.status, 'expired'))
      .orderBy(desc(reminders.targetAt));
    return rows.map(toDomain);
  },

  getById,

  async insert(draft) {
    const now = new Date().toISOString();
    const row: NewReminderRow = {
      id: createId('reminder'),
      ...draft,
      status: 'active',
      createdAt: now,
      updatedAt: now,
    };
    await db.insert(reminders).values(row);
    return toDomain({
      ...row,
      previousNotificationId: null,
      targetNotificationId: null,
    } as ReminderRow);
  },

  async updateNotificationIds(id, notificationIds) {
    await db
      .update(reminders)
      .set({ ...notificationIds, updatedAt: new Date().toISOString() })
      .where(eq(reminders.id, id));
    return getById(id);
  },

  async updateTitle(id, title) {
    return db.transaction((transaction) => {
      transaction
        .update(reminders)
        .set({ title, updatedAt: new Date().toISOString() })
        .where(eq(reminders.id, id))
        .run();
      const rows = transaction.select().from(reminders).where(eq(reminders.id, id)).limit(1).all();
      return rows[0] ? toDomain(rows[0]) : null;
    });
  },

  async updateSchedule(id, update) {
    await db
      .update(reminders)
      .set({ ...update, updatedAt: new Date().toISOString() })
      .where(eq(reminders.id, id));
    return getById(id);
  },

  updateTargetSchedule: updateNotificationSchedule,

  updatePreviousSchedule: updateNotificationSchedule,

  async listPendingNotificationCancellations() {
    return db.select().from(reminderNotificationCancellations);
  },

  async recordPendingNotificationCancellation(cancellation) {
    await db.insert(reminderNotificationCancellations).values(cancellation).onConflictDoNothing();
  },

  async completePendingNotificationCancellation(cancellation) {
    const { reminderId, slot, notificationId } = cancellation;
    const idColumn =
      slot === 'previous' ? reminders.previousNotificationId : reminders.targetNotificationId;
    const clearId =
      slot === 'previous' ? { previousNotificationId: null } : { targetNotificationId: null };
    db.transaction((transaction) => {
      transaction
        .update(reminders)
        .set({ ...clearId, updatedAt: new Date().toISOString() })
        .where(and(eq(reminders.id, reminderId), eq(idColumn, notificationId)))
        .run();
      transaction
        .delete(reminderNotificationCancellations)
        .where(pendingNotificationCancellationCondition(cancellation))
        .run();
    });
  },

  async markExpired(id, now) {
    await db
      .update(reminders)
      .set({ status: 'expired', updatedAt: new Date().toISOString() })
      .where(
        and(
          eq(reminders.id, id),
          eq(reminders.status, 'active'),
          lte(reminders.expiresAt, now.toISOString()),
        ),
      );
  },

  async deleteMany(ids) {
    if (ids.length > 0) await db.delete(reminders).where(inArray(reminders.id, ids));
  },

  async deleteExpiredWithNotice(ids, now) {
    if (ids.length === 0) return 0;
    return db.transaction((transaction) => {
      const expired = and(
        inArray(reminders.id, ids),
        or(eq(reminders.status, 'expired'), lte(reminders.expiresAt, now.toISOString())),
      );
      const rows = transaction.select().from(reminders).where(expired).all();
      if (rows.length === 0) return 0;
      transaction
        .insert(reminderDepartures)
        .values(
          rows.map((row) => ({
            id: row.id,
            title: row.title,
            allDay: row.allDay,
            targetAt: row.targetAt,
          })),
        )
        .onConflictDoNothing()
        .run();
      return transaction.delete(reminders).where(expired).run().changes;
    });
  },

  async listDepartureNotices() {
    return db.select().from(reminderDepartures).orderBy(desc(reminderDepartures.targetAt));
  },

  async acknowledgeDepartureNotices(ids) {
    if (ids.length > 0)
      await db.delete(reminderDepartures).where(inArray(reminderDepartures.id, ids));
  },

  async deleteById(id) {
    await db.delete(reminders).where(eq(reminders.id, id));
  },
};
