import { and, asc, eq, isNotNull, isNull, sql } from 'drizzle-orm'
import {
  learnAccess,
  learnCourses,
  learnPaidModuleAccess,
  learnPayments,
  learnUnits,
} from '../../db/schema'
import type { DbOrTx, Tx } from '../../mail/outbox'
import { moduleTitle } from './student-access'

export const dayMs = 86_400_000
export type Payment = typeof learnPayments.$inferSelect

function endOfTerm(before: Date | null | undefined, from: Date, days: number | null) {
  return before === null || days === null
    ? null
    : new Date(Math.max(from.getTime(), before?.getTime() ?? 0) + days * dayMs)
}

const paidAccessId = (id: string) => and(eq(learnAccess.id, id), eq(learnAccess.source, 'payment'))

export async function paymentAccess(db: DbOrTx, payment: Pick<Payment, 'moduleId' | 'accessId'>) {
  if (!payment.accessId) return undefined
  const table = payment.moduleId ? learnPaidModuleAccess : learnAccess
  const [row] = await db
    .select({ expiresAt: table.expiresAt })
    .from(table)
    .where(
      payment.moduleId
        ? eq(learnPaidModuleAccess.id, payment.accessId)
        : paidAccessId(payment.accessId),
    )
  return row
}

async function writeExpiry(
  tx: Tx,
  payment: { moduleId: string | null },
  id: string,
  expiresAt: Date | null,
) {
  if (payment.moduleId) {
    await tx
      .update(learnPaidModuleAccess)
      .set({ expiresAt })
      .where(eq(learnPaidModuleAccess.id, id))
  } else {
    await tx.update(learnAccess).set({ expiresAt }).where(paidAccessId(id))
  }
}

/** Открыт ли ещё купленный материал: курс опубликован, юнит не удалён, модуль есть в курсе. */
export async function paymentTargetOpen(
  db: DbOrTx,
  payment: Pick<Payment, 'siteId' | 'courseId' | 'moduleId' | 'unitId'>,
) {
  const { siteId, courseId, moduleId, unitId } = payment
  const [course] = await db
    .select({ module: moduleId ? moduleTitle(sql`${moduleId}`) : sql<null>`null` })
    .from(learnCourses)
    .where(
      and(
        eq(learnCourses.id, courseId),
        eq(learnCourses.siteId, siteId),
        isNotNull(learnCourses.published),
      ),
    )
  if (!course || (moduleId && course.module === null)) return false
  if (!unitId) return true
  const [unit] = await db
    .select({ id: learnUnits.id })
    .from(learnUnits)
    .where(
      and(
        eq(learnUnits.id, unitId),
        eq(learnUnits.courseId, courseId),
        isNull(learnUnits.archivedAt),
        isNotNull(learnUnits.published),
      ),
    )
  return Boolean(unit)
}

/**
 * Выдаёт доступ по оплате. `closed` — материал удалили или сняли с публикации, пока ученик
 * платил; `no_student` — ученик удалил аккаунт (база отвязала платёж). В обоих случаях доступ
 * выдать некому или не к чему, и оплату возвращает сервис продаж.
 */
export async function grantPaymentAccess(tx: Tx, payment: Payment, now: Date) {
  const { studentId, courseId, moduleId, unitId, durationDays } = payment
  if (!studentId) return 'no_student' as const
  if (!(await paymentTargetOpen(tx, payment))) return 'closed' as const
  const table = moduleId ? learnPaidModuleAccess : learnAccess
  const [previous] = await tx
    .select({ id: table.id, expiresAt: table.expiresAt })
    .from(table)
    .where(
      and(
        eq(table.studentId, studentId),
        eq(table.courseId, courseId),
        moduleId
          ? eq(learnPaidModuleAccess.moduleId, moduleId)
          : and(
              eq(learnAccess.source, 'payment'),
              isNull(learnAccess.lessonId),
              unitId ? eq(learnAccess.unitId, unitId) : isNull(learnAccess.unitId),
            ),
      ),
    )
  const expiresAt = endOfTerm(previous?.expiresAt, now, durationDays)
  if (previous) {
    await writeExpiry(tx, payment, previous.id, expiresAt)
    return { accessId: previous.id, accessExpiresBefore: previous.expiresAt, expiresAt }
  }
  const values = { studentId, courseId, grantedAt: now, expiresAt }
  const [grant] = moduleId
    ? await tx
        .insert(learnPaidModuleAccess)
        .values({ ...values, moduleId })
        .returning({ id: learnPaidModuleAccess.id })
    : await tx
        .insert(learnAccess)
        .values({ ...values, unitId, source: 'payment' })
        .returning({ id: learnAccess.id })
  if (!grant) throw new Error('Выдача доступа после оплаты не записана')
  return { accessId: grant.id, accessExpiresBefore: null, expiresAt }
}

export async function rollbackPaymentAccess(tx: Tx, payment: Payment) {
  const { accessId } = payment
  if (!accessId) return
  const retained = await tx
    .select({
      paidAt: learnPayments.paidAt,
      days: learnPayments.durationDays,
    })
    .from(learnPayments)
    .where(and(eq(learnPayments.accessId, accessId), eq(learnPayments.status, 'succeeded')))
    .orderBy(asc(learnPayments.paidAt), asc(learnPayments.createdAt), asc(learnPayments.id))
  if (!retained.length) {
    if (payment.moduleId) {
      await tx.delete(learnPaidModuleAccess).where(eq(learnPaidModuleAccess.id, accessId))
    } else {
      await tx.delete(learnAccess).where(paidAccessId(accessId))
    }
    return
  }

  // Возврат старой покупки не должен отнимать срок, который дали более поздние покупки.
  let expiresAt: Date | null | undefined
  for (const sale of retained) {
    expiresAt = endOfTerm(expiresAt, sale.paidAt ?? payment.createdAt, sale.days)
  }
  await writeExpiry(tx, payment, accessId, expiresAt ?? null)
}
