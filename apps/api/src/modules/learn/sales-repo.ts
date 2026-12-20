import { type LearnSalesQuery, learnSalesPageSize } from '@averra/schema'
import { and, count, desc, eq, gte, ilike, isNotNull, isNull, lt, or, sql } from 'drizzle-orm'
import type { Db } from '../../db/client'
import { learnCourses, learnPayments, learnStudents, learnUnits, users } from '../../db/schema'
import { paymentAccess } from './payment-access'
import { moduleTitle, publishedCourseTitle, publishedUnitTitle } from './student-access'

export const paymentSummary = {
  id: learnPayments.id,
  title: learnPayments.title,
  priceKopecks: learnPayments.priceKopecks,
  status: learnPayments.status,
  test: learnPayments.test,
  createdAt: learnPayments.createdAt,
  paidAt: learnPayments.paidAt,
  refundedAt: learnPayments.refundedAt,
  receiptRegisteredAt: learnPayments.receiptRegisteredAt,
  refundStatus: learnPayments.refundStatus,
}
const withoutReceipt = and(
  eq(learnPayments.status, 'succeeded'),
  isNull(learnPayments.receiptRegisteredAt),
)
const sitePayment = (siteId: string, paymentId: string) =>
  and(eq(learnPayments.siteId, siteId), eq(learnPayments.id, paymentId))

/** Пояс отчётов о продажах: в нём работают «Мой налог» и кабинет ЮKassa */
export const salesTimeZone = 'Europe/Moscow'

/** Смещение пояса от UTC в момент `at`, мс. Через Intl, чтобы не зашивать +3 */
function zoneOffset(at: number, timeZone: string) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    })
      .formatToParts(at)
      .map(({ type, value }) => [type, Number(value)]),
  )
  const local = Date.UTC(
    parts.year ?? 0,
    (parts.month ?? 1) - 1,
    parts.day ?? 1,
    parts.hour ?? 0,
    parts.minute ?? 0,
    parts.second ?? 0,
  )
  return local - (at - (at % 1000))
}

/** Начало месяца `month` (может выходить за 0–11) года `year` в поясе продаж */
function monthStart(year: number, month: number) {
  const guess = Date.UTC(year, month, 1)
  return new Date(guess - zoneOffset(guess, salesTimeZone))
}

// Границы месяцев — по Москве, а не по UTC: иначе оплата 1-го числа ночью уходила бы в прошлый
// месяц и суммы не сходились бы с «Мой налог»
export function periodBounds(period: LearnSalesQuery['period'], now: Date) {
  const [year = 0, month = 1] = new Intl.DateTimeFormat('sv-SE', {
    timeZone: salesTimeZone,
    year: 'numeric',
    month: '2-digit',
  })
    .format(now)
    .split('-')
    .map(Number)
  const current = monthStart(year, month - 1)
  if (period === 'month') return { since: current, until: undefined }
  if (period === 'previous') return { since: monthStart(year, month - 2), until: current }
  return { since: undefined, until: undefined }
}

export function salesRepo(db: Db) {
  return {
    async list(siteId: string, query: LearnSalesQuery, now = new Date()) {
      const { since, until } = periodBounds(query.period, now)
      function during(
        column:
          | typeof learnPayments.paidAt
          | typeof learnPayments.createdAt
          | typeof learnPayments.refundedAt,
      ) {
        return and(isNotNull(column), since && gte(column, since), until && lt(column, until))
      }
      const paid = during(learnPayments.paidAt)
      const refunded = during(learnPayments.refundedAt)
      const site = eq(learnPayments.siteId, siteId)
      const real = sql`${learnPayments.test} is not true`
      const search = query.q && `%${query.q.replace(/[\\%_]/g, '\\$&')}%`
      const filter = and(
        site,
        query.showTest === 'true' ? undefined : real,
        or(during(learnPayments.createdAt), paid, refunded),
        query.status ? eq(learnPayments.status, query.status) : undefined,
        query.withoutReceipt === 'true' ? withoutReceipt : undefined,
        search
          ? or(
              ilike(learnStudents.name, search),
              ilike(learnStudents.email, search),
              ilike(learnPayments.title, search),
              ilike(learnPayments.providerPaymentId, search),
            )
          : undefined,
      )
      const [summary] = await db
        .select({
          received:
            sql`coalesce(sum(${learnPayments.priceKopecks}) filter (where ${paid}), 0)`.mapWith(
              Number,
            ),
          paid: sql`count(*) filter (where ${paid})`.mapWith(Number),
          refunds:
            sql`coalesce(sum(${learnPayments.priceKopecks}) filter (where ${refunded}), 0)`.mapWith(
              Number,
            ),
          withoutReceipt: sql`count(*) filter (where ${paid} and ${withoutReceipt})`.mapWith(
            Number,
          ),
        })
        .from(learnPayments)
        .where(and(site, real))
      const joined = db
        .select({
          ...paymentSummary,
          student: {
            id: learnStudents.id,
            name: learnStudents.name,
            email: learnStudents.email,
          },
        })
        .from(learnPayments)
        .leftJoin(learnStudents, eq(learnStudents.id, learnPayments.studentId))
      const items = await joined
        .where(filter)
        .orderBy(desc(learnPayments.createdAt), desc(learnPayments.id))
        .limit(learnSalesPageSize)
        .offset(query.offset)
      const [total] = await db
        .select({ count: count() })
        .from(learnPayments)
        .leftJoin(learnStudents, eq(learnStudents.id, learnPayments.studentId))
        .where(filter)
      return { items, total: total?.count ?? 0, summary }
    },

    async detail(siteId: string, id: string) {
      const [row] = await db
        .select({
          ...paymentSummary,
          provider: learnPayments.provider,
          providerPaymentId: learnPayments.providerPaymentId,
          providerRefundId: learnPayments.providerRefundId,
          method: learnPayments.method,
          cancellationReason: learnPayments.cancellationReason,
          durationDays: learnPayments.durationDays,
          receiptUrl: learnPayments.receiptUrl,
          receiptMarkedBy: users.name,
          moduleId: learnPayments.moduleId,
          accessId: learnPayments.accessId,
          course: publishedCourseTitle,
          module: moduleTitle(learnPayments.moduleId),
          unit: publishedUnitTitle,
          student: { id: learnStudents.id, name: learnStudents.name, email: learnStudents.email },
        })
        .from(learnPayments)
        .leftJoin(learnStudents, eq(learnStudents.id, learnPayments.studentId))
        .leftJoin(learnCourses, eq(learnCourses.id, learnPayments.courseId))
        .leftJoin(learnUnits, eq(learnUnits.id, learnPayments.unitId))
        .leftJoin(users, eq(users.id, learnPayments.receiptMarkedBy))
        .where(sitePayment(siteId, id))
      if (!row) return undefined
      const { accessId, moduleId, ...payment } = row
      const access =
        row.status === 'succeeded' ? await paymentAccess(db, { accessId, moduleId }) : undefined
      return { ...payment, access: access ? { ...access, source: 'payment' as const } : null }
    },

    async markReceipt(
      siteId: string,
      id: string,
      userId: string,
      url: string | null,
      now = new Date(),
    ) {
      const [row] = await db
        .update(learnPayments)
        .set({
          receiptUrl: url,
          receiptMarkedBy: userId,
          receiptRegisteredAt: sql`coalesce(${learnPayments.receiptRegisteredAt}, ${now.toISOString()}::timestamptz)`,
        })
        .where(and(sitePayment(siteId, id), eq(learnPayments.status, 'succeeded')))
        .returning({ id: learnPayments.id })
      return row
    },
  }
}
