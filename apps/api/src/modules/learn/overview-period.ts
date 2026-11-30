import type { LearnOverviewPeriod } from '@averra/schema'

const dayMs = 86_400_000
const periodDays: Record<LearnOverviewPeriod, number> = {
  '7d': 7,
  '30d': 30,
  '90d': 90,
  '365d': 365,
}

export const daysFrom = (date: Date, days: number) => new Date(date.getTime() + days * dayMs)
export const isoDay = (date: Date) => date.toISOString().slice(0, 10)

export function overviewPeriod(period: LearnOverviewPeriod = '30d', now: Date) {
  const days = periodDays[period]
  const since = daysFrom(now, -days)
  return {
    now,
    since,
    previousSince: daysFrom(since, -days),
    sinceDay: isoDay(since),
    throughDay: isoDay(now),
  }
}
