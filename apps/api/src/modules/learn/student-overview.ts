import { learnPassScore } from '@averra/schema'
import { and, asc, count, desc, eq, gt, gte, inArray, isNotNull, sql } from 'drizzle-orm'
import type { Db } from '../../db/client'
import {
  learnAttempts,
  learnCourses,
  learnLessons,
  learnProgress,
  learnStats,
  learnStudents,
  learnUnits,
} from '../../db/schema'
import {
  moduleTitle,
  publishedCourseTitle,
  publishedLessonTitle,
  publishedLessonTopic,
  publishedUnitModule,
  publishedUnitTitle,
} from './student-access'

const courseVisible = (siteId: string) =>
  and(eq(learnCourses.siteId, siteId), isNotNull(learnCourses.published))
const lessonVisible = (siteId: string) =>
  and(courseVisible(siteId), isNotNull(learnUnits.published), isNotNull(learnLessons.published))
const lessonUnit = eq(learnUnits.id, learnLessons.unitId)
const lessonCourse = eq(learnCourses.id, learnLessons.courseId)
const cutoffAt = (now: Date, days: number) => new Date(now.getTime() - days * 86_400_000)
const place = { unit: publishedUnitTitle, module: moduleTitle(publishedUnitModule) }

/**
 * Последний ответ каждого ученика. По одной строке на ученика из индекса, а не сортировка всего
 * журнала: у активного ученика в нём тысячи ответов
 */
export function lastAttempts(db: Db, siteId: string, ids: string[], after: Date) {
  const last = db
    .select({ lessonId: learnAttempts.lessonId, answeredAt: learnAttempts.answeredAt })
    .from(learnAttempts)
    .innerJoin(learnLessons, eq(learnLessons.id, learnAttempts.lessonId))
    .innerJoin(learnUnits, lessonUnit)
    .innerJoin(learnCourses, lessonCourse)
    .where(
      and(
        lessonVisible(siteId),
        eq(learnAttempts.studentId, learnStudents.id),
        gt(learnAttempts.answeredAt, after),
      ),
    )
    .orderBy(desc(learnAttempts.answeredAt), learnAttempts.id)
    .limit(1)
    .as('last_attempt')
  return db
    .select({ studentId: learnStudents.id, date: last.answeredAt, ...place })
    .from(learnStudents)
    .crossJoinLateral(last)
    .innerJoin(learnLessons, eq(learnLessons.id, last.lessonId))
    .innerJoin(learnUnits, lessonUnit)
    .innerJoin(learnCourses, lessonCourse)
    .where(inArray(learnStudents.id, ids))
}

export function studentOverview(db: Db, retentionDays: number) {
  return {
    async list(siteId: string, ids: string[], now: Date) {
      const totals = db
        .select({ total: count() })
        .from(learnLessons)
        .innerJoin(learnUnits, lessonUnit)
        .innerJoin(learnCourses, lessonCourse)
        .where(lessonVisible(siteId))
      const progress = db
        .select({ studentId: learnProgress.studentId, passed: count() })
        .from(learnProgress)
        .innerJoin(learnLessons, eq(learnLessons.id, learnProgress.lessonId))
        .innerJoin(learnUnits, lessonUnit)
        .innerJoin(learnCourses, lessonCourse)
        .where(
          and(
            lessonVisible(siteId),
            inArray(learnProgress.studentId, ids),
            gte(learnProgress.score, learnPassScore),
          ),
        )
        .groupBy(learnProgress.studentId)
      const completions = db
        .selectDistinctOn([learnProgress.studentId], {
          studentId: learnProgress.studentId,
          date: learnProgress.completedAt,
          ...place,
        })
        .from(learnProgress)
        .innerJoin(learnLessons, eq(learnLessons.id, learnProgress.lessonId))
        .innerJoin(learnUnits, lessonUnit)
        .innerJoin(learnCourses, lessonCourse)
        .where(and(lessonVisible(siteId), inArray(learnProgress.studentId, ids)))
        .orderBy(
          learnProgress.studentId,
          desc(learnProgress.completedAt),
          desc(learnUnits.position),
          desc(learnLessons.position),
          learnLessons.id,
        )
      const attempts = lastAttempts(db, siteId, ids, cutoffAt(now, retentionDays))
      const [[total], passed, completed, tried] = await Promise.all([
        totals,
        progress,
        completions,
        attempts,
      ])
      const passedBy = new Map(passed.map((row) => [row.studentId, row.passed]))
      const places = new Map(
        completed.map(({ studentId, date, ...where }) => [studentId, { date, ...where }]),
      )
      for (const { studentId, date, ...where } of tried) {
        const iso = date.toISOString()
        if (iso >= (places.get(studentId)?.date ?? ''))
          places.set(studentId, { date: iso, ...where })
      }
      return new Map(
        ids.map((id) => {
          const where = places.get(id)
          return [
            id,
            {
              passed: passedBy.get(id) ?? 0,
              total: total?.total ?? 0,
              current: where ? { unit: where.unit, module: where.module } : null,
            },
          ]
        }),
      )
    },

    async detail(siteId: string, id: string, now: Date) {
      const eligibleAttempts = and(
        lessonVisible(siteId),
        eq(learnAttempts.studentId, id),
        gt(learnAttempts.answeredAt, cutoffAt(now, retentionDays)),
      )
      const attemptSummary = db
        .select({
          slug: learnCourses.slug,
          attempts: count(),
          correct: sql`count(*) filter (where ${learnAttempts.correct})`.mapWith(Number),
        })
        .from(learnAttempts)
        .innerJoin(learnLessons, eq(learnLessons.id, learnAttempts.lessonId))
        .innerJoin(learnUnits, lessonUnit)
        .innerJoin(learnCourses, lessonCourse)
        .where(eligibleAttempts)
        .groupBy(learnCourses.slug)
      const exerciseTopic = sql<string | null>`coalesce((
        select nullif(trim(block->'props'->>'topic'), '')
        from jsonb_array_elements(${learnLessons.published}->'blocks') as block
        where block->>'type' = 'exercise' and block->'props'->>'id' = ${learnAttempts.exercise}
        limit 1
      ), ${publishedLessonTopic})`
      const wrongTopics = db
        .select({ topic: exerciseTopic, mistakes: count() })
        .from(learnAttempts)
        .innerJoin(learnLessons, eq(learnLessons.id, learnAttempts.lessonId))
        .innerJoin(learnUnits, lessonUnit)
        .innerJoin(learnCourses, lessonCourse)
        .where(and(eligibleAttempts, eq(learnAttempts.correct, false)))
        .groupBy(exerciseTopic)
        .having(isNotNull(exerciseTopic))
        .orderBy(desc(count()), asc(exerciseTopic))
        .limit(3)
      const courses = db
        .select({
          slug: learnCourses.slug,
          title: publishedCourseTitle,
          total: count(learnLessons.id),
          started: sql<boolean>`count(${learnProgress.lessonId}) > 0`.mapWith(Boolean),
          passed: sql`count(*) filter (where ${learnProgress.score} >= ${learnPassScore})`.mapWith(
            Number,
          ),
        })
        .from(learnCourses)
        .leftJoin(
          learnUnits,
          and(eq(learnUnits.courseId, learnCourses.id), isNotNull(learnUnits.published)),
        )
        .leftJoin(learnLessons, and(lessonUnit, isNotNull(learnLessons.published)))
        .leftJoin(
          learnProgress,
          and(eq(learnProgress.lessonId, learnLessons.id), eq(learnProgress.studentId, id)),
        )
        .where(courseVisible(siteId))
        .groupBy(learnCourses.id)
        .orderBy(learnCourses.position, learnCourses.slug)
      const recent = db
        .select({
          id: learnLessons.id,
          title: publishedLessonTitle,
          score: learnProgress.score,
          date: learnProgress.completedAt,
        })
        .from(learnProgress)
        .innerJoin(learnLessons, eq(learnLessons.id, learnProgress.lessonId))
        .innerJoin(learnUnits, lessonUnit)
        .innerJoin(learnCourses, lessonCourse)
        .where(
          and(
            lessonVisible(siteId),
            eq(learnProgress.studentId, id),
            gte(learnProgress.score, learnPassScore),
          ),
        )
        .orderBy(
          desc(learnProgress.completedAt),
          desc(learnUnits.position),
          desc(learnLessons.position),
          learnLessons.id,
        )
        .limit(5)
      const stats = db
        .select({ courses: learnStats.courses })
        .from(learnStats)
        .where(eq(learnStats.studentId, id))
      const [courseRows, summaries, topics, recentRows, [profile]] = await Promise.all([
        courses,
        attemptSummary,
        wrongTopics,
        recent,
        stats,
      ])
      const attemptsByCourse = new Map(summaries.map((summary) => [summary.slug, summary]))
      const courseProgress = courseRows.map((course) => {
        const summary = attemptsByCourse.get(course.slug)
        return {
          ...course,
          attempts: summary?.attempts ?? 0,
          correct: summary?.correct ?? 0,
          placement: profile?.courses[course.slug]?.placement ?? null,
        }
      })
      return {
        courses: courseProgress,
        progress: {
          attempts: summaries.reduce((total, row) => total + row.attempts, 0),
          correct: summaries.reduce((total, row) => total + row.correct, 0),
          topics: topics.flatMap(({ topic }) => (topic ? [topic] : [])),
          recent: recentRows,
          placement: courseProgress.flatMap(({ title, placement }) =>
            placement ? [{ course: title, result: placement }] : [],
          ),
        },
      }
    },
  }
}
