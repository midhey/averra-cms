import {
  type LearnOverviewContactFilter,
  type LearnOverviewPeriod,
  learnCurrency,
  learnPassScore,
} from '@averra/schema'
import { and, eq, exists, gt, gte, inArray, isNotNull, lt, lte, notExists, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import {
  learnCourses,
  learnLessons,
  learnPayments,
  learnProgress,
  learnSessions,
  learnStudents,
  learnUnits,
} from '../../db/schema'
import type { DbOrTx } from '../../mail/outbox'
import { daysFrom, overviewPeriod } from './overview-period'
import { courseIs } from './repo'
import { publishedUnitModule } from './student-access'
import { allGrants } from './student-grants'

type ContactScope = {
  siteId: string
  course?: string
  period?: LearnOverviewPeriod
  now: Date
  salesEnabled: boolean
}

export const lastVisit = sql`coalesce(${learnStudents.lastSeenAt}, (
  select max(${learnSessions.createdAt}) from ${learnSessions}
  where ${learnSessions.userId} = ${learnStudents.id}
), ${learnStudents.createdAt})`.mapWith((value: string | Date): Date | null =>
  value instanceof Date ? value : new Date(value),
)

export function reportPaymentScope(db: DbOrTx, siteId: string, course?: string) {
  return and(
    eq(learnPayments.siteId, siteId),
    eq(learnPayments.currency, learnCurrency),
    sql`${learnPayments.test} is not true`,
    course
      ? inArray(
          learnPayments.courseId,
          db.select({ id: learnCourses.id }).from(learnCourses).where(courseIs(siteId, course)),
        )
      : undefined,
  )
}

function finishedDuring(db: DbOrTx, { siteId, course, period, now }: ContactScope) {
  const { sinceDay, throughDay } = overviewPeriod(period, now)
  const lessons = db
    .select({
      lesson_id: sql`${learnLessons.id}`.as('lesson_id'),
      course_id: sql`${learnLessons.courseId}`.as('course_id'),
      module_id: publishedUnitModule.as('module_id'),
    })
    .from(learnLessons)
    .innerJoin(learnUnits, eq(learnUnits.id, learnLessons.unitId))
    .innerJoin(learnCourses, eq(learnCourses.id, learnLessons.courseId))
    .where(
      and(
        course ? courseIs(siteId, course) : eq(learnCourses.siteId, siteId),
        isNotNull(learnCourses.published),
        isNotNull(learnUnits.published),
        isNotNull(learnLessons.published),
      ),
    )
  // Один результат на урок позволяет сравнить число зачётов с программой после группировки.
  // GROUPING отличает весь курс от группы уроков без уровня.
  return inArray(
    learnStudents.id,
    sql`(
      with lessons as (${lessons}),
      totals as (
        select course_id, module_id, grouping(module_id) as whole_course, count(*) as total
        from lessons
        group by grouping sets ((course_id), (course_id, module_id))
      ),
      passed as (
        select p.student_id, l.course_id, l.module_id, grouping(l.module_id) as whole_course,
               count(*) as passed, max(p.completed_at) as finished
        from ${learnProgress} as p
        join lessons as l on l.lesson_id = p.lesson_id
        where p.score >= ${learnPassScore} and p.completed_at <= ${throughDay}
        group by grouping sets ((p.student_id, l.course_id), (p.student_id, l.course_id, l.module_id))
        having max(p.completed_at) >= ${sinceDay}
      )
      select p.student_id
      from passed as p
      join totals as t on t.course_id = p.course_id and t.whole_course = p.whole_course
                      and t.module_id is not distinct from p.module_id
      where p.passed = t.total and (p.whole_course = 1 or p.module_id is not null)
    )`,
  )
}

export function contactPredicate(
  db: DbOrTx,
  filter: LearnOverviewContactFilter,
  scope: ContactScope,
) {
  const { siteId, course, now, salesEnabled } = scope
  if (filter === 'expiring') {
    const grants = allGrants(db, siteId, course)
    return exists(
      db
        .select({ id: grants.id })
        .from(grants)
        .where(
          and(
            eq(grants.studentId, learnStudents.id),
            grants.available,
            gt(grants.expiresAt, now),
            lte(grants.expiresAt, daysFrom(now, 7)),
          ),
        ),
    )
  }
  if (filter === 'completed') return finishedDuring(db, scope)
  if (!salesEnabled) return sql`false`

  const payments = and(
    reportPaymentScope(db, siteId, course),
    eq(learnPayments.studentId, learnStudents.id),
  )
  if (filter === 'inactive') {
    const cutoff = daysFrom(now, -14)
    return and(
      lte(lastVisit, cutoff.toISOString()),
      exists(
        db
          .select({ student: learnPayments.studentId })
          .from(learnPayments)
          .where(
            and(payments, eq(learnPayments.status, 'succeeded'), lt(learnPayments.paidAt, now)),
          )
          .groupBy(learnPayments.studentId)
          .having(lte(sql`max(${learnPayments.paidAt})`, cutoff.toISOString())),
      ),
    )
  }

  const { since } = overviewPeriod(scope.period, now)
  const confirmed = alias(learnPayments, 'confirmed')
  // Повторные и отменённые попытки оплаты не повод писать тому, кто уже купил этот товар.
  return exists(
    db
      .select({ id: learnPayments.id })
      .from(learnPayments)
      .where(
        and(
          payments,
          inArray(learnPayments.status, ['pending', 'canceled']),
          gte(learnPayments.createdAt, since),
          lt(learnPayments.createdAt, now),
          notExists(
            db
              .select({ id: confirmed.id })
              .from(confirmed)
              .where(
                and(
                  eq(confirmed.siteId, learnPayments.siteId),
                  eq(confirmed.studentId, learnPayments.studentId),
                  eq(confirmed.productId, learnPayments.productId),
                  sql`${confirmed.test} is not true`,
                  lt(confirmed.paidAt, now),
                ),
              ),
          ),
        ),
      ),
  )
}

export async function contactCounts(db: DbOrTx, scope: ContactScope) {
  const countMatches = (filter: LearnOverviewContactFilter) =>
    sql`count(*) filter (where ${contactPredicate(db, filter, scope)})`.mapWith(Number)
  const [counts] = await db
    .select({
      expiring: countMatches('expiring'),
      completed: countMatches('completed'),
      inactive: scope.salesEnabled ? countMatches('inactive') : sql<null>`null`,
      unpaid: scope.salesEnabled ? countMatches('unpaid') : sql<null>`null`,
    })
    .from(learnStudents)
    .where(eq(learnStudents.siteId, scope.siteId))
  return (
    counts ?? {
      expiring: 0,
      completed: 0,
      inactive: scope.salesEnabled ? 0 : null,
      unpaid: scope.salesEnabled ? 0 : null,
    }
  )
}
