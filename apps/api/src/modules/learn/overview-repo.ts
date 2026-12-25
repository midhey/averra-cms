import {
  type LearnOverview,
  type LearnOverviewQuery,
  learnOverviewMinFirstAttempts,
  learnPassScore,
} from '@averra/schema'
import {
  and,
  asc,
  eq,
  exists,
  gt,
  gte,
  isNotNull,
  lt,
  lte,
  notExists,
  type SQL,
  sql,
} from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import type { Db } from '../../db/client'
import {
  learnAttempts,
  learnCourses,
  learnLessons,
  learnPayments,
  learnProducts,
  learnProgress,
  learnStudents,
  learnUnits,
} from '../../db/schema'
import type { DbOrTx, Tx } from '../../mail/outbox'
import { daysFrom, overviewPeriod } from './overview-period'
import { overviewRevenue } from './overview-sales'
import { productCoversUnit, productOnSale } from './products-repo'
import { courseIs, effectiveLessonAccess } from './repo'
import { publishedCourseTitle, publishedUnitModule, publishedUnitTitle } from './student-access'
import { contactCounts, reportPaymentScope } from './student-contacts'

type Window = ReturnType<typeof overviewPeriod>
type Scope = { siteId: string; course?: string; salesEnabled: boolean; window: Window }

const courseScope = ({ siteId, course }: Scope) =>
  course ? courseIs(siteId, course) : eq(learnCourses.siteId, siteId)
const published = and(
  isNotNull(learnCourses.published),
  isNotNull(learnUnits.published),
  isNotNull(learnLessons.published),
)
const countWhere = (condition: SQL | undefined) =>
  sql`count(*) filter (where ${condition})`.mapWith(Number)

async function activity(db: Tx, scope: Scope) {
  const { since, now } = scope.window
  const week = daysFrom(now, -7)
  const active = db
    .select({
      studentId: learnAttempts.studentId,
      lastAttempt: sql`max(${learnAttempts.answeredAt})`.as('last_attempt'),
    })
    .from(learnAttempts)
    .innerJoin(learnStudents, eq(learnStudents.id, learnAttempts.studentId))
    .innerJoin(learnLessons, eq(learnLessons.id, learnAttempts.lessonId))
    .innerJoin(learnCourses, eq(learnCourses.id, learnLessons.courseId))
    .where(
      and(
        courseScope(scope),
        eq(learnStudents.siteId, scope.siteId),
        gte(learnAttempts.answeredAt, since),
        lt(learnAttempts.answeredAt, now),
      ),
    )
    .groupBy(learnAttempts.studentId)
    .as('active')
  const pays = exists(
    db
      .select({ id: learnPayments.id })
      .from(learnPayments)
      .where(
        and(
          reportPaymentScope(db, scope.siteId, scope.course),
          eq(learnPayments.studentId, active.studentId),
          eq(learnPayments.status, 'succeeded'),
          lt(learnPayments.paidAt, now),
        ),
      ),
  )
  const [counts] = await db
    .select({
      activeWeek: countWhere(gte(active.lastAttempt, week.toISOString())),
      active: sql`count(*)`.mapWith(Number),
      paying: scope.salesEnabled ? countWhere(pays) : sql<number>`0`,
    })
    .from(active)
  return counts ?? { activeWeek: 0, active: 0, paying: 0 }
}

async function funnel(db: Tx, scope: Scope) {
  const { since, now, sinceDay, throughDay } = scope.window
  const trial = db
    .select({
      studentId: learnProgress.studentId,
      finished: sql`min(${learnProgress.completedAt})`.as('finished'),
    })
    .from(learnProgress)
    .innerJoin(learnLessons, eq(learnLessons.id, learnProgress.lessonId))
    .innerJoin(learnUnits, eq(learnUnits.id, learnLessons.unitId))
    .innerJoin(learnCourses, eq(learnCourses.id, learnLessons.courseId))
    .where(
      and(
        courseScope(scope),
        published,
        eq(effectiveLessonAccess, 'free'),
        gte(learnProgress.score, learnPassScore),
        gte(learnProgress.completedAt, sinceDay),
        lte(learnProgress.completedAt, throughDay),
      ),
    )
    .groupBy(learnProgress.studentId)
    .as('trial')
  const registered = and(gte(learnStudents.createdAt, since), lt(learnStudents.createdAt, now))
  const finished = isNotNull(trial.studentId)
  const payment = and(
    reportPaymentScope(db, scope.siteId, scope.course),
    eq(learnPayments.studentId, learnStudents.id),
  )
  const started = exists(
    db
      .select({ id: learnPayments.id })
      .from(learnPayments)
      .where(and(payment, gte(learnPayments.createdAt, since), lt(learnPayments.createdAt, now))),
  )
  // У результата офлайн-урока есть только календарная дата. Покупку в тот же день засчитываем.
  const bought = exists(
    db
      .select({ id: learnPayments.id })
      .from(learnPayments)
      .where(
        and(
          payment,
          gte(learnPayments.paidAt, since),
          lt(learnPayments.paidAt, now),
          sql`(${learnPayments.paidAt} at time zone 'UTC')::date >= ${trial.finished}::date`,
        ),
      ),
  )
  const totals = db
    .select({
      registered: countWhere(registered).as('registered'),
      finishedTrial: countWhere(and(registered, finished)).as('finished_trial'),
      startedCheckout: (scope.salesEnabled
        ? countWhere(and(registered, finished, started))
        : sql<null>`null`
      ).as('started_checkout'),
      paid: (scope.salesEnabled
        ? countWhere(and(registered, finished, started, bought))
        : sql<null>`null`
      ).as('paid'),
      trialCompleted: countWhere(finished).as('trial_completed'),
      trialBuyers: (scope.salesEnabled ? countWhere(and(finished, bought)) : sql<number>`0`).as(
        'trial_buyers',
      ),
    })
    .from(learnStudents)
    .leftJoin(trial, eq(trial.studentId, learnStudents.id))
    .where(eq(learnStudents.siteId, scope.siteId))
    .as('totals')
  const [counts] = await db
    .select({
      registered: totals.registered,
      finishedTrial: totals.finishedTrial,
      startedCheckout: totals.startedCheckout,
      paid: totals.paid,
      trialCompleted: totals.trialCompleted,
      trialBuyers: totals.trialBuyers,
      trialConversion: scope.salesEnabled
        ? sql<number | null>`${totals.trialBuyers}::float8 / nullif(${totals.trialCompleted}, 0)`
        : sql<null>`null`,
    })
    .from(totals)
  return (
    counts ?? {
      registered: 0,
      finishedTrial: 0,
      startedCheckout: scope.salesEnabled ? 0 : null,
      paid: scope.salesEnabled ? 0 : null,
      trialCompleted: 0,
      trialBuyers: 0,
      trialConversion: null,
    }
  )
}

async function dropOff(db: Tx, courseId: string, scope: Scope) {
  const { sinceDay, throughDay } = scope.window
  const reached = db
    .selectDistinct({ unit_id: learnLessons.unitId, student_id: learnProgress.studentId })
    .from(learnProgress)
    .innerJoin(learnStudents, eq(learnStudents.id, learnProgress.studentId))
    .innerJoin(learnLessons, eq(learnLessons.id, learnProgress.lessonId))
    .innerJoin(learnUnits, eq(learnUnits.id, learnLessons.unitId))
    .where(
      and(
        eq(learnLessons.courseId, courseId),
        eq(learnStudents.siteId, scope.siteId),
        isNotNull(learnUnits.published),
        isNotNull(learnLessons.published),
        gte(learnProgress.completedAt, sinceDay),
        lte(learnProgress.completedAt, throughDay),
      ),
    )
  const locked = exists(
    db
      .select({ id: learnLessons.id })
      .from(learnLessons)
      .where(
        and(
          eq(learnLessons.unitId, learnUnits.id),
          isNotNull(learnLessons.published),
          eq(effectiveLessonAccess, 'locked'),
        ),
      ),
  )
  const sellable = scope.salesEnabled
    ? exists(
        db
          .select({ id: learnProducts.id })
          .from(learnProducts)
          .innerJoin(learnCourses, eq(learnCourses.id, learnProducts.courseId))
          .where(
            and(
              eq(learnProducts.siteId, scope.siteId),
              eq(learnProducts.courseId, learnUnits.courseId),
              productOnSale,
              productCoversUnit(learnUnits.id, publishedUnitModule),
            ),
          ),
      )
    : sql`false`
  const { rows } = await db.execute<{
    id: string
    title: string
    reached: number
    share: number
    students: number
    locked: boolean
    sellable: boolean
  }>(sql`
    with reached as (${reached}),
    counts as (select unit_id, count(*)::int as reached from reached group by unit_id),
    totals as (select count(distinct student_id)::int as students from reached)
    select ${learnUnits.key} as id, ${publishedUnitTitle} as title, coalesce(counts.reached, 0) as reached,
      coalesce(counts.reached::float8 / nullif(totals.students, 0), 0) as share,
      totals.students, (${learnUnits.access} = 'locked' and ${locked}) as locked,
      ${sellable} as sellable
    from ${learnUnits}
    cross join totals
    left join counts on counts.unit_id = ${learnUnits.id}
    where ${learnUnits.courseId} = ${courseId} and ${isNotNull(learnUnits.published)}
    order by ${learnUnits.position}, ${learnUnits.key}
  `)
  const firstPaid = rows.find((row) => row.locked && row.sellable)?.id
  const firstLocked = firstPaid ? undefined : rows.find((row) => row.locked)?.id
  return {
    students: rows[0]?.students ?? 0,
    units: rows.map(({ id, title, reached, share }) => ({
      id,
      title,
      reached,
      share,
      boundary: id === firstPaid ? 'paid' : id === firstLocked ? 'locked' : null,
    })),
  } satisfies LearnOverview['dropOff']
}

/**
 * Первые ответы учеников на упражнения, данные в выбранном периоде. Первый — среди всего срока
 * хранения: повтор к упражнению, начатому раньше периода, сюда не попадает. Более ранний ответ
 * ищем по индексу для каждого ответа периода, а не сортируем весь журнал
 */
export function firstAttempts(db: DbOrTx, scope: Scope, retentionDays: number) {
  const { now, since } = scope.window
  const kept = daysFrom(now, -retentionDays)
  const keys = [learnAttempts.studentId, learnAttempts.lessonId, learnAttempts.exercise]
  const earlier = alias(learnAttempts, 'earlier')
  return db
    .selectDistinctOn(keys, {
      lesson_id: learnAttempts.lessonId,
      exercise: learnAttempts.exercise,
      correct: learnAttempts.correct,
    })
    .from(learnAttempts)
    .innerJoin(learnStudents, eq(learnStudents.id, learnAttempts.studentId))
    .innerJoin(learnLessons, eq(learnLessons.id, learnAttempts.lessonId))
    .innerJoin(learnUnits, eq(learnUnits.id, learnLessons.unitId))
    .innerJoin(learnCourses, eq(learnCourses.id, learnLessons.courseId))
    .where(
      and(
        eq(learnStudents.siteId, scope.siteId),
        courseScope(scope),
        published,
        gt(learnAttempts.answeredAt, kept),
        gte(learnAttempts.answeredAt, since),
        lt(learnAttempts.answeredAt, now),
        notExists(
          db
            .select({ id: earlier.id })
            .from(earlier)
            .where(
              and(
                eq(earlier.studentId, learnAttempts.studentId),
                eq(earlier.lessonId, learnAttempts.lessonId),
                eq(earlier.exercise, learnAttempts.exercise),
                gt(earlier.answeredAt, kept),
                lt(earlier.answeredAt, since),
              ),
            ),
        ),
      ),
    )
    .orderBy(...keys, learnAttempts.answeredAt, learnAttempts.id)
}

async function difficultExercises(db: Tx, scope: Scope, retentionDays: number) {
  const first = firstAttempts(db, scope, retentionDays)
  const { rows } = await db.execute<LearnOverview['exercises'][number]>(sql`
    with first_attempts as (${first}),
    scores as (
      select lesson_id, exercise, count(*)::int as attempts,
             count(*) filter (where correct)::int as correct
      from first_attempts
      group by lesson_id, exercise
      having count(*) >= ${learnOverviewMinFirstAttempts}
    )
    select course.slug as course, lesson.key as lesson, lesson.published->>'title' as "lessonTitle",
           scores.exercise, exercise.position::int as position, scores.attempts, scores.correct,
           scores.correct::float8 / scores.attempts as "firstTryRate"
    from scores
    join ${learnLessons} as lesson on lesson.id = scores.lesson_id
    join ${learnCourses} as course on course.id = lesson.course_id
    join lateral (
      select block->'props'->>'id' as id, row_number() over (order by ordinality) as position
      from jsonb_array_elements(lesson.published->'blocks') with ordinality as elements(block, ordinality)
      where block->>'type' = 'exercise'
    ) as exercise on exercise.id = scores.exercise
    order by "firstTryRate", scores.attempts desc, course.slug, lesson.key, exercise.position
    limit 5
  `)
  return rows
}

export function learnOverview(
  db: Db,
  siteId: string,
  query: LearnOverviewQuery,
  salesEnabled: boolean,
  retentionDays: number,
  now = new Date(),
): Promise<LearnOverview | undefined> {
  // Иначе оплата между запросами могла бы изменить воронку, но ещё не попасть в выручку.
  return db.transaction((tx) => snapshot(tx, siteId, query, salesEnabled, retentionDays, now), {
    isolationLevel: 'repeatable read',
    accessMode: 'read only',
  })
}

async function snapshot(
  db: Tx,
  siteId: string,
  query: LearnOverviewQuery,
  salesEnabled: boolean,
  retentionDays: number,
  now: Date,
): Promise<LearnOverview | undefined> {
  const courses = await db
    .select({ id: learnCourses.id, slug: learnCourses.slug, title: publishedCourseTitle })
    .from(learnCourses)
    .where(and(eq(learnCourses.siteId, siteId), isNotNull(learnCourses.published)))
    .orderBy(asc(learnCourses.position), asc(learnCourses.slug))
  const selected = courses.find(({ slug }) => slug === query.course)
  if (query.course && !selected) return undefined

  const window = overviewPeriod(query.period, now)
  const scope = { siteId, course: query.course, salesEnabled, window }
  const [
    { activeWeek, active, paying },
    { trialBuyers, trialCompleted, trialConversion, ...steps },
    revenue,
    drop,
    exercises,
    contacts,
  ] = await Promise.all([
    activity(db, scope),
    funnel(db, scope),
    salesEnabled ? overviewRevenue(db, siteId, query, window) : null,
    selected ? dropOff(db, selected.id, scope) : null,
    difficultExercises(db, scope, retentionDays),
    contactCounts(db, { siteId, ...query, salesEnabled, now }),
  ])
  return {
    courses: courses.map(({ slug, title }) => ({ slug, title })),
    activeWeek,
    funnel: steps,
    sales: revenue && { ...revenue, active, paying, trialBuyers, trialCompleted, trialConversion },
    dropOff: drop,
    exercises,
    contacts,
  }
}
