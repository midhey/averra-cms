import {
  applyLearnBatch,
  initialLearnState,
  type LearnSyncBatch,
  type LearnSyncSnapshot,
} from '@averra/schema'
import { and, eq, gt, inArray, isNotNull, lt, or, sql } from 'drizzle-orm'
import type { Db } from '../../db/client'
import {
  learnAccess,
  learnAttempts,
  learnCourses,
  learnLessons,
  learnModuleAccess,
  learnPaidModuleAccess,
  learnPayments,
  learnProgress,
  learnSessions,
  learnStats,
  learnStudents,
  learnSyncBatches,
  learnUnits,
  learnVerifications,
  learnVocab,
} from '../../db/schema'
import type { Tx } from '../../mail/outbox'
import { sha256 } from '../../secrets'

const dayMs = 86_400_000
const clockToleranceMs = 5 * 60_000
const lessonKey = (course: string, lesson: string) => `${course}/${lesson}`
const timestamp = (date?: Date | null) => date?.toISOString() ?? null

type Student = { id: string; siteId: string; name: string }

async function readStats(tx: Tx, student: Student): Promise<LearnSyncSnapshot> {
  const [stored] = await tx.select().from(learnStats).where(eq(learnStats.studentId, student.id))
  return {
    state: {
      ...initialLearnState(),
      ...stored?.stats,
      courses: Object.fromEntries(
        Object.entries(stored?.courses ?? {}).map(([key, details]) => [
          key,
          { ...details, lessons: {} },
        ]),
      ),
      name: student.name,
    },
    vocabUpdatedAt: {},
    dailyGoalUpdatedAt: timestamp(stored?.dailyGoalUpdatedAt),
    nameUpdatedAt: timestamp(stored?.nameUpdatedAt),
  }
}

async function writeStats(tx: Tx, student: Student, batch: LearnSyncBatch) {
  const snapshot = applyLearnBatch(await readStats(tx, student), {
    id: batch.id,
    courses: batch.courses,
    stats: batch.stats,
  })
  const { version: _version, vocab: _vocab, name, courses, ...stats } = snapshot.state
  const row = {
    stats,
    courses: Object.fromEntries(
      Object.entries(courses).map(([key, { certificates, placement }]) => [
        key,
        { certificates, placement },
      ]),
    ),
    dailyGoalUpdatedAt: snapshot.dailyGoalUpdatedAt ? new Date(snapshot.dailyGoalUpdatedAt) : null,
    nameUpdatedAt: snapshot.nameUpdatedAt ? new Date(snapshot.nameUpdatedAt) : null,
  }
  await tx
    .insert(learnStats)
    .values({ studentId: student.id, ...row })
    .onConflictDoUpdate({ target: learnStats.studentId, set: row })
  if (name !== student.name)
    await tx
      .update(learnStudents)
      .set({ name, updatedAt: new Date() })
      .where(eq(learnStudents.id, student.id))
}

async function readState(tx: Tx, student: Student): Promise<LearnSyncSnapshot> {
  const snapshot = await readStats(tx, student)
  const rows = await tx
    .select({
      course: learnCourses.slug,
      lesson: learnLessons.key,
      score: learnProgress.score,
      completedAt: learnProgress.completedAt,
    })
    .from(learnProgress)
    .innerJoin(learnLessons, eq(learnLessons.id, learnProgress.lessonId))
    .innerJoin(learnCourses, eq(learnCourses.id, learnLessons.courseId))
    .where(and(eq(learnProgress.studentId, student.id), eq(learnCourses.siteId, student.siteId)))
  const courses = new Map(Object.entries(snapshot.state.courses))
  for (const { course, lesson, score, completedAt } of rows) {
    const progress = courses.get(course) ?? { lessons: {}, certificates: {}, placement: null }
    progress.lessons[lesson] = { score, completedAt }
    courses.set(course, progress)
  }
  const cards = await tx.select().from(learnVocab).where(eq(learnVocab.studentId, student.id))
  snapshot.state.courses = Object.fromEntries(courses)
  snapshot.state.vocab = Object.fromEntries(
    cards.flatMap(({ key, card }) => (card ? [[key, card]] : [])),
  )
  snapshot.vocabUpdatedAt = Object.fromEntries(
    cards.map(({ key, updatedAt }) => [key, updatedAt.toISOString()]),
  )
  return snapshot
}

async function resolveLessons(tx: Tx, siteId: string, batch: LearnSyncBatch) {
  const refs = new Map(
    [...(batch.lessons ?? []), ...(batch.attempts ?? [])].map(({ course, lesson }) => [
      lessonKey(course, lesson),
      { course, lesson },
    ]),
  )
  if (!refs.size) return new Map<string, string>()
  const rows = await tx
    .select({ id: learnLessons.id, course: learnCourses.slug, lesson: learnLessons.key })
    .from(learnLessons)
    .innerJoin(learnUnits, eq(learnUnits.id, learnLessons.unitId))
    .innerJoin(learnCourses, eq(learnCourses.id, learnLessons.courseId))
    .where(
      and(
        eq(learnCourses.siteId, siteId),
        isNotNull(learnCourses.published),
        isNotNull(learnUnits.published),
        isNotNull(learnLessons.published),
        or(
          ...Array.from(refs.values(), ({ course, lesson }) =>
            and(eq(learnCourses.slug, course), eq(learnLessons.key, lesson)),
          ),
        ),
      ),
    )
  return new Map(rows.map(({ id, course, lesson }) => [lessonKey(course, lesson), id]))
}

async function writeProgress(
  tx: Tx,
  studentId: string,
  batch: LearnSyncBatch,
  ids: Map<string, string>,
) {
  const progress = new Map<
    string,
    { studentId: string; lessonId: string; score: number; completedAt: string }
  >()
  for (const { course, lesson, score, completedAt } of batch.lessons ?? []) {
    const lessonId = ids.get(lessonKey(course, lesson))
    if (!lessonId) continue
    const previous = progress.get(lessonId)
    progress.set(lessonId, {
      studentId,
      lessonId,
      score: Math.max(previous?.score ?? 0, score),
      completedAt:
        previous && previous.completedAt < completedAt ? previous.completedAt : completedAt,
    })
  }
  if (!progress.size) return
  await tx
    .insert(learnProgress)
    .values([...progress.values()])
    .onConflictDoUpdate({
      target: [learnProgress.studentId, learnProgress.lessonId],
      set: {
        score: sql`greatest(${learnProgress.score}, excluded.score)`,
        completedAt: sql`least(${learnProgress.completedAt}, excluded.completed_at)`,
      },
    })
}

async function writeVocab(
  tx: Tx,
  studentId: string,
  changes: NonNullable<LearnSyncBatch['vocab']>,
) {
  const newest = new Map<string, (typeof changes)[number]>()
  for (const word of changes) {
    if (word.updatedAt > (newest.get(word.key)?.updatedAt ?? '')) newest.set(word.key, word)
  }
  if (!newest.size) return
  const values = await Promise.all(
    [...newest.values()].map(async ({ key, card, updatedAt }) => ({
      studentId,
      key,
      card,
      updatedAt: new Date(updatedAt),
      keyHash: await sha256(key),
    })),
  )
  await tx
    .insert(learnVocab)
    .values(values)
    .onConflictDoUpdate({
      target: [learnVocab.studentId, learnVocab.keyHash],
      set: { card: sql`excluded.card`, updatedAt: sql`excluded.updated_at` },
      setWhere: lt(learnVocab.updatedAt, sql`excluded.updated_at`),
    })
}

const attemptCutoff = (now: Date, days: number) => new Date(now.getTime() - days * dayMs)

function correctClock(batch: LearnSyncBatch, now: Date): LearnSyncBatch {
  const latest = new Date(now.getTime() + clockToleranceMs).toISOString()
  function stamp<T extends { updatedAt: string }>(value: T): T {
    return value.updatedAt > latest ? { ...value, updatedAt: latest } : value
  }
  const { stats } = batch
  return {
    ...batch,
    vocab: batch.vocab?.map(stamp),
    stats: stats && {
      ...stats,
      dailyGoal: stats.dailyGoal && stamp(stats.dailyGoal),
      name: stats.name && stamp(stats.name),
    },
  }
}

export function learnProgressRepo(db: Db, retentionDays: number) {
  const studentIs = (siteId: string, id: string) =>
    and(eq(learnStudents.siteId, siteId), eq(learnStudents.id, id))
  return {
    state(siteId: string, id: string) {
      return db.transaction(async (tx) => {
        const [student] = await tx
          .select()
          .from(learnStudents)
          .where(studentIs(siteId, id))
          .for('share')
        if (!student) return undefined
        const { email, name } = student
        return { profile: { id, email, name }, snapshot: await readState(tx, student) }
      })
    },

    sync(siteId: string, id: string, batch: LearnSyncBatch, now = new Date()) {
      return db.transaction(async (tx) => {
        // Сериализуем применение пакетов одного ученика, в том числе при входе с двух устройств.
        const [student] = await tx
          .select()
          .from(learnStudents)
          .where(studentIs(siteId, id))
          .for('update')
        if (!student) return false
        const [receipt] = await tx
          .insert(learnSyncBatches)
          .values({ studentId: id, id: batch.id })
          .onConflictDoNothing()
          .returning({ id: learnSyncBatches.id })
        if (!receipt) return true

        const changes = correctClock(batch, now)
        const ids = await resolveLessons(tx, siteId, changes)
        await writeProgress(tx, id, changes, ids)
        if (changes.vocab?.length) await writeVocab(tx, id, changes.vocab)
        if (changes.stats || changes.courses?.length) {
          const keys = changes.courses?.map(({ course }) => course) ?? []
          const valid = keys.length
            ? await tx
                .select({ slug: learnCourses.slug })
                .from(learnCourses)
                .where(
                  and(
                    eq(learnCourses.siteId, siteId),
                    isNotNull(learnCourses.published),
                    inArray(learnCourses.slug, keys),
                  ),
                )
            : []
          const slugs = new Set(valid.map(({ slug }) => slug))
          await writeStats(tx, student, {
            ...changes,
            courses: changes.courses?.filter(({ course }) => slugs.has(course)),
          })
        }
        const cutoff = attemptCutoff(now, retentionDays)
        const attempts = (changes.attempts ?? []).flatMap(
          ({ id: attemptId, course, lesson, answeredAt, exercise, answer, correct }) => {
            const lessonId = ids.get(lessonKey(course, lesson))
            if (!lessonId || Date.parse(answeredAt) <= cutoff.getTime()) return []
            return [
              {
                studentId: id,
                id: attemptId,
                lessonId,
                exercise,
                answer,
                correct,
                answeredAt: new Date(Math.min(Date.parse(answeredAt), now.getTime())),
              },
            ]
          },
        )
        if (attempts.length) await tx.insert(learnAttempts).values(attempts).onConflictDoNothing()
        return true
      })
    },

    export(siteId: string, id: string, now = new Date()) {
      return db.transaction(async (tx) => {
        const [student] = await tx
          .select()
          .from(learnStudents)
          .where(studentIs(siteId, id))
          .for('share')
        if (!student) return undefined
        const attempts = await tx
          .select({
            id: learnAttempts.id,
            course: learnCourses.slug,
            lesson: learnLessons.key,
            exercise: learnAttempts.exercise,
            answer: learnAttempts.answer,
            correct: learnAttempts.correct,
            answeredAt: learnAttempts.answeredAt,
          })
          .from(learnAttempts)
          .innerJoin(learnLessons, eq(learnLessons.id, learnAttempts.lessonId))
          .innerJoin(learnCourses, eq(learnCourses.id, learnLessons.courseId))
          .where(
            and(
              eq(learnAttempts.studentId, id),
              eq(learnCourses.siteId, siteId),
              gt(learnAttempts.answeredAt, attemptCutoff(now, retentionDays)),
            ),
          )
          .orderBy(learnAttempts.answeredAt, learnAttempts.id)
        const {
          id: studentId,
          email,
          name,
          createdAt,
          lastSeenAt,
          consentAt,
          consentText,
          consentPolicyUrl,
        } = student
        const { state } = await readState(tx, student)
        const access = await tx
          .select({
            course: learnCourses.slug,
            unit: learnUnits.key,
            lesson: learnLessons.key,
            source: learnAccess.source,
            grantedAt: learnAccess.grantedAt,
            expiresAt: learnAccess.expiresAt,
          })
          .from(learnAccess)
          .innerJoin(learnCourses, eq(learnCourses.id, learnAccess.courseId))
          .leftJoin(learnUnits, eq(learnUnits.id, learnAccess.unitId))
          .leftJoin(learnLessons, eq(learnLessons.id, learnAccess.lessonId))
          .where(and(eq(learnAccess.studentId, id), eq(learnCourses.siteId, siteId)))
        const moduleAccess = await tx
          .select({
            course: learnCourses.slug,
            module: learnModuleAccess.moduleId,
            grantedAt: learnModuleAccess.grantedAt,
            expiresAt: learnModuleAccess.expiresAt,
          })
          .from(learnModuleAccess)
          .innerJoin(learnCourses, eq(learnCourses.id, learnModuleAccess.courseId))
          .where(and(eq(learnModuleAccess.studentId, id), eq(learnCourses.siteId, siteId)))
        const paidModules = await tx
          .select({
            course: learnCourses.slug,
            module: learnPaidModuleAccess.moduleId,
            grantedAt: learnPaidModuleAccess.grantedAt,
            expiresAt: learnPaidModuleAccess.expiresAt,
          })
          .from(learnPaidModuleAccess)
          .innerJoin(learnCourses, eq(learnCourses.id, learnPaidModuleAccess.courseId))
          .where(and(eq(learnPaidModuleAccess.studentId, id), eq(learnCourses.siteId, siteId)))
        const purchases = await tx
          .select({
            id: learnPayments.id,
            title: learnPayments.title,
            status: learnPayments.status,
            priceKopecks: learnPayments.priceKopecks,
            currency: learnPayments.currency,
            createdAt: learnPayments.createdAt,
            paidAt: learnPayments.paidAt,
            refundedAt: learnPayments.refundedAt,
            receiptUrl: learnPayments.receiptUrl,
          })
          .from(learnPayments)
          .where(and(eq(learnPayments.studentId, id), eq(learnPayments.siteId, siteId)))
        return {
          app: 'averra-learn' as const,
          exportedAt: now,
          profile: {
            id: studentId,
            email,
            name,
            createdAt,
            lastSeenAt,
            consentAt,
            consentText,
            consentPolicyUrl,
          },
          state,
          attempts,
          access,
          moduleAccess: [
            ...moduleAccess.map((grant) => ({ ...grant, source: 'manual' as const })),
            ...paidModules.map((grant) => ({ ...grant, source: 'payment' as const })),
          ],
          purchases,
        }
      })
    },

    async cleanup(now: Date) {
      return db.transaction(async (tx) => {
        const attempts = await tx
          .delete(learnAttempts)
          .where(lt(learnAttempts.answeredAt, attemptCutoff(now, retentionDays)))
          .returning({ id: learnAttempts.id })
        const codes = await tx
          .delete(learnVerifications)
          .where(lt(learnVerifications.expiresAt, now))
          .returning({ id: learnVerifications.id })
        const sessions = await tx
          .delete(learnSessions)
          .where(lt(learnSessions.expiresAt, now))
          .returning({ id: learnSessions.id })
        return attempts.length + codes.length + sessions.length
      })
    },
  }
}
