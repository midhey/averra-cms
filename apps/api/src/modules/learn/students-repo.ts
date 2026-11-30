import {
  type LearnGrantAccess,
  type LearnStudentListQuery,
  learnStudentsPageSize,
} from '@averra/schema'
import {
  and,
  asc,
  count,
  desc,
  eq,
  exists,
  gt,
  ilike,
  inArray,
  isNotNull,
  isNull,
  lt,
  notExists,
  or,
  sql,
} from 'drizzle-orm'
import { unionAll } from 'drizzle-orm/pg-core'
import type { Db } from '../../db/client'
import {
  learnAccess,
  learnCourses,
  learnInvitations,
  learnLessons,
  learnModuleAccess,
  learnPaidModuleAccess,
  learnPayments,
  learnSessions,
  learnStudents,
  learnUnits,
  users,
} from '../../db/schema'
import { learnRepo } from './repo'
import { paymentSummary } from './sales-repo'
import { grantTarget, moduleTitle, writeGrant } from './student-access'
import { changeInvitationTerm, setInvitationGrant } from './student-invitations'
import { studentOverview } from './student-overview'

const studentIs = (siteId: string, id: string) =>
  and(eq(learnStudents.siteId, siteId), eq(learnStudents.id, id))
const profile = {
  id: learnStudents.id,
  email: learnStudents.email,
  name: learnStudents.name,
  createdAt: learnStudents.createdAt,
  lastSeenAt: sql`coalesce(${learnStudents.lastSeenAt}, (
    select max(${learnSessions.createdAt}) from ${learnSessions}
    where ${learnSessions.userId} = ${learnStudents.id}
  ), ${learnStudents.createdAt})`
    .mapWith((value: string | Date): Date | null =>
      value instanceof Date ? value : new Date(value),
    )
    .as('last_seen_at'),
}

function matches(q: string | undefined, fields: typeof learnStudents | typeof learnInvitations) {
  const escaped = q?.replace(/[\\%_]/g, '\\$&')
  return escaped
    ? or(ilike(fields.email, `%${escaped}%`), ilike(fields.name, `%${escaped}%`))
    : undefined
}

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

function allGrants(db: Db, siteId: string) {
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
    .where(eq(learnCourses.siteId, siteId))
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
    .where(eq(learnCourses.siteId, siteId))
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
    .where(eq(learnCourses.siteId, siteId))
  return unionAll(direct, modules, paidModules).as('learn_grants')
}

function expiryCondition(
  column: typeof learnAccess.expiresAt | typeof learnModuleAccess.expiresAt,
  newDate: Date | null,
) {
  return newDate ? lt(column, newDate) : isNotNull(column)
}

type GrantLabel = {
  course: string
  module: string | null
  unit: string | null
  lesson: string | null
}
function labelFromCatalog(
  catalog: Awaited<ReturnType<ReturnType<typeof learnRepo>['publishedOutlines']>>,
  grant: LearnGrantAccess,
): GrantLabel | undefined {
  const course = catalog.find(({ slug }) => slug === grant.course)
  if (!course) return undefined
  const label = { course: course.title, module: null, unit: null, lesson: null }
  if (grant.target === 'course') return label
  if (grant.target === 'module') {
    const module = course.modules.find(({ id }) => id === grant.module)
    return module && { ...label, module: module.title }
  }
  if (grant.target === 'unit') {
    const unit = course.units.find(({ id }) => id === grant.unit)
    return unit && { ...label, unit: unit.title }
  }
  const lesson = course.units
    .flatMap(({ lessons }) => lessons)
    .find(({ id }) => id === grant.lesson)
  return lesson && { ...label, lesson: lesson.title }
}

export function learnStudentsRepo(db: Db, retentionDays = 180) {
  const overview = studentOverview(db, retentionDays)
  return {
    async count(siteId: string) {
      const [row] = await db
        .select({ total: count() })
        .from(learnStudents)
        .where(eq(learnStudents.siteId, siteId))
      return row?.total ?? 0
    },

    async list(siteId: string, { q, offset, filter }: LearnStudentListQuery, now = new Date()) {
      const grants = allGrants(db, siteId)
      const active = and(grants.available, or(isNull(grants.expiresAt), gt(grants.expiresAt, now)))
      const hasAccess = exists(
        db
          .select({ id: grants.id })
          .from(grants)
          .where(and(eq(grants.studentId, learnStudents.id), active)),
      )
      const enrolled = db
        .select({
          ...profile,
          invited: sql<boolean>`false`.as('invited'),
          invitationGrant: sql<LearnGrantAccess | null>`null::jsonb`.as('invitation_grant'),
        })
        .from(learnStudents)
        .where(
          and(
            eq(learnStudents.siteId, siteId),
            matches(q, learnStudents),
            filter === 'access' ? hasAccess : filter === 'invited' ? sql`false` : undefined,
          ),
        )
      const invited = db
        .select({
          id: learnInvitations.id,
          email: learnInvitations.email,
          name: learnInvitations.name,
          createdAt: learnInvitations.createdAt,
          lastSeenAt: sql<Date | null>`null::timestamptz`.as('last_seen_at'),
          invited: sql<boolean>`true`.as('invited'),
          invitationGrant: learnInvitations.grant,
        })
        .from(learnInvitations)
        .where(
          and(
            eq(learnInvitations.siteId, siteId),
            matches(q, learnInvitations),
            filter === 'access' ? sql`false` : undefined,
            notExists(
              db
                .select({ id: learnStudents.id })
                .from(learnStudents)
                .where(
                  and(
                    eq(learnStudents.siteId, learnInvitations.siteId),
                    eq(learnStudents.email, learnInvitations.email),
                  ),
                ),
            ),
          ),
        )
      const roster = unionAll(enrolled, invited).as('learn_roster')
      const [rows, [counts]] = await Promise.all([
        db
          .select()
          .from(roster)
          .orderBy(asc(roster.email), asc(roster.id))
          .limit(learnStudentsPageSize)
          .offset(offset),
        db.select({ total: count() }).from(roster),
      ])
      const ids = rows.filter((row) => !row.invited).map(({ id }) => id)
      const slugs = [
        ...new Set(
          rows.flatMap(({ invitationGrant }) => (invitationGrant ? [invitationGrant.course] : [])),
        ),
      ]
      const [progress, activeGrants, catalog] = await Promise.all([
        ids.length ? overview.list(siteId, ids, now) : undefined,
        ids.length
          ? db
              .select()
              .from(grants)
              .where(and(active, inArray(grants.studentId, ids)))
              .orderBy(desc(grants.grantedAt), asc(grants.id))
          : [],
        slugs.length ? learnRepo(db).publishedOutlines(siteId, slugs) : [],
      ])
      const byStudent = Map.groupBy(activeGrants, ({ studentId }) => studentId)
      const items = rows.map(({ invitationGrant, ...row }) => {
        const grants = byStudent.get(row.id) ?? []
        const label =
          invitationGrant && activeOn(invitationGrant.expiresAt, now)
            ? labelFromCatalog(catalog, invitationGrant)
            : undefined
        const [first] = grants
        const access = first
          ? {
              course: first.course,
              module: first.module,
              unit: first.unit,
              lesson: first.lesson,
              expiresAt: first.expiresAt,
            }
          : label
            ? { ...label, expiresAt: invitationGrant?.expiresAt ?? null }
            : null
        return {
          ...row,
          progress: progress?.get(row.id) ?? { passed: 0, total: 0, current: null },
          access,
          extraGrants: Math.max(0, grants.length - 1),
        }
      })
      return { items, total: counts?.total ?? 0 }
    },

    async detail(siteId: string, id: string, now = new Date()) {
      const [student] = await db.select(profile).from(learnStudents).where(studentIs(siteId, id))
      const grants = allGrants(db, siteId)
      if (student) {
        const [details, rows, purchases] = await Promise.all([
          overview.detail(siteId, id, now),
          db
            .select()
            .from(grants)
            .where(eq(grants.studentId, id))
            .orderBy(desc(grants.grantedAt), asc(grants.id)),
          db
            .select(paymentSummary)
            .from(learnPayments)
            .where(and(eq(learnPayments.siteId, siteId), eq(learnPayments.studentId, id)))
            .orderBy(desc(learnPayments.createdAt)),
        ])
        return {
          student: { ...student, invited: false },
          ...details,
          grants: rows.map(({ studentId: _studentId, ...grant }) => grant),
          purchases,
        }
      }
      const [invite] = await db
        .select({
          id: learnInvitations.id,
          name: learnInvitations.name,
          email: learnInvitations.email,
          createdAt: learnInvitations.createdAt,
          grant: learnInvitations.grant,
          grantedBy: users.name,
        })
        .from(learnInvitations)
        .leftJoin(users, eq(users.id, learnInvitations.grantedBy))
        .where(and(eq(learnInvitations.id, id), eq(learnInvitations.siteId, siteId)))
      if (!invite) return undefined
      const { grant, grantedBy, ...pending } = invite
      const target = grant && (await grantTarget(db, siteId, grant))
      return {
        student: { ...pending, lastSeenAt: null, invited: true },
        courses: [],
        purchases: [],
        progress: { attempts: 0, correct: 0, recent: [], topics: [], placement: [] },
        grants:
          target && grant
            ? [
                {
                  id,
                  course: target.course,
                  module: target.module,
                  unit: target.unit,
                  lesson: target.lesson,
                  grantedAt: pending.createdAt,
                  expiresAt: grant.expiresAt ? new Date(grant.expiresAt) : null,
                  grantedBy,
                  source: 'manual',
                  available: true,
                },
              ]
            : [],
      }
    },

    async grant(siteId: string, studentId: string, grant: LearnGrantAccess, grantedBy: string) {
      const row = await db.transaction(async (tx) => {
        const [student] = await tx
          .select({ id: learnStudents.id })
          .from(learnStudents)
          .where(studentIs(siteId, studentId))
          .for('update')
        if (!student) return null
        const target = await grantTarget(tx, siteId, grant)
        return target
          ? writeGrant(tx, student.id, target, grant.expiresAt, grantedBy, new Date())
          : undefined
      })
      return row === null ? setInvitationGrant(db, siteId, studentId, grant, grantedBy) : row
    },

    async extend(siteId: string, studentId: string, accessId: string, expiresAt: string | null) {
      if (studentId === accessId && (await changeInvitationTerm(db, siteId, studentId, expiresAt)))
        return true
      const date = expiresAt ? new Date(expiresAt) : null
      const student = db
        .select({ id: learnStudents.id })
        .from(learnStudents)
        .where(studentIs(siteId, studentId))
      const [updated] = await db
        .update(learnAccess)
        .set({ expiresAt: date })
        .where(
          and(
            eq(learnAccess.id, accessId),
            eq(learnAccess.studentId, student),
            eq(learnAccess.source, 'manual'),
            expiryCondition(learnAccess.expiresAt, date),
          ),
        )
        .returning({ id: learnAccess.id })
      if (updated) return true
      const [module] = await db
        .update(learnModuleAccess)
        .set({ expiresAt: date })
        .where(
          and(
            eq(learnModuleAccess.id, accessId),
            eq(learnModuleAccess.studentId, student),
            expiryCondition(learnModuleAccess.expiresAt, date),
          ),
        )
        .returning({ id: learnModuleAccess.id })
      return Boolean(module)
    },

    async revoke(siteId: string, studentId: string, accessId: string) {
      if (studentId === accessId && (await changeInvitationTerm(db, siteId, studentId))) return true
      const student = db
        .select({ id: learnStudents.id })
        .from(learnStudents)
        .where(studentIs(siteId, studentId))
      const [removed] = await db
        .delete(learnAccess)
        .where(
          and(
            eq(learnAccess.id, accessId),
            eq(learnAccess.studentId, student),
            eq(learnAccess.source, 'manual'),
          ),
        )
        .returning({ id: learnAccess.id })
      if (removed) return true
      const [module] = await db
        .delete(learnModuleAccess)
        .where(and(eq(learnModuleAccess.id, accessId), eq(learnModuleAccess.studentId, student)))
        .returning({ id: learnModuleAccess.id })
      return Boolean(module)
    },
  }
}

function activeOn(iso: string | null, now: Date) {
  return !iso || Date.parse(iso) > now.getTime()
}
