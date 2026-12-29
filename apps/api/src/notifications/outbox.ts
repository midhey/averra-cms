import { and, desc, eq, gte, inArray, lt, lte, or, sql } from 'drizzle-orm'
import { notificationOutbox } from '../db/schema'
import { type DbOrTx, retryDelayMs, SENDING_LEASE_MS } from '../mail/outbox'
import type { EnqueueContext, QueuedEvent } from './channel'

// Очередь уведомлений каналов, кроме почты (паттерн outbox, как у писем — mail/outbox.ts):
// сообщение пишется в базу вместе с событием, а уходит потом, с повторами и растущей паузой.
// Данные события живут только до отправки или окончательной неудачи: ручного «Повторить» у
// уведомлений нет, и копия полей заявки дольше не нужна. Время — параметром: тесты двигают часы

/** Сообщение, которое обработчик взял в отправку */
export type ClaimedNotification = {
  id: string
  claimId: string
  channel: string
  address: string
  event: string
  data: unknown
  attempts: number
  /** Сайт и заявка события: по ним запасное письмо владельцам, если чат заявку не принял */
  siteId: string | null
  leadId: string | null
}

/** Поставить сообщения в очередь тем же объектом базы или транзакции, что и событие */
export async function enqueueNotifications(
  { tx, now, siteId, leadId }: EnqueueContext,
  channel: string,
  item: QueuedEvent,
  targets: readonly { address: string; recipientId?: string | null }[],
) {
  if (targets.length === 0) return
  await tx.insert(notificationOutbox).values(
    targets.map((target) => ({
      channel,
      address: target.address,
      recipientId: target.recipientId ?? null,
      event: item.event,
      data: item.data,
      siteId,
      leadId,
      nextAttemptAt: now,
      createdAt: now,
    })),
  )
}

/** Что обработчику нужно от взятого сообщения */
const claimedColumns = {
  id: notificationOutbox.id,
  channel: notificationOutbox.channel,
  address: notificationOutbox.address,
  event: notificationOutbox.event,
  data: notificationOutbox.data,
  attempts: notificationOutbox.attempts,
  siteId: notificationOutbox.siteId,
  leadId: notificationOutbox.leadId,
}

export function notificationOutboxRepo(db: DbOrTx) {
  /** Только сообщение, которое взял именно этот обработчик */
  const claimed = (item: Pick<ClaimedNotification, 'id' | 'claimId'>) =>
    and(eq(notificationOutbox.id, item.id), eq(notificationOutbox.claimId, item.claimId))
  const leaseFrom = (now: Date) => new Date(now.getTime() + SENDING_LEASE_MS)

  return {
    /**
     * Забирает до limit сообщений готовых каналов, которым пора уходить: FOR UPDATE SKIP LOCKED
     * и sending одним запросом, как у писем. Сообщения выключенного или выжидающего канала
     * не берутся вовсе — они ждут, пока канал оживёт
     */
    async claimDue({
      now,
      limit,
      maxAttempts,
      channels,
    }: {
      now: Date
      limit: number
      maxAttempts: number
      channels: readonly string[]
    }): Promise<ClaimedNotification[]> {
      if (channels.length === 0) return []
      const claimId = crypto.randomUUID()
      const due = db
        .select({ id: notificationOutbox.id })
        .from(notificationOutbox)
        .where(
          and(
            inArray(notificationOutbox.channel, [...channels]),
            or(
              and(
                eq(notificationOutbox.status, 'pending'),
                lte(notificationOutbox.nextAttemptAt, now),
              ),
              and(
                eq(notificationOutbox.status, 'sending'),
                lte(notificationOutbox.lockedUntil, now),
                lt(notificationOutbox.attempts, maxAttempts),
              ),
            ),
          ),
        )
        .orderBy(notificationOutbox.nextAttemptAt, notificationOutbox.createdAt)
        .limit(limit)
        .for('update', { skipLocked: true })
      const rows = await db
        .update(notificationOutbox)
        .set({
          status: 'sending',
          claimId,
          lockedUntil: leaseFrom(now),
        })
        .where(inArray(notificationOutbox.id, due))
        .returning({
          ...claimedColumns,
          nextAttemptAt: notificationOutbox.nextAttemptAt,
          createdAt: notificationOutbox.createdAt,
        })
      return rows
        .sort(
          (a, b) =>
            a.nextAttemptAt.getTime() - b.nextAttemptAt.getTime() ||
            a.createdAt.getTime() - b.createdAt.getTime(),
        )
        .map(({ nextAttemptAt: _, createdAt: __, ...row }) => ({ ...row, claimId }))
    },

    /**
     * Начать попытку: продлить аренду перед отправкой и засчитать попытку — как у писем
     * (mail/outbox.ts). undefined — сообщение уже взял другой обработчик, и отправлять его нельзя
     * (ушло бы дважды)
     */
    async startAttempt(
      item: ClaimedNotification,
      now: Date,
    ): Promise<ClaimedNotification | undefined> {
      const [row] = await db
        .update(notificationOutbox)
        .set({
          lockedUntil: leaseFrom(now),
          lastAttemptAt: now,
          attempts: sql`${notificationOutbox.attempts} + 1`,
        })
        .where(and(claimed(item), eq(notificationOutbox.status, 'sending')))
        .returning({ attempts: notificationOutbox.attempts })
      return row && { ...item, attempts: row.attempts }
    },

    /**
     * Застрявшие в sending с истёкшей арендой, у которых кончились попытки: отправлять их больше
     * нельзя, остаётся записать неудачу (fail) — и о заявке ещё предупредить владельцев. Берутся с
     * арендой, как на отправку: не вышло записать — вернутся через SENDING_LEASE_MS
     */
    async claimStale({
      now,
      maxAttempts,
    }: {
      now: Date
      maxAttempts: number
    }): Promise<ClaimedNotification[]> {
      const claimId = crypto.randomUUID()
      const rows = await db
        .update(notificationOutbox)
        .set({ claimId, lockedUntil: leaseFrom(now) })
        .where(
          and(
            eq(notificationOutbox.status, 'sending'),
            lte(notificationOutbox.lockedUntil, now),
            gte(notificationOutbox.attempts, maxAttempts),
          ),
        )
        .returning(claimedColumns)
      return rows.map((row) => ({ ...row, claimId }))
    },

    /** Отпустить сообщение, до которого не дошло */
    async release(item: ClaimedNotification, now: Date) {
      await db
        .update(notificationOutbox)
        .set({ status: 'pending', nextAttemptAt: now, claimId: null, lockedUntil: null })
        .where(claimed(item))
    },

    /** Сломался канал, а не сообщение: начатая попытка возвращается, причину видно */
    async returnAttempt(item: ClaimedNotification, { now, error }: { now: Date; error: string }) {
      await db
        .update(notificationOutbox)
        .set({
          status: 'pending',
          attempts: sql`${notificationOutbox.attempts} - 1`,
          nextAttemptAt: now,
          lastError: error.slice(0, 1000),
          claimId: null,
          lockedUntil: null,
        })
        .where(claimed(item))
    },

    /** Ушло: данные события стираются — в них персональные данные */
    async markSent(
      item: ClaimedNotification,
      { now, messageId }: { now: Date; messageId: string },
    ) {
      await db
        .update(notificationOutbox)
        .set({
          status: 'sent',
          sentAt: now,
          messageId,
          data: null,
          lastError: null,
          claimId: null,
          lockedUntil: null,
        })
        .where(claimed(item))
    },

    /**
     * Попытка не удалась, будет ещё одна: через retryDelayMs, но не раньше, чем просил канал
     */
    async retryLater(
      item: ClaimedNotification,
      { now, error, retryAfterMs = 0 }: { now: Date; error: string; retryAfterMs?: number },
    ) {
      const delay = Math.max(retryDelayMs(item.attempts), retryAfterMs)
      await db
        .update(notificationOutbox)
        .set({
          status: 'pending',
          nextAttemptAt: new Date(now.getTime() + delay),
          lastError: error.slice(0, 1000),
          claimId: null,
          lockedUntil: null,
        })
        .where(claimed(item))
    },

    /**
     * Не отправлено окончательно: данные стираются. false — сообщение уже не наше (его взял другой
     * обработчик или удалили вместе с заявкой)
     */
    async fail(item: ClaimedNotification, error: string) {
      const rows = await db
        .update(notificationOutbox)
        .set({
          status: 'failed',
          lastError: error.slice(0, 1000),
          data: null,
          claimId: null,
          lockedUntil: null,
        })
        .where(claimed(item))
        .returning({ id: notificationOutbox.id })
      return rows.length > 0
    },

    /**
     * Удаляет сообщения старше retentionDays — отправленные, неотправленные и так и не ушедшие
     * (канал был выключен): в данных ждущих — персональные данные
     */
    async cleanup({ now, retentionDays }: { now: Date; retentionDays: number }) {
      const before = new Date(now.getTime() - retentionDays * 24 * 60 * 60 * 1000)
      const deleted = await db
        .delete(notificationOutbox)
        .where(
          or(
            and(eq(notificationOutbox.status, 'sent'), lt(notificationOutbox.sentAt, before)),
            and(
              eq(notificationOutbox.status, 'failed'),
              lt(
                sql`coalesce(${notificationOutbox.lastAttemptAt}, ${notificationOutbox.createdAt})`,
                before,
              ),
            ),
            and(
              inArray(notificationOutbox.status, ['pending', 'sending']),
              lt(notificationOutbox.createdAt, before),
            ),
          ),
        )
        .returning({ id: notificationOutbox.id })
      return deleted.length
    },

    /** Последние сообщения для админки, новые сверху, без данных */
    list(limit = 50) {
      return db
        .select({
          id: notificationOutbox.id,
          channel: notificationOutbox.channel,
          address: notificationOutbox.address,
          event: notificationOutbox.event,
          status: notificationOutbox.status,
          attempts: notificationOutbox.attempts,
          lastError: notificationOutbox.lastError,
          sentAt: notificationOutbox.sentAt,
          createdAt: notificationOutbox.createdAt,
        })
        .from(notificationOutbox)
        .orderBy(desc(notificationOutbox.createdAt), desc(notificationOutbox.id))
        .limit(limit)
    },

    /**
     * Каналы, где сообщения ждут отправки с before и раньше: сколько и последняя ошибка. Так
     * видно, что канал «настроен», но не работает (Telegram недоступен с VPS, токен отозван):
     * сбой канала попытки не тратит, и сообщения просто копятся
     */
    async stuck(before: Date, channels?: readonly string[]) {
      if (channels && channels.length === 0) return []
      const rows = await db
        .select({
          channel: notificationOutbox.channel,
          count: sql<number>`count(*)::int`,
          lastError: sql<
            string | null
          >`(array_agg(${notificationOutbox.lastError} order by ${notificationOutbox.lastAttemptAt} desc nulls last))[1]`,
        })
        .from(notificationOutbox)
        .where(
          and(
            inArray(notificationOutbox.status, ['pending', 'sending']),
            lt(notificationOutbox.createdAt, before),
            ...(channels ? [inArray(notificationOutbox.channel, [...channels])] : []),
          ),
        )
        .groupBy(notificationOutbox.channel)
        .orderBy(notificationOutbox.channel)
      return rows.map((row) => ({ ...row, count: Number(row.count) }))
    },
  }
}

/**
 * Получатели, которые перестали принимать сообщения: последнее законченное сообщение (ушло или
 * окончательно не ушло) — неудача. Так выглядит чат, из которого бота выгнали или где его
 * заблокировали: Telegram отвечает 403 или «чат не найден», и повторять бессмысленно. Сбой
 * канала целиком (сеть, токен) сюда не попадает: такие сообщения ждут, а не падают. Ушло
 * следующее сообщение (чат вернули) — получатель снова живой
 */
export async function deadRecipients(tx: DbOrTx, recipientIds: readonly string[]) {
  if (recipientIds.length === 0) return new Set<string>()
  const rows = await tx
    .selectDistinctOn([notificationOutbox.recipientId], {
      recipientId: notificationOutbox.recipientId,
      status: notificationOutbox.status,
    })
    .from(notificationOutbox)
    .where(
      and(
        inArray(notificationOutbox.recipientId, [...recipientIds]),
        inArray(notificationOutbox.status, ['sent', 'failed']),
      ),
    )
    .orderBy(
      notificationOutbox.recipientId,
      desc(sql`coalesce(${notificationOutbox.lastAttemptAt}, ${notificationOutbox.createdAt})`),
    )
  return new Set(
    rows.flatMap((row) => (row.status === 'failed' && row.recipientId ? [row.recipientId] : [])),
  )
}

/** Удалить ждущие сообщения получателю, которого отвязывают: заявки ему больше не уходят */
export async function dropPendingFor(tx: DbOrTx, recipientId: string) {
  await tx
    .delete(notificationOutbox)
    .where(
      and(
        eq(notificationOutbox.recipientId, recipientId),
        inArray(notificationOutbox.status, ['pending', 'sending']),
      ),
    )
}

/**
 * Удалить все ждущие сообщения канала: сменился или удалён бот — прежним чатам новый бот не
 * напишет, и такие сообщения ушли бы только в «не отправлено»
 */
export async function dropPendingOfChannel(tx: DbOrTx, channel: string) {
  await tx
    .delete(notificationOutbox)
    .where(
      and(
        eq(notificationOutbox.channel, channel),
        inArray(notificationOutbox.status, ['pending', 'sending']),
      ),
    )
}
