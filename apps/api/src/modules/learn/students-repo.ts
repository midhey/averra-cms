import {
  type LearnGrantAccess,
  type LearnStudentListQuery,
  learnPassScore,
  learnStudentsPageSize,
} from '@averra/schema'
import { and, asc, count, desc, eq, ilike, isNotNull, or, sql } from 'drizzle-orm'
import type { Db } from '../../db/client'
import {
  learnAccess,
  learnCourses,
  learnLessons,
  learnProgress,
  learnStudents,
  learnUnits,
  users,
} from '../../db/schema'
import type { Tx } from '../../mail/outbox'

const studentIs = (siteId: string, id: string) =>
  and(eq(learnStudents.siteId, siteId), eq(learnStudents.id, id))
const profile = {
  id: learnStudents.id,
  email: learnStudents.email,
  name: learnStudents.name,
  createdAt: learnStudents.createdAt,
}
const courseTitle = sql<string>`coalesce(${learnCourses.published}->>'title', ${learnCourses.draft}->>'title')`
const unitTitle = sql<
  string | null
>`coalesce(${learnUnits.published}->>'title', ${learnUnits.draft}->>'title')`
const lessonTitle = sql<
  string | null
>`coalesce(${learnLessons.published}->>'title', ${learnLessons.draft}->>'title')`

async function grantTarget(tx: Tx, siteId: string, grant: LearnGrantAccess) {
  const [course] = await tx
    .select({ id: learnCourses.id })
    .from(learnCourses)
    .where(
      and(
        eq(learnCourses.siteId, siteId),
        eq(learnCourses.slug, grant.course),
        isNotNull(learnCourses.published),
      ),
    )
  if (!course) return undefined
  const base = { courseId: course.id, unitId: null, lessonId: null }
  if (grant.target === 'course') return base
  if (grant.target === 'unit') {
    const [unit] = await tx
      .select({ id: learnUnits.id })
      .from(learnUnits)
      .where(
        and(
          eq(learnUnits.courseId, course.id),
          eq(learnUnits.key, grant.unit),
          isNotNull(learnUnits.published),
        ),
      )
    return unit && { ...base, unitId: unit.id }
  }
  const [lesson] = await tx
    .select({ id: learnLessons.id })
    .from(learnLessons)
    .innerJoin(learnUnits, eq(learnUnits.id, learnLessons.unitId))
    .where(
      and(
        eq(learnLessons.courseId, course.id),
        eq(learnLessons.key, grant.lesson),
        isNotNull(learnLessons.published),
        isNotNull(learnUnits.published),
      ),
    )
  return lesson && { ...base, lessonId: lesson.id }
}

export function learnStudentsRepo(db: Db) {
  return {
    async count(siteId: string) {
      const [row] = await db
        .select({ total: count() })
        .from(learnStudents)
        .where(eq(learnStudents.siteId, siteId))
      return row?.total ?? 0
    },

    async list(siteId: string, { q, offset }: LearnStudentListQuery) {
      const escaped = q?.replace(/[\\%_]/g, '\\$&')
      const filter = and(
        eq(learnStudents.siteId, siteId),
        escaped
          ? or(
              ilike(learnStudents.email, `%${escaped}%`),
              ilike(learnStudents.name, `%${escaped}%`),
            )
          : undefined,
      )
      const [items, counts] = await Promise.all([
        db
          .select(profile)
          .from(learnStudents)
          .where(filter)
          .orderBy(asc(learnStudents.email), asc(learnStudents.id))
          .limit(learnStudentsPageSize)
          .offset(offset),
        db.select({ total: count() }).from(learnStudents).where(filter),
      ])
      return { items, total: counts[0]?.total ?? 0 }
    },

    async detail(siteId: string, id: string) {
      const [student] = await db.select(profile).from(learnStudents).where(studentIs(siteId, id))
      if (!student) return undefined
      const [courses, grants] = await Promise.all([
        db
          .select({
            slug: learnCourses.slug,
            title: courseTitle,
            total: count(learnLessons.id),
            passed:
              sql`count(*) filter (where ${learnProgress.score} >= ${learnPassScore})`.mapWith(
                Number,
              ),
          })
          .from(learnCourses)
          .leftJoin(
            learnUnits,
            and(eq(learnUnits.courseId, learnCourses.id), isNotNull(learnUnits.published)),
          )
          .leftJoin(
            learnLessons,
            and(eq(learnLessons.unitId, learnUnits.id), isNotNull(learnLessons.published)),
          )
          .leftJoin(
            learnProgress,
            and(eq(learnProgress.lessonId, learnLessons.id), eq(learnProgress.studentId, id)),
          )
          .where(and(eq(learnCourses.siteId, siteId), isNotNull(learnCourses.published)))
          .groupBy(learnCourses.id)
          .orderBy(asc(learnCourses.position), asc(learnCourses.slug)),
        db
          .select({
            id: learnAccess.id,
            course: courseTitle,
            unit: unitTitle,
            lesson: lessonTitle,
            grantedAt: learnAccess.grantedAt,
            expiresAt: learnAccess.expiresAt,
            grantedBy: users.name,
            source: learnAccess.source,
          })
          .from(learnAccess)
          .innerJoin(learnCourses, eq(learnCourses.id, learnAccess.courseId))
          .leftJoin(learnUnits, eq(learnUnits.id, learnAccess.unitId))
          .leftJoin(learnLessons, eq(learnLessons.id, learnAccess.lessonId))
          .leftJoin(users, eq(users.id, learnAccess.grantedBy))
          .where(and(eq(learnAccess.studentId, id), eq(learnCourses.siteId, siteId)))
          .orderBy(desc(learnAccess.grantedAt), asc(learnAccess.id)),
      ])
      return { student, courses, grants }
    },

    grant(siteId: string, studentId: string, grant: LearnGrantAccess, grantedBy: string) {
      return db.transaction(async (tx) => {
        const [student] = await tx
          .select({ id: learnStudents.id })
          .from(learnStudents)
          .where(studentIs(siteId, studentId))
          .for('update')
        if (!student) return undefined
        const target = await grantTarget(tx, siteId, grant)
        if (!target) return undefined
        const assignment = {
          grantedBy,
          grantedAt: new Date(),
          expiresAt: grant.expiresAt ? new Date(grant.expiresAt) : null,
        }
        const [row] = await tx
          .insert(learnAccess)
          .values({ studentId, ...target, ...assignment })
          .onConflictDoUpdate({
            target: [
              learnAccess.studentId,
              learnAccess.courseId,
              learnAccess.unitId,
              learnAccess.lessonId,
              learnAccess.source,
            ],
            set: assignment,
          })
          .returning({ id: learnAccess.id })
        return row
      })
    },

    async revoke(siteId: string, studentId: string, accessId: string) {
      const [removed] = await db
        .delete(learnAccess)
        .where(
          and(
            eq(learnAccess.id, accessId),
            eq(learnAccess.studentId, studentId),
            eq(learnAccess.source, 'manual'),
            eq(
              learnAccess.studentId,
              db
                .select({ id: learnStudents.id })
                .from(learnStudents)
                .where(studentIs(siteId, studentId)),
            ),
          ),
        )
        .returning({ id: learnAccess.id })
      return Boolean(removed)
    },
  }
}
