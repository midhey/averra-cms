import { type LearnSalesQuery, learnSalesPageSize } from '@averra/schema'
import { and, asc, count, desc, eq, gte, ilike, isNotNull, isNull, lt, or, sql } from 'drizzle-orm'
import type { Db } from '../../db/client'
import {
  learnCourses,
  learnPaymentRefunds,
  learnPayments,
  learnStudents,
  learnUnits,
  siteUsers,
  users,
} from '../../db/schema'
import { paymentAccess } from './payment-access'
import { moduleTitle, publishedCourseTitle, publishedUnitTitle } from './student-access'

function refundedSum(paymentId: typeof learnPayments.id) {
  return sql<number>`(select coalesce(sum(${learnPaymentRefunds.amountKopecks}), 0) from ${learnPaymentRefunds} where ${learnPaymentRefunds.paymentId} = ${paymentId})`.mapWith(
    Number,
  )
}
/** Возврат до таблицы learn_payment_refunds: тогда возвращали только целиком */
export const legacyRefund = sql`not exists (select 1 from ${learnPaymentRefunds} where ${learnPaymentRefunds.paymentId} = ${learnPayments.id})`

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
  // Сумма подтверждённых возвратов: меньше цены у «Оплачен» — частичный возврат
  refundedKopecks: refundedSum(learnPayments.id),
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
  // Ученик с почтой и именем из аккаунта сайта. Подзапросом: у платежа удалённого ученика вся
  // группа student — null, а при двух соединениях Drizzle отдал бы объект из пустых полей
  const learner = db
    .select({ id: learnStudents.id, name: siteUsers.name, email: siteUsers.email })
    .from(learnStudents)
    .innerJoin(siteUsers, eq(siteUsers.id, learnStudents.userId))
    .as('learner')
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
      const { succeededAt } = learnPaymentRefunds
      const refundedPart = and(since && gte(succeededAt, since), until && lt(succeededAt, until))
      const partDuring = sql`exists (select 1 from ${learnPaymentRefunds} where ${learnPaymentRefunds.paymentId} = ${learnPayments.id} and ${refundedPart ?? sql`true`})`
      const site = eq(learnPayments.siteId, siteId)
      const real = sql`${learnPayments.test} is not true`
      const search = query.q && `%${query.q.replace(/[\\%_]/g, '\\$&')}%`
      const filter = and(
        site,
        query.showTest === 'true' ? undefined : real,
        or(during(learnPayments.createdAt), paid, refunded, partDuring),
        query.status ? eq(learnPayments.status, query.status) : undefined,
        query.withoutReceipt === 'true' ? withoutReceipt : undefined,
        search
          ? or(
              ilike(learner.name, search),
              ilike(learner.email, search),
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
          // Возвраты до таблицы возвратов — целиком по дате возврата, остальные — суммами ниже
          refunds:
            sql`coalesce(sum(${learnPayments.priceKopecks}) filter (where ${refunded} and ${legacyRefund}), 0)`.mapWith(
              Number,
            ),
          withoutReceipt: sql`count(*) filter (where ${paid} and ${withoutReceipt})`.mapWith(
            Number,
          ),
        })
        .from(learnPayments)
        .where(and(site, real))
      // Каждый подтверждённый возврат, в том числе частичный, — по дате подтверждения
      const [parts] = await db
        .select({
          kopecks: sql`coalesce(sum(${learnPaymentRefunds.amountKopecks}), 0)`.mapWith(Number),
        })
        .from(learnPaymentRefunds)
        .innerJoin(learnPayments, eq(learnPayments.id, learnPaymentRefunds.paymentId))
        .where(and(site, real, refundedPart))
      const joined = db
        .select({
          ...paymentSummary,
          student: {
            id: learner.id,
            name: learner.name,
            email: learner.email,
          },
        })
        .from(learnPayments)
        .leftJoin(learner, eq(learner.id, learnPayments.studentId))
      const items = await joined
        .where(filter)
        .orderBy(desc(learnPayments.createdAt), desc(learnPayments.id))
        .limit(learnSalesPageSize)
        .offset(query.offset)
      const [total] = await db
        .select({ count: count() })
        .from(learnPayments)
        .leftJoin(learner, eq(learner.id, learnPayments.studentId))
        .where(filter)
      return {
        items,
        total: total?.count ?? 0,
        summary: summary && { ...summary, refunds: summary.refunds + (parts?.kopecks ?? 0) },
      }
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
          student: { id: learner.id, name: learner.name, email: learner.email },
        })
        .from(learnPayments)
        .leftJoin(learner, eq(learner.id, learnPayments.studentId))
        .leftJoin(learnCourses, eq(learnCourses.id, learnPayments.courseId))
        .leftJoin(learnUnits, eq(learnUnits.id, learnPayments.unitId))
        .leftJoin(users, eq(users.id, learnPayments.receiptMarkedBy))
        .where(sitePayment(siteId, id))
      if (!row) return undefined
      const refunds = await db
        .select({
          amountKopecks: learnPaymentRefunds.amountKopecks,
          succeededAt: learnPaymentRefunds.succeededAt,
        })
        .from(learnPaymentRefunds)
        .where(eq(learnPaymentRefunds.paymentId, id))
        .orderBy(asc(learnPaymentRefunds.succeededAt), asc(learnPaymentRefunds.id))
      const { accessId, moduleId, ...payment } = row
      const access =
        row.status === 'succeeded' ? await paymentAccess(db, { accessId, moduleId }) : undefined
      return {
        ...payment,
        refunds,
        access: access ? { ...access, source: 'payment' as const } : null,
      }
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
        .where(
          and(
            sitePayment(siteId, id),
            eq(learnPayments.status, 'succeeded'),
            url === null ? undefined : isNotNull(learnPayments.studentId),
          ),
        )
        .returning({ id: learnPayments.id })
      return row
    },
  }
}
