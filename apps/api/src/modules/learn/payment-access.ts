import { and, asc, eq, isNotNull, isNull, or, sql } from 'drizzle-orm'
import {
  learnAccess,
  learnCourses,
  learnPaidModuleAccess,
  learnPayments,
  learnUnits,
  sites,
} from '../../db/schema'
import type { DbOrTx, Tx } from '../../mail/outbox'
import { productOpensUnit } from './products-repo'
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

/**
 * Держит опубликованное состояние курса до конца транзакции. Публикация, перенос и удаление юнита
 * берут строку курса FOR UPDATE (authoring-repo, import): подтверждение оплаты либо дождётся их и
 * увидит новое состояние, либо закончится раньше, и удаление посчитает уже выданный доступ. Читать
 * цель товара — только следующим запросом: свой снимок этот сделал до ожидания.
 *
 * Порядок замков продаж: ученик → платёж → сайт → курс. Сайт — явно и до курса: его строку всё равно
 * возьмёт внешний ключ письма в очереди, а правка курса с картинкой и импорт держат сайт, когда ждут
 * курс. Возьми мы сайт после курса — вышла бы взаимная блокировка. Учеников и платежи под замком
 * сайта или курса никто не берёт
 */
async function holdPublishedCourse(
  tx: Tx,
  { siteId, courseId }: Pick<Payment, 'siteId' | 'courseId'>,
) {
  await tx.select({ id: sites.id }).from(sites).where(eq(sites.id, siteId)).for('key share')
  await tx
    .select({ id: learnCourses.id })
    .from(learnCourses)
    .where(eq(learnCourses.id, courseId))
    .for('share')
}

/** Открыт ли ещё купленный материал: курс опубликован, юнит не удалён, модуль есть в курсе. */
export async function paymentTargetOpen(db: DbOrTx, payment: Payment) {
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
  if (payment.checkoutUnit)
    return productOpensUnit(db, payment, payment.checkoutUnit, payment.checkoutLesson)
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
 * Есть ли у ученика купленный бессрочный доступ к цели товара или шире: весь курс, тот же модуль,
 * тот же юнит. Бессрочное поверх бессрочного ничего не даёт, а деньги спишутся
 */
export async function lifetimePaidAccess(
  db: DbOrTx,
  studentId: string,
  target: Pick<Payment, 'courseId' | 'moduleId' | 'unitId'>,
) {
  const { courseId, moduleId, unitId } = target
  const [paid] = await db
    .select({ id: learnAccess.id })
    .from(learnAccess)
    .where(
      and(
        eq(learnAccess.studentId, studentId),
        eq(learnAccess.courseId, courseId),
        eq(learnAccess.source, 'payment'),
        isNull(learnAccess.lessonId),
        isNull(learnAccess.expiresAt),
        unitId
          ? or(isNull(learnAccess.unitId), eq(learnAccess.unitId, unitId))
          : isNull(learnAccess.unitId),
      ),
    )
    .limit(1)
  if (paid || !moduleId) return Boolean(paid)
  const [module] = await db
    .select({ id: learnPaidModuleAccess.id })
    .from(learnPaidModuleAccess)
    .where(
      and(
        eq(learnPaidModuleAccess.studentId, studentId),
        eq(learnPaidModuleAccess.courseId, courseId),
        eq(learnPaidModuleAccess.moduleId, moduleId),
        isNull(learnPaidModuleAccess.expiresAt),
      ),
    )
    .limit(1)
  return Boolean(module)
}

/**
 * Выдаёт доступ по оплате. `closed` — материал удалили или сняли с публикации, пока ученик
 * платил; `no_student` — ученик удалил аккаунт (база отвязала платёж); `duplicate` — бессрочный
 * доступ уже куплен: страниц оплаты было открыто две, и до первой оплаты обе были законны. Во всех
 * случаях покупка ничего не даёт, и оплату возвращает сервис продаж. Вызывать под замком ученика
 * (lockPayment): иначе две оплаты не увидят выдачу друг друга.
 */
export async function grantPaymentAccess(tx: Tx, payment: Payment, now: Date) {
  const { studentId, courseId, moduleId, unitId, durationDays } = payment
  if (!studentId) return 'no_student' as const
  await holdPublishedCourse(tx, payment)
  if (!(await paymentTargetOpen(tx, payment))) return 'closed' as const
  if (durationDays === null && (await lifetimePaidAccess(tx, studentId, payment)))
    return 'duplicate' as const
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
