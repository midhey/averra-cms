import {
  applyLearnBatch,
  initialLearnState,
  type LearnSyncBatch,
  type LearnSyncSnapshot,
} from '@averra/schema'
import { and, eq, gt, gte, inArray, isNotNull, lt, or, sql } from 'drizzle-orm'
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
type WordChange = NonNullable<LearnSyncBatch['vocab']>[number]

const vocabCardChars = 4_000

/**
 * Пределы словаря ученика на сервере. Общая схема пакета их не знает намеренно: кабинет читает
 * свою очередь той же схемой и молча выбросил бы уже стоящие в ней пакеты. Поэтому запись сверх
 * предела сервер пропускает, а остальной пакет применяет: иначе очередь ученика застряла бы.
 * Без пределов один аккаунт заполнил бы диск VPS карточками с новыми ключами
 */
export const learnVocabLimits = {
  /** Карточек вместе с отметками об удалении: с запасом больше любого настоящего словаря */
  cards: 20_000,
  /**
   * Ключ кабинета — JSON из слова и перевода карточки, поэтому он не длиннее самой карточки.
   * Тот же предел не отбрасывает ключ карточки, которую пропустил предел card
   */
  key: vocabCardChars,
  /** Длина карточки в JSON: слово, перевод, пример и счётчики повторения занимают сотни символов */
  card: vocabCardChars,
} as const
export type LearnVocabLimits = { cards: number; key: number; card: number }

/**
 * Пределы попыток ученика на сервере — по той же причине, что и у словаря: общая схема пропускает
 * ответ до 10 000 символов и не знает, сколько попыток уже лежит в базе. Длинный ответ сервер
 * обрезает, попытки сверх дневного предела молча пропускает: очередь кабинета не застрянет, а один
 * аккаунт не заполнит диск журналом ответов
 */
export const learnAttemptLimits = {
  /** Символов в текстовом ответе: настоящий ответ ученика — слово, фраза или абзац */
  answer: 2_000,
  /** Попыток за сутки UTC по времени ответа: с запасом больше любого дня занятий */
  perDay: 1_000,
} as const
export type LearnAttemptLimits = { answer: number; perDay: number }

/**
 * Отметки о применённых пакетах. Повтор приходит, пока пакет в очереди устройства, то есть до
 * первой удачной отправки; полгода и последние 10 000 пакетов ученика покрывают долгий офлайн
 */
export const learnSyncReceipts = { days: 180, perStudent: 10_000 } as const

/**
 * Пределы строки статистики ученика: она переписывается целиком на каждом пакете, а ключи
 * достижений и сертификатов и дни активности приходят от клиента. Настоящие значения на порядки
 * меньше; сверх предела новые ключи отбрасываются, а из активности — самые старые дни
 */
export const learnStatsLimits = {
  achievements: 500,
  certificates: 500,
  activityDays: 4_000,
} as const

/** Прежние ключи остаются всегда, новые — пока есть место (порядок ключей jsonb не хранит) */
function capKeys<T>(next: Record<string, T>, previous: Record<string, T>, limit: number) {
  const entries = Object.entries(next)
  if (entries.length <= limit) return next
  let room = limit - Object.keys(previous).length
  return Object.fromEntries(
    entries.filter(([key]) => {
      if (Object.hasOwn(previous, key)) return true
      room -= 1
      return room >= 0
    }),
  )
}

function newestDays(activity: Record<string, number>, limit: number) {
  const days = Object.keys(activity)
  if (days.length <= limit) return activity
  return Object.fromEntries(
    days
      .sort()
      .slice(-limit)
      .map((day) => [day, activity[day] ?? 0]),
  )
}

const fitsVocab = ({ key, card }: WordChange, limits: LearnVocabLimits) =>
  key.length <= limits.key && (card === null || JSON.stringify(card).length <= limits.card)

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
  const before = await readStats(tx, student)
  const snapshot = applyLearnBatch(before, {
    id: batch.id,
    courses: batch.courses,
    stats: batch.stats,
  })
  const { version: _version, vocab: _vocab, name, courses, ...stats } = snapshot.state
  const row = {
    stats: {
      ...stats,
      achievements: capKeys(
        stats.achievements,
        before.state.achievements,
        learnStatsLimits.achievements,
      ),
      activity: newestDays(stats.activity, learnStatsLimits.activityDays),
    },
    courses: Object.fromEntries(
      Object.entries(courses).map(([key, { certificates, placement }]) => [
        key,
        {
          certificates: capKeys(
            certificates,
            before.state.courses[key]?.certificates ?? {},
            learnStatsLimits.certificates,
          ),
          placement,
        },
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
  changes: WordChange[],
  limits: LearnVocabLimits,
) {
  const newest = new Map<string, WordChange>()
  for (const word of changes)
    if (word.updatedAt > (newest.get(word.key)?.updatedAt ?? '')) newest.set(word.key, word)
  // Предел проверяем после выбора последней правки: иначе слишком большая новая правка уступила бы
  // место старой из того же пакета, и карточка откатилась бы назад
  const fitting = [...newest.values()].filter((word) => fitsVocab(word, limits))
  if (!fitting.length) return
  const prepared = await Promise.all(
    fitting.map(async ({ key, card, updatedAt }) => ({
      studentId,
      key,
      card,
      updatedAt: new Date(updatedAt),
      keyHash: await sha256(key),
    })),
  )
  // Существующие ключи обновляются всегда, новые — пока словарь не дошёл до предела. Счёт идёт под
  // замком ученика из sync(), так что два пакета не превысят предел вместе
  const known = new Set(
    (
      await tx
        .select({ keyHash: learnVocab.keyHash })
        .from(learnVocab)
        .where(
          and(
            eq(learnVocab.studentId, studentId),
            inArray(
              learnVocab.keyHash,
              prepared.map(({ keyHash }) => keyHash),
            ),
          ),
        )
    ).map(({ keyHash }) => keyHash),
  )
  let room = 0
  if (prepared.some(({ keyHash }) => !known.has(keyHash))) {
    const [stored] = await tx
      .select({ cards: sql<number>`count(*)`.mapWith(Number) })
      .from(learnVocab)
      .where(eq(learnVocab.studentId, studentId))
    room = limits.cards - (stored?.cards ?? 0)
  }
  const values = prepared.filter(({ keyHash }) => {
    if (known.has(keyHash)) return true
    room -= 1
    return room >= 0
  })
  if (!values.length) return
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

type AttemptRow = typeof learnAttempts.$inferInsert
const attemptDay = (date: Date) => date.toISOString().slice(0, 10)

function cutAnswer(answer: AttemptRow['answer'], limit: number) {
  if (typeof answer !== 'string' || answer.length <= limit) return answer
  // Половину суррогатной пары не оставляем: jsonb не примет такую строку
  return answer.slice(0, limit).replace(/[\uD800-\uDBFF]$/, '')
}

async function writeAttempts(
  tx: Tx,
  studentId: string,
  attempts: AttemptRow[],
  limits: LearnAttemptLimits,
) {
  const days = attempts.map(({ answeredAt }) => attemptDay(answeredAt)).sort()
  const [first] = days
  const last = days.at(-1)
  if (!first || !last) return
  // Счёт идёт под замком ученика из sync(), так что два пакета не превысят предел вместе
  const day = sql<string>`to_char(${learnAttempts.answeredAt} at time zone 'UTC', 'YYYY-MM-DD')`
  const stored = await tx
    .select({ day, count: sql<number>`count(*)`.mapWith(Number) })
    .from(learnAttempts)
    .where(
      and(
        eq(learnAttempts.studentId, studentId),
        gte(learnAttempts.answeredAt, new Date(`${first}T00:00:00.000Z`)),
        lt(learnAttempts.answeredAt, new Date(Date.parse(`${last}T00:00:00.000Z`) + dayMs)),
      ),
    )
    .groupBy(day)
  const room = new Map(stored.map(({ day: key, count }) => [key, limits.perDay - count]))
  const values = attempts.flatMap((attempt) => {
    const key = attemptDay(attempt.answeredAt)
    const left = room.get(key) ?? limits.perDay
    if (left <= 0) return []
    room.set(key, left - 1)
    return [{ ...attempt, answer: cutAnswer(attempt.answer, limits.answer) }]
  })
  if (values.length) await tx.insert(learnAttempts).values(values).onConflictDoNothing()
}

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

export function learnProgressRepo(
  db: Db,
  retentionDays: number,
  vocabLimits: LearnVocabLimits = learnVocabLimits,
  attemptLimits: LearnAttemptLimits = learnAttemptLimits,
) {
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
        if (changes.vocab?.length) await writeVocab(tx, id, changes.vocab, vocabLimits)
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
        await writeAttempts(tx, id, attempts, attemptLimits)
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
        const receipts = await tx
          .delete(learnSyncBatches)
          .where(lt(learnSyncBatches.createdAt, attemptCutoff(now, learnSyncReceipts.days)))
          .returning({ id: learnSyncBatches.id })
        // Пакет без изменений тоже оставляет отметку: число отметок ученика ограничено отдельно,
        // чтобы поток пустых пакетов не рос в базе до конца срока
        const extra = await tx.execute(sql`
          delete from ${learnSyncBatches} as receipt
          using (
            select student_id, id, row_number() over (
              partition by student_id order by created_at desc, id
            ) as place
            from ${learnSyncBatches}
          ) as ranked
          where receipt.student_id = ranked.student_id and receipt.id = ranked.id
            and ranked.place > ${learnSyncReceipts.perStudent}
          returning receipt.id
        `)
        return (
          attempts.length + codes.length + sessions.length + receipts.length + extra.rows.length
        )
      })
    },
  }
}
