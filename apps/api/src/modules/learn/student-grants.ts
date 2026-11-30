import { eq, sql } from 'drizzle-orm'
import { unionAll } from 'drizzle-orm/pg-core'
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
import { courseIs } from './repo'
import { moduleTitle } from './student-access'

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
