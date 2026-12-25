import type { LearnGrantAccess } from '@averra/schema'
import { and, eq, isNotNull, type SQLWrapper, sql } from 'drizzle-orm'
import {
  learnAccess,
  learnCourses,
  learnLessons,
  learnModuleAccess,
  learnPaidModuleAccess,
  learnUnits,
} from '../../db/schema'
import type { DbOrTx, Tx } from '../../mail/outbox'

export const publishedCourseTitle = sql<string>`${learnCourses.published}->>'title'`
export const publishedUnitTitle = sql<string>`${learnUnits.published}->>'title'`
// Подписи урока — из вычисляемых колонок: без распаковки JSON урока на каждой строке
export const publishedLessonTitle = sql<string>`${learnLessons.publishedTitle}`
export const publishedLessonTopic = sql<
  string | null
>`nullif(trim(${learnLessons.publishedTopic}), '')`
export const publishedUnitModule = sql<string | null>`${learnUnits.published}->>'moduleId'`

export function moduleTitle(id: SQLWrapper) {
  return sql<string | null>`(
    select module->>'title'
    from jsonb_array_elements(${learnCourses.published}->'modules') as module
    where module->>'id' = ${id}
    limit 1
  )`
}

export const moduleGrantTables = [learnModuleAccess, learnPaidModuleAccess] as const

export async function grantTarget(db: DbOrTx, siteId: string, grant: LearnGrantAccess) {
  const [course] = await db
    .select({ id: learnCourses.id, published: learnCourses.published })
    .from(learnCourses)
    .where(
      and(
        eq(learnCourses.siteId, siteId),
        eq(learnCourses.slug, grant.course),
        isNotNull(learnCourses.published),
      ),
    )
  if (!course?.published) return undefined
  const base = {
    courseId: course.id,
    course: course.published.title,
    module: null,
    unit: null,
    lesson: null,
  }
  if (grant.target === 'course') return { ...base, moduleId: null, unitId: null, lessonId: null }
  if (grant.target === 'module') {
    const module = course.published.modules.find(({ id }) => id === grant.module)
    return (
      module && { ...base, moduleId: module.id, module: module.title, unitId: null, lessonId: null }
    )
  }
  if (grant.target === 'unit') {
    const [unit] = await db
      .select({ id: learnUnits.id, title: publishedUnitTitle })
      .from(learnUnits)
      .where(
        and(
          eq(learnUnits.courseId, course.id),
          eq(learnUnits.key, grant.unit),
          isNotNull(learnUnits.published),
        ),
      )
    return unit && { ...base, moduleId: null, unitId: unit.id, unit: unit.title, lessonId: null }
  }
  const [lesson] = await db
    .select({ id: learnLessons.id, title: publishedLessonTitle })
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
  return (
    lesson && { ...base, moduleId: null, unitId: null, lessonId: lesson.id, lesson: lesson.title }
  )
}

/**
 * Повторная выдача, пока прежняя действует, — новый срок того же доступа. Начало не сдвигаем: по нему
 * сверяется прогресс, который ученик набрал без сети и ещё не отправил. После перерыва — заново
 */
const keepStart = (table: typeof learnAccess | typeof learnModuleAccess) => sql`case
    when ${table.expiresAt} is null or ${table.expiresAt} > excluded.granted_at
      then least(${table.grantedAt}, excluded.granted_at)
    else excluded.granted_at
  end`

export async function writeGrant(
  tx: Tx,
  studentId: string,
  target: NonNullable<Awaited<ReturnType<typeof grantTarget>>>,
  expiresAt: string | null,
  grantedBy: string | null,
  now: Date,
) {
  const { courseId, unitId, lessonId, moduleId } = target
  const assignment = {
    grantedBy,
    grantedAt: now,
    expiresAt: expiresAt ? new Date(expiresAt) : null,
  }
  if (moduleId) {
    const [row] = await tx
      .insert(learnModuleAccess)
      .values({ studentId, courseId, moduleId, ...assignment })
      .onConflictDoUpdate({
        target: [
          learnModuleAccess.studentId,
          learnModuleAccess.courseId,
          learnModuleAccess.moduleId,
        ],
        set: { ...assignment, grantedAt: keepStart(learnModuleAccess) },
      })
      .returning({ id: learnModuleAccess.id })
    return row
  }
  const [row] = await tx
    .insert(learnAccess)
    .values({ studentId, courseId, unitId, lessonId, ...assignment })
    .onConflictDoUpdate({
      target: [
        learnAccess.studentId,
        learnAccess.courseId,
        learnAccess.unitId,
        learnAccess.lessonId,
        learnAccess.source,
      ],
      set: { ...assignment, grantedAt: keepStart(learnAccess) },
    })
    .returning({ id: learnAccess.id })
  return row
}
