import type { LearnOverview, LearnOverviewQuery } from '@averra/schema'
import { and, eq, gte, lt, or, sql } from 'drizzle-orm'
import { learnPaymentRefunds, learnPayments } from '../../db/schema'
import type { DbOrTx } from '../../mail/outbox'
import { daysFrom, isoDay, type overviewPeriod } from './overview-period'
import { legacyRefund } from './sales-repo'
import { reportPaymentScope } from './student-contacts'

type RevenuePoint = NonNullable<LearnOverview['sales']>['revenue'][number]

export async function overviewRevenue(
  db: DbOrTx,
  siteId: string,
  { period, course }: LearnOverviewQuery,
  { since, previousSince, now }: ReturnType<typeof overviewPeriod>,
) {
  const byDay = period === '7d'
  const { paidAt, refundedAt, priceKopecks } = learnPayments
  // Возврат до таблицы возвратов — всегда целиком, по дате возврата платежа. Остальные возвраты,
  // в том числе частичные, — суммами из learn_payment_refunds по дате подтверждения
  const entries = db
    .select({
      paid_at: paidAt,
      refunded_at: sql`case when ${legacyRefund} then ${refundedAt} end`.as('refunded_at'),
      kopecks: sql`${priceKopecks}`.as('kopecks'),
    })
    .from(learnPayments)
    .where(
      and(
        reportPaymentScope(db, siteId, course),
        or(
          and(gte(paidAt, previousSince), lt(paidAt, now)),
          and(gte(refundedAt, previousSince), lt(refundedAt, now)),
        ),
      ),
    )
  const { succeededAt, amountKopecks } = learnPaymentRefunds
  const parts = db
    .select({
      happened: sql`${succeededAt}`.as('happened'),
      kopecks: sql`${amountKopecks}`.as('kopecks'),
    })
    .from(learnPaymentRefunds)
    .innerJoin(learnPayments, eq(learnPayments.id, learnPaymentRefunds.paymentId))
    .where(
      and(
        reportPaymentScope(db, siteId, course),
        gte(succeededAt, previousSince),
        lt(succeededAt, now),
      ),
    )
  // Возврат относится к дате списания. Тот же платёж может попасть в два разных периода.
  const { rows } = await db.execute<Omit<RevenuePoint, 'date'> & { date: string | null }>(sql`
    with payments as (${entries}),
    parts as (${parts}),
    events as (
      select paid_at as happened, kopecks, true as paid from payments
      union all
      select refunded_at, -kopecks, false from payments
      union all
      select happened, -kopecks, false from parts
    )
    select
      case when happened >= ${since.toISOString()}::timestamptz
           then date_trunc(${byDay ? 'day' : 'week'}, happened at time zone 'UTC')::date::text
      end as date,
      sum(kopecks)::float8 as "netKopecks",
      count(*) filter (where paid)::int as paid,
      count(*) filter (where not paid)::int as refunds
    from events
    where happened >= ${previousSince.toISOString()}::timestamptz
      and happened < ${now.toISOString()}::timestamptz
    group by 1
  `)

  const byDate = new Map(rows.map(({ date, ...totals }) => [date, totals]))
  const firstDay = new Date(isoDay(since))
  // date_trunc('week') начинает неделю в понедельник. Пустые недели остаются на оси.
  const first = byDay ? firstDay : daysFrom(firstDay, -((firstDay.getUTCDay() + 6) % 7))
  const revenue: RevenuePoint[] = []
  for (let day = first; day < now; day = daysFrom(day, byDay ? 1 : 7)) {
    const date = isoDay(day)
    revenue.push({ date, ...(byDate.get(date) ?? { netKopecks: 0, paid: 0, refunds: 0 }) })
  }
  return {
    netKopecks: revenue.reduce((total, point) => total + point.netKopecks, 0),
    previousNetKopecks: byDate.get(null)?.netKopecks ?? 0,
    revenue,
  }
}
