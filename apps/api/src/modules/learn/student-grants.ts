import type { LearnCabinetAccess } from '@averra/schema'
import { and, asc, eq, exists, gt, isNotNull, isNull, or, sql } from 'drizzle-orm'
import { unionAll } from 'drizzle-orm/pg-core'
import type { Db } from '../../db/client'
import {
  learnAccess,
  learnCourses,
  learnLessons,
  learnModuleAccess,
  learnPaidModuleAccess,
  learnUnits,
  users,
} from '../../db/schema'
import type { DbOrTx } from '../../mail/outbox'
import { courseIs, effectiveLessonAccess } from './repo'
import { moduleTitle, publishedCourseTitle } from './student-access'

const courseId = sql<string>`${learnCourses.id}`.as('course_id')
const courseTitle =
  sql<string>`coalesce(${learnCourses.published}->>'title', ${learnCourses.draft}->>'title')`.as(
    'course',
  )
const unitTitle = sql<
  string | null
>`coalesce(${learnUnits.published}->>'title', ${learnUnits.draft}->>'title')`.as('unit')
const lessonTitle = sql<
  string | null
>`coalesce(${learnLessons.published}->>'title', ${learnLessons.draft}->>'title')`.as('lesson')
const moduleName = moduleTitle(learnModuleAccess.moduleId)
const moduleLabel = sql<string | null>`coalesce(${moduleName}, ${learnModuleAccess.moduleId})`.as(
  'module',
)

export function allGrants(db: DbOrTx, siteId: string, course?: string) {
  const scope = course ? courseIs(siteId, course) : eq(learnCourses.siteId, siteId)
  const direct = db
    .select({
      id: learnAccess.id,
      studentId: learnAccess.studentId,
      courseId,
      targetKey:
        sql<string>`coalesce(${learnAccess.lessonId}::text, ${learnAccess.unitId}::text, '')`.as(
          'target_key',
        ),
      course: courseTitle,
      module: sql<string | null>`null::text`.as('module'),
      unit: unitTitle,
      lesson: lessonTitle,
      grantedAt: learnAccess.grantedAt,
      expiresAt: learnAccess.expiresAt,
      grantedBy: sql<string | null>`${users.name}`.as('granted_by_name'),
      source: learnAccess.source,
      available: sql`(${learnCourses.published} is not null
      and (${learnAccess.unitId} is null or ${learnUnits.published} is not null)
      and (${learnAccess.lessonId} is null or ${learnLessons.published} is not null))`
        .mapWith(Boolean)
        .as('available'),
    })
    .from(learnAccess)
    .innerJoin(learnCourses, eq(learnCourses.id, learnAccess.courseId))
    .leftJoin(learnUnits, eq(learnUnits.id, learnAccess.unitId))
    .leftJoin(learnLessons, eq(learnLessons.id, learnAccess.lessonId))
    .leftJoin(users, eq(users.id, learnAccess.grantedBy))
    .where(scope)
  const modules = db
    .select({
      id: learnModuleAccess.id,
      studentId: learnModuleAccess.studentId,
      courseId,
      targetKey: sql<string>`'module:' || ${learnModuleAccess.moduleId}`.as('target_key'),
      course: courseTitle,
      module: moduleLabel,
      unit: sql<string | null>`null::text`.as('unit'),
      lesson: sql<string | null>`null::text`.as('lesson'),
      grantedAt: learnModuleAccess.grantedAt,
      expiresAt: learnModuleAccess.expiresAt,
      grantedBy: sql<string | null>`${users.name}`.as('granted_by_name'),
      source: sql<string>`'manual'::text`.as('source'),
      available: sql`${moduleName} is not null`.mapWith(Boolean).as('available'),
    })
    .from(learnModuleAccess)
    .innerJoin(learnCourses, eq(learnCourses.id, learnModuleAccess.courseId))
    .leftJoin(users, eq(users.id, learnModuleAccess.grantedBy))
    .where(scope)
  const paidModuleName = moduleTitle(learnPaidModuleAccess.moduleId)
  const paidModules = db
    .select({
      id: learnPaidModuleAccess.id,
      studentId: learnPaidModuleAccess.studentId,
      courseId,
      targetKey: sql<string>`'module:' || ${learnPaidModuleAccess.moduleId}`.as('target_key'),
      course: courseTitle,
      module: sql<string | null>`coalesce(${paidModuleName}, ${learnPaidModuleAccess.moduleId})`.as(
        'module',
      ),
      unit: sql<string | null>`null::text`.as('unit'),
      lesson: sql<string | null>`null::text`.as('lesson'),
      grantedAt: learnPaidModuleAccess.grantedAt,
      expiresAt: learnPaidModuleAccess.expiresAt,
      grantedBy: sql<string | null>`null::text`.as('granted_by_name'),
      source: sql<string>`'payment'::text`.as('source'),
      available: sql`${paidModuleName} is not null`.mapWith(Boolean).as('available'),
    })
    .from(learnPaidModuleAccess)
    .innerJoin(learnCourses, eq(learnCourses.id, learnPaidModuleAccess.courseId))
    .where(scope)
  return unionAll(direct, modules, paidModules).as('learn_grants')
}

export async function cabinetAccess(db: Db, siteId: string, studentId: string, now = new Date()) {
  const grants = allGrants(db, siteId)
  const hasFreeLessons = exists(
    db
      .select({ id: learnLessons.id })
      .from(learnLessons)
      .innerJoin(learnUnits, eq(learnUnits.id, learnLessons.unitId))
      .where(
        and(
          eq(learnLessons.courseId, learnCourses.id),
          isNotNull(learnUnits.published),
          isNotNull(learnLessons.published),
          eq(effectiveLessonAccess, 'free'),
        ),
      ),
  ).mapWith(Boolean)
  const rows = await db
    .select({
      slug: learnCourses.slug,
      title: publishedCourseTitle,
      hasFreeLessons,
      grant: {
        id: grants.id,
        targetKey: grants.targetKey,
        module: grants.module,
        unit: grants.unit,
        lesson: grants.lesson,
        expiresAt: grants.expiresAt,
      },
    })
    .from(learnCourses)
    .leftJoin(
      grants,
      and(
        eq(grants.courseId, learnCourses.id),
        eq(grants.studentId, studentId),
        grants.available,
        or(isNull(grants.expiresAt), gt(grants.expiresAt, now)),
      ),
    )
    .where(and(eq(learnCourses.siteId, siteId), isNotNull(learnCourses.published)))
    .orderBy(
      asc(learnCourses.position),
      asc(learnCourses.slug),
      asc(grants.targetKey),
      asc(grants.id),
    )

  const courses: LearnCabinetAccess = []
  for (const [slug, group] of Map.groupBy(rows, (row) => row.slug)) {
    const [course] = group
    if (!course) continue
    const effectiveGrants = new Map<string, LearnCabinetAccess[number]['grants'][number]>()
    for (const { grant } of group) {
      if (!grant?.id) continue
      const { targetKey, expiresAt, ...label } = grant
      const expiry = expiresAt?.toISOString() ?? null
      const previous = effectiveGrants.get(targetKey)
      // Для одной цели важен самый поздний срок среди покупки и ручной выдачи.
      if (!previous || (previous.expiresAt && (!expiry || expiry > previous.expiresAt)))
        effectiveGrants.set(targetKey, { ...label, expiresAt: expiry })
    }
    courses.push({
      slug,
      title: course.title,
      hasFreeLessons: course.hasFreeLessons,
      grants: [...effectiveGrants.values()],
    })
  }
  return courses
}
