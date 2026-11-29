import { type LearnAccess, type LearnUnitContent, learnLessonAccess } from '@averra/schema'
import { and, asc, desc, eq, exists, gt, isNotNull, isNull, or, sql } from 'drizzle-orm'
import type { Db } from '../../db/client'
import {
  learnAccess,
  learnCourses,
  learnLessons,
  learnPlacement,
  learnRevisions,
  learnUnits,
  users,
} from '../../db/schema'

const courseIs = (siteId: string, slug: string) =>
  and(eq(learnCourses.siteId, siteId), eq(learnCourses.slug, slug))
const publishedCourseIs = (siteId: string, slug: string) =>
  and(courseIs(siteId, slug), isNotNull(learnCourses.published))

const unitOfCourse = eq(learnUnits.courseId, learnCourses.id)
const lessonOfUnit = eq(learnLessons.unitId, learnUnits.id)
const placementOfCourse = eq(learnPlacement.courseId, learnCourses.id)
const hasPlacement = isNotNull(learnPlacement.published).mapWith(Boolean)
const effectiveAccess = sql<LearnAccess>`coalesce(${learnLessons.access}, ${learnUnits.access})`
const publishedTitle = sql<string>`${learnLessons.published}->>'title'`
const publishedTopic = sql<string | null>`${learnLessons.published}->>'topic'`

type UnitOutline = LearnUnitContent & {
  id: string
  access: LearnAccess
  lessons: { id: string; title: string; topic?: string; access: LearnAccess; granted?: true }[]
}

export function learnRepo(db: Db) {
  function hasGrant(studentId: string | undefined, now: Date) {
    if (!studentId) return sql<boolean>`false`
    return exists(
      db
        .select({ id: learnAccess.id })
        .from(learnAccess)
        .where(
          and(
            eq(learnAccess.studentId, studentId),
            eq(learnAccess.courseId, learnCourses.id),
            or(isNull(learnAccess.expiresAt), gt(learnAccess.expiresAt, now)),
            or(
              and(isNull(learnAccess.unitId), isNull(learnAccess.lessonId)),
              eq(learnAccess.unitId, learnUnits.id),
              eq(learnAccess.lessonId, learnLessons.id),
            ),
          ),
        ),
    )
  }
  return {
    async publishedCourses(siteId: string) {
      const rows = await db
        .select({ slug: learnCourses.slug, published: learnCourses.published, hasPlacement })
        .from(learnCourses)
        .leftJoin(learnPlacement, placementOfCourse)
        .where(and(eq(learnCourses.siteId, siteId), isNotNull(learnCourses.published)))
        .orderBy(asc(learnCourses.position), asc(learnCourses.slug))
      return rows.flatMap(({ slug, published, hasPlacement }) =>
        published ? [{ slug, ...published, hasPlacement }] : [],
      )
    },

    async publishedCourse(siteId: string, slug: string, studentId?: string, now = new Date()) {
      // Оглавление и статусы берём одним запросом, чтобы импорт не менял их посреди чтения.
      // Содержимое урока остаётся в базе даже для открытых уроков: здесь нужны только подписи.
      const rows = await db
        .select({
          published: learnCourses.published,
          hasPlacement,
          unitId: learnUnits.key,
          unit: learnUnits.published,
          unitAccess: learnUnits.access,
          lessonId: learnLessons.key,
          title: publishedTitle,
          topic: publishedTopic,
          access: effectiveAccess,
          granted: hasGrant(studentId, now),
        })
        .from(learnCourses)
        .leftJoin(learnPlacement, placementOfCourse)
        .leftJoin(learnUnits, and(unitOfCourse, isNotNull(learnUnits.published)))
        .leftJoin(learnLessons, and(lessonOfUnit, isNotNull(learnLessons.published)))
        .where(publishedCourseIs(siteId, slug))
        .orderBy(
          asc(learnUnits.position),
          asc(learnUnits.key),
          asc(learnLessons.position),
          asc(learnLessons.key),
        )
      const course = rows[0]
      if (!course?.published) return undefined

      const units = new Map<string, UnitOutline>()
      for (const row of rows) {
        if (!row.unit || !row.unitId || !row.unitAccess) continue
        let unit = units.get(row.unitId)
        if (!unit) {
          unit = { id: row.unitId, ...row.unit, access: row.unitAccess, lessons: [] }
          units.set(row.unitId, unit)
        }
        if (row.lessonId) {
          unit.lessons.push({
            id: row.lessonId,
            title: row.title,
            topic: row.topic ?? undefined,
            access: row.access,
            ...(row.access === 'locked' && row.granted ? { granted: true as const } : {}),
          })
        }
      }
      return {
        slug,
        ...course.published,
        hasPlacement: course.hasPlacement,
        units: [...units.values()],
      }
    },

    async publishedLesson(
      siteId: string,
      slug: string,
      id: string,
      studentId?: string,
      now = new Date(),
    ) {
      const [row] = await db
        .select({
          access: effectiveAccess,
          published: sql<typeof learnLessons.$inferSelect.published>`
            case when ${effectiveAccess} = 'free' or ${hasGrant(studentId, now)} then ${learnLessons.published} end
          `.mapWith(learnLessons.published),
        })
        .from(learnCourses)
        .innerJoin(learnUnits, and(unitOfCourse, isNotNull(learnUnits.published)))
        .innerJoin(learnLessons, lessonOfUnit)
        .where(
          and(
            publishedCourseIs(siteId, slug),
            eq(learnLessons.key, id),
            isNotNull(learnLessons.published),
          ),
        )
      return row
    },

    async publishedPlacement(siteId: string, slug: string) {
      const [row] = await db
        .select({ questions: learnPlacement.published })
        .from(learnCourses)
        .innerJoin(learnPlacement, placementOfCourse)
        .where(publishedCourseIs(siteId, slug))
      return row?.questions
    },

    adminCourses(siteId: string) {
      return db
        .select()
        .from(learnCourses)
        .where(eq(learnCourses.siteId, siteId))
        .orderBy(asc(learnCourses.position), asc(learnCourses.slug))
    },

    async adminCourse(siteId: string, slug: string) {
      const [course] = await db.select().from(learnCourses).where(courseIs(siteId, slug))
      if (!course) return undefined
      const units = await db
        .select()
        .from(learnUnits)
        .where(eq(learnUnits.courseId, course.id))
        .orderBy(asc(learnUnits.position), asc(learnUnits.key))
      const rows = await db
        .select({
          unitId: learnLessons.unitId,
          id: learnLessons.key,
          position: learnLessons.position,
          title: sql<string>`${learnLessons.draft}->>'title'`,
          access: learnLessons.access,
          published: isNotNull(learnLessons.published).mapWith(Boolean),
        })
        .from(learnLessons)
        .where(eq(learnLessons.courseId, course.id))
        .orderBy(asc(learnLessons.position), asc(learnLessons.key))
      const lessons = Map.groupBy(rows, (lesson) => lesson.unitId)
      return {
        ...course,
        units: units.map((unit) => ({
          ...unit,
          lessons: (lessons.get(unit.id) ?? []).map((lesson) => ({
            ...lesson,
            effectiveAccess: learnLessonAccess(unit.access, lesson.access),
          })),
        })),
      }
    },

    async adminLesson(siteId: string, slug: string, id: string) {
      const [row] = await db
        .select({
          lesson: learnLessons,
          unitKey: learnUnits.key,
          effectiveAccess,
        })
        .from(learnCourses)
        .innerJoin(learnUnits, unitOfCourse)
        .innerJoin(learnLessons, lessonOfUnit)
        .where(and(courseIs(siteId, slug), eq(learnLessons.key, id)))
      return row
    },

    async adminPlacement(siteId: string, slug: string) {
      const [row] = await db
        .select({ draft: learnPlacement.draft, published: learnPlacement.published })
        .from(learnCourses)
        .innerJoin(learnPlacement, placementOfCourse)
        .where(courseIs(siteId, slug))
      return row
    },

    async revisions(siteId: string, slug: string, lessonKey?: string) {
      return db
        .select({
          id: learnRevisions.id,
          version: learnRevisions.version,
          title: learnRevisions.title,
          publishedAt: learnRevisions.publishedAt,
          author: users.name,
        })
        .from(learnRevisions)
        .innerJoin(learnCourses, eq(learnCourses.id, learnRevisions.courseId))
        .leftJoin(learnLessons, eq(learnLessons.id, learnRevisions.lessonId))
        .leftJoin(users, eq(users.id, learnRevisions.publishedBy))
        .where(
          and(
            courseIs(siteId, slug),
            lessonKey === undefined
              ? isNull(learnRevisions.lessonId)
              : eq(learnLessons.key, lessonKey),
          ),
        )
        .orderBy(desc(learnRevisions.version))
        .limit(100)
    },

    async revision(siteId: string, slug: string, revisionId: string) {
      const [row] = await db
        .select({
          id: learnRevisions.id,
          lessonKey: learnLessons.key,
          version: learnRevisions.version,
          title: learnRevisions.title,
          content: learnRevisions.content,
          publishedAt: learnRevisions.publishedAt,
          author: users.name,
        })
        .from(learnRevisions)
        .innerJoin(learnCourses, eq(learnCourses.id, learnRevisions.courseId))
        .leftJoin(learnLessons, eq(learnLessons.id, learnRevisions.lessonId))
        .leftJoin(users, eq(users.id, learnRevisions.publishedBy))
        .where(and(courseIs(siteId, slug), eq(learnRevisions.id, revisionId)))
      return row
    },
  }
}
