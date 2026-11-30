import { z } from 'zod'
import { LearnKey } from './common'

export const LearnOverviewPeriod = z.enum(['7d', '30d', '90d', '365d'])
export type LearnOverviewPeriod = z.infer<typeof LearnOverviewPeriod>

export const LearnOverviewQuery = z.object({
  period: LearnOverviewPeriod.default('30d'),
  course: LearnKey.optional(),
})
export type LearnOverviewQuery = z.infer<typeof LearnOverviewQuery>

export const LearnOverviewContactFilter = z.enum(['expiring', 'inactive', 'unpaid', 'completed'])
export type LearnOverviewContactFilter = z.infer<typeof LearnOverviewContactFilter>
export const learnOverviewContactLabels: Record<LearnOverviewContactFilter, string> = {
  expiring: 'Доступ кончается за 7 дней',
  inactive: 'Оплатили и не заходят 14 дней',
  unpaid: 'Начали оплату и не оплатили',
  completed: 'Закончили уровень или курс',
}
export const learnOverviewMinFirstAttempts = 10

const Count = z.int().nonnegative()
const Share = z.number().min(0).max(1)
export const LearnOverview = z.object({
  courses: z.array(z.object({ slug: LearnKey, title: z.string() })),
  activeWeek: Count,
  funnel: z.object({
    registered: Count,
    finishedTrial: Count,
    startedCheckout: Count.nullable(),
    paid: Count.nullable(),
  }),
  sales: z
    .object({
      netKopecks: z.int(),
      previousNetKopecks: z.int(),
      paying: Count,
      active: Count,
      trialBuyers: Count,
      trialCompleted: Count,
      trialConversion: Share.nullable(),
      revenue: z.array(
        z.object({ date: z.iso.date(), netKopecks: z.int(), paid: Count, refunds: Count }),
      ),
    })
    .nullable(),
  dropOff: z
    .object({
      students: Count,
      units: z.array(
        z.object({
          id: LearnKey,
          title: z.string(),
          reached: Count,
          share: Share,
          boundary: z.enum(['paid', 'locked']).nullable(),
        }),
      ),
    })
    .nullable(),
  exercises: z.array(
    z.object({
      course: LearnKey,
      lesson: LearnKey,
      lessonTitle: z.string(),
      exercise: LearnKey,
      position: Count,
      attempts: Count,
      correct: Count,
      firstTryRate: Share,
    }),
  ),
  contacts: z.object({
    expiring: Count,
    inactive: Count.nullable(),
    unpaid: Count.nullable(),
    completed: Count,
  }),
})
export type LearnOverview = z.infer<typeof LearnOverview>
