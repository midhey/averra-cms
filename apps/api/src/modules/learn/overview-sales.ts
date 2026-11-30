import type { LearnOverview, LearnOverviewQuery } from '@averra/schema'
import { and, gte, lt, or, sql } from 'drizzle-orm'
import { learnPayments } from '../../db/schema'
import type { DbOrTx } from '../../mail/outbox'
import { daysFrom, isoDay, type overviewPeriod } from './overview-period'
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
  const entries = db
    .select({
      paid_at: paidAt,
      refunded_at: refundedAt,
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
  // Возврат относится к дате списания. Тот же платёж может попасть в два разных периода.
  const { rows } = await db.execute<Omit<RevenuePoint, 'date'> & { date: string | null }>(sql`
    with payments as (${entries}),
    events as (
      select paid_at as happened, kopecks, true as paid from payments
      union all
      select refunded_at, -kopecks, false from payments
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
