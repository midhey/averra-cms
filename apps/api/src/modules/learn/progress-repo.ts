import {
  applyLearnBatch,
  initialLearnState,
  type LearnLessonProgress,
  LearnSrsCard,
  type LearnSyncBatch,
  type LearnSyncSnapshot,
  learnPassedAt,
  learnPassScore,
  mergeLearnLesson,
  passedLearnLevels,
} from '@averra/schema'
import { and, asc, eq, gt, gte, inArray, isNotNull, lt, or, sql } from 'drizzle-orm'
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
  learnStats,
  learnStudents,
  learnSyncBatches,
  learnUnits,
  learnVocab,
  siteUsers,
} from '../../db/schema'
import type { Tx } from '../../mail/outbox'
import { sha256 } from '../../secrets'
import { cleanupAccounts } from '../accounts/repo'
import { effectiveLessonAccess, learnRepo } from './repo'
import { moduleGrantTables, publishedUnitModule } from './student-access'

const dayMs = 86_400_000
const clockToleranceMs = 5 * 60_000
const lessonKey = (course: string, lesson: string) => `${course}/${lesson}`
const timestamp = (date?: Date | null) => date?.toISOString() ?? null

type Student = { id: string; siteId: string; userId: string; name: string }
/** Ученик вместе с почтой и именем: они — в аккаунте сайта */
const studentRow = {
  id: learnStudents.id,
  siteId: learnStudents.siteId,
  userId: siteUsers.id,
  email: siteUsers.email,
  name: siteUsers.name,
  consentAt: learnStudents.consentAt,
  consentText: learnStudents.consentText,
  consentPolicyUrl: learnStudents.consentPolicyUrl,
  lastSeenAt: learnStudents.lastSeenAt,
  createdAt: learnStudents.createdAt,
}

async function lockedStudent(tx: Tx, siteId: string, id: string, strength: 'share' | 'update') {
  const studentIs = and(eq(learnStudents.siteId, siteId), eq(learnStudents.id, id))
  await tx.select({ id: learnStudents.id }).from(learnStudents).where(studentIs).for(strength)
  // Вторым запросом: дождавшись блокировки, один запрос взял бы имя из site_users по снимку до
  // неё — и параллельная синхронизация вернула бы прежнее имя
  const [student] = await tx
    .select(studentRow)
    .from(learnStudents)
    .innerJoin(siteUsers, eq(siteUsers.id, learnStudents.userId))
    .where(studentIs)
  return student
}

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
  /**
   * Байт на весь словарь ученика: ключи и карточки в JSON. Число записей само по себе не держит
   * объём — 20 000 карточек по 4000 символов это сотни мегабайт в базе и в памяти /me/state.
   * Настоящий словарь в тысячи слов занимает около мегабайта
   */
  bytes: 5 * 1024 * 1024,
} as const
export type LearnVocabLimits = { cards: number; key: number; card: number; bytes: number }

/**
 * Пределы попыток ученика на сервере — по той же причине, что и у словаря: общая схема пропускает
 * ответ до 10 000 символов и не знает, сколько попыток уже лежит в базе. Длинный ответ сервер
 * обрезает, попытки сверх дневного предела молча пропускает: очередь кабинета не застрянет, а один
 * аккаунт не заполнит диск журналом ответов
 */
export const learnAttemptLimits = {
  /** Символов в текстовом ответе: настоящий ответ ученика — слово, фраза или абзац */
  answer: 1_000,
  /** Попыток за сутки UTC по времени ответа: с запасом больше любого дня занятий */
  perDay: 1_000,
  /**
   * Попыток ученика всего. Дневной предел за весь срок хранения — до 1825 тысяч строк, поэтому
   * нужен общий потолок: сверх него удаляются самые старые попытки, свежие ответы не теряются
   */
  total: 20_000,
} as const
export type LearnAttemptLimits = { answer: number; perDay: number; total: number }

/**
 * Строка, которую примут text и jsonb Postgres: без NUL и одиночных суррогатов. Такой символ
 * ронял транзакцию с 500, и пакет навсегда вставал в голову очереди кабинета
 */
const cleanText = (value: string) => value.toWellFormed().replaceAll('\u0000', '')

function cleanStrings<T>(value: T): T {
  if (typeof value === 'string') return cleanText(value) as T
  if (Array.isArray(value)) return value.map(cleanStrings) as T
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [cleanText(key), cleanStrings(item)]),
    ) as T
  return value
}

/**
 * После чистки слово или ключ карточки может опустеть — такую карточку кабинет не разобрал бы в
 * снимке, поэтому её пропускаем, как запись сверх предела
 */
function cleanVocab(changes: WordChange[]) {
  return changes.flatMap((change) => {
    const key = cleanText(change.key)
    const card = change.card && LearnSrsCard.safeParse(cleanStrings(change.card)).data
    return key && card !== undefined ? [{ ...change, key, card }] : []
  })
}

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

const encoder = new TextEncoder()
const vocabBytes = (key: string, card: WordChange['card']) =>
  encoder.encode(key).length + (card ? encoder.encode(JSON.stringify(card)).length : 0)
/**
 * Тот же объём записи, что считает vocabBytes, но по базе. jsonb::text пишет пробелы после «:» и
 * «,», поэтому хранимая карточка выходит чуть длиннее той же в JSON.stringify: обычное повторение
 * не растит словарь, и для него не нужен подсчёт всего объёма
 */
const storedVocabBytes = sql<number>`(octet_length(${learnVocab.key}) + coalesce(octet_length(${learnVocab.card}::text), 0))`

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
    imported: batch.imported,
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
      .update(siteUsers)
      .set({ name, updatedAt: new Date() })
      .where(eq(siteUsers.id, student.userId))
}

/**
 * Сертификаты пакета, которые есть за что выдать. Кабинет выдаёт их по своему прогрессу, а часть его
 * уроков API мог не принять (закрытый урок без доступа): сверяем с сохранёнными уроками тем же
 * правилом, что у кабинета. Выданные раньше остаются, даже если в уровень потом добавили уроки
 */
async function confirmedCertificates(
  tx: Tx,
  student: Student,
  courses: NonNullable<LearnSyncBatch['courses']>,
) {
  const slugs = courses.flatMap(({ course, certificates }) =>
    Object.keys(certificates).length > 0 ? [course] : [],
  )
  if (slugs.length === 0) return { courses, skipped: 0 }
  const issued = (await readStats(tx, student)).state.courses
  const outlines = await learnRepo(tx).publishedOutlines(student.siteId, slugs)
  const rows = await tx
    .select({
      course: learnCourses.slug,
      lesson: learnLessons.key,
      score: learnProgress.score,
      completedAt: learnProgress.completedAt,
      passedAt: learnProgress.passedAt,
    })
    .from(learnProgress)
    .innerJoin(learnLessons, eq(learnLessons.id, learnProgress.lessonId))
    .innerJoin(learnCourses, eq(learnCourses.id, learnLessons.courseId))
    .where(
      and(
        eq(learnProgress.studentId, student.id),
        eq(learnCourses.siteId, student.siteId),
        inArray(learnCourses.slug, slugs),
      ),
    )
  const passed = new Map(
    outlines.map((outline) => {
      const lessons = Object.fromEntries(
        rows.flatMap(({ course, lesson, passedAt, ...attempt }) =>
          course === outline.slug
            ? [[lesson, { ...attempt, passedAt: passedAt ?? undefined }]]
            : [],
        ),
      )
      return [outline.slug, passedLearnLevels(outline, lessons)]
    }),
  )
  let skipped = 0
  const kept = courses.map((item) => {
    const before = Object.hasOwn(issued, item.course)
      ? issued[item.course]?.certificates
      : undefined
    const certificates = Object.fromEntries(
      Object.keys(item.certificates).flatMap((module) => {
        const issuedAt = before && Object.hasOwn(before, module) ? before[module] : undefined
        const date = issuedAt ?? passed.get(item.course)?.get(module)
        return date ? [[module, date]] : []
      }),
    )
    skipped += Object.keys(item.certificates).length - Object.keys(certificates).length
    return { ...item, certificates }
  })
  return { courses: kept, skipped }
}

async function readState(tx: Tx, student: Student): Promise<LearnSyncSnapshot> {
  const snapshot = await readStats(tx, student)
  const rows = await tx
    .select({
      course: learnCourses.slug,
      lesson: learnLessons.key,
      score: learnProgress.score,
      completedAt: learnProgress.completedAt,
      passedAt: learnProgress.passedAt,
    })
    .from(learnProgress)
    .innerJoin(learnLessons, eq(learnLessons.id, learnProgress.lessonId))
    .innerJoin(learnCourses, eq(learnCourses.id, learnLessons.courseId))
    .where(and(eq(learnProgress.studentId, student.id), eq(learnCourses.siteId, student.siteId)))
  const courses = new Map(Object.entries(snapshot.state.courses))
  for (const { course, lesson, score, completedAt, passedAt } of rows) {
    const progress = courses.get(course) ?? { lessons: {}, certificates: {}, placement: null }
    progress.lessons[lesson] = {
      score,
      completedAt,
      ...(passedAt && passedAt !== completedAt && { passedAt }),
    }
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

type LessonTarget = {
  id: string
  courseId: string
  unitId: string
  moduleId: string | null
  free: boolean
}

/** Опубликованные уроки пакета с тем, что нужно для проверки выдачи */
async function resolveLessons(tx: Tx, siteId: string, batch: LearnSyncBatch) {
  const refs = new Map(
    [...(batch.lessons ?? []), ...(batch.attempts ?? [])].map(({ course, lesson }) => [
      lessonKey(course, lesson),
      { course, lesson },
    ]),
  )
  if (!refs.size) return new Map<string, LessonTarget>()
  const rows = await tx
    .select({
      id: learnLessons.id,
      course: learnCourses.slug,
      lesson: learnLessons.key,
      courseId: learnCourses.id,
      unitId: learnUnits.id,
      moduleId: publishedUnitModule,
      access: effectiveLessonAccess,
    })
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
  return new Map(
    rows.map(({ course, lesson, access, ...target }) => [
      lessonKey(course, lesson),
      { ...target, free: access === 'free' },
    ]),
  )
}

type Grant = {
  courseId: string
  unitId: string | null
  lessonId: string | null
  moduleId: string | null
  grantedAt: Date
  expiresAt: Date | null
}

/**
 * Выдачи ученика на курсы пакета — все, в том числе истёкшие: урок из офлайн-очереди засчитывается,
 * если выдача была на момент ответа. Снятая выдача удаляется из таблиц, поэтому прогресс,
 * пришедший после её снятия, теряется — это принято
 */
async function readGrants(tx: Tx, studentId: string, lessons: Iterable<LessonTarget>) {
  const courseIds = [...new Set(Array.from(lessons, ({ courseId }) => courseId))]
  if (!courseIds.length) return []
  const direct = await tx
    .select({
      courseId: learnAccess.courseId,
      unitId: learnAccess.unitId,
      lessonId: learnAccess.lessonId,
      grantedAt: learnAccess.grantedAt,
      expiresAt: learnAccess.expiresAt,
    })
    .from(learnAccess)
    .where(and(eq(learnAccess.studentId, studentId), inArray(learnAccess.courseId, courseIds)))
  const grants = direct.map((grant): Grant => ({ ...grant, moduleId: null }))
  // По очереди, а не Promise.all: запросы идут в одной транзакции и одном соединении
  for (const table of moduleGrantTables) {
    const rows = await tx
      .select({
        courseId: table.courseId,
        moduleId: table.moduleId,
        grantedAt: table.grantedAt,
        expiresAt: table.expiresAt,
      })
      .from(table)
      .where(and(eq(table.studentId, studentId), inArray(table.courseId, courseIds)))
    grants.push(...rows.map((grant): Grant => ({ ...grant, unitId: null, lessonId: null })))
  }
  return grants
}

/** Действовала ли выдача на урок хоть в какой-то момент промежутка [from, to] */
function granted(lesson: LessonTarget, grants: Grant[], from: number, to: number) {
  if (lesson.free) return true
  return grants.some(
    (grant) =>
      grant.courseId === lesson.courseId &&
      grant.grantedAt.getTime() <= to &&
      (grant.expiresAt === null || grant.expiresAt.getTime() > from) &&
      (grant.moduleId !== null
        ? grant.moduleId === lesson.moduleId
        : (grant.unitId === null && grant.lessonId === null) ||
          grant.unitId === lesson.unitId ||
          grant.lessonId === lesson.id),
  )
}

/**
 * День завершения урока — день по часам ученика, а пояса Земли расходятся с UTC от −12 до +14 ч.
 * Поэтому промежуток дня расширяем на эти часы: урок, пройденный в день покупки, засчитывается
 */
function lessonWindow(day: string) {
  const start = Date.parse(`${day}T00:00:00.000Z`)
  return [start - 14 * 3_600_000, start + dayMs + 12 * 3_600_000] as const
}

async function writeProgress(
  tx: Tx,
  studentId: string,
  batch: LearnSyncBatch,
  ids: Map<string, LessonTarget>,
  grants: Grant[],
  at: Date,
) {
  const progress = new Map<string, { studentId: string; lessonId: string } & LearnLessonProgress>()
  let skipped = 0
  // Перенос (LearnSyncBatch.imported): даты старые, доступ сверяем на сейчас, а не на день урока
  const now = at.getTime()
  for (const { course, lesson, ...result } of batch.lessons ?? []) {
    const target = ids.get(lessonKey(course, lesson))
    const window = batch.imported
      ? ([now, now] as const)
      : lessonWindow(learnPassedAt(result) ?? result.completedAt)
    if (!target || !granted(target, grants, ...window)) {
      skipped += 1
      continue
    }
    const lessonId = target.id
    const previous = progress.get(lessonId)
    progress.set(lessonId, {
      studentId,
      lessonId,
      ...mergeLearnLesson(previous, result),
    })
  }
  if (!progress.size) return skipped
  await tx
    .insert(learnProgress)
    .values(
      [...progress.values()].map((item) => ({
        studentId: item.studentId,
        lessonId: item.lessonId,
        score: item.score,
        completedAt: item.completedAt,
        passedAt: learnPassedAt(item),
      })),
    )
    .onConflictDoUpdate({
      target: [learnProgress.studentId, learnProgress.lessonId],
      set: {
        score: sql`greatest(${learnProgress.score}, excluded.score)`,
        // У прежних записей день зачёта не хранился отдельно.
        passedAt: sql`least(coalesce(${learnProgress.passedAt}, case when ${learnProgress.score} >= ${learnPassScore} then ${learnProgress.completedAt} end),excluded.passed_at)`,
        completedAt: sql`least(${learnProgress.completedAt}, excluded.completed_at)`,
      },
    })
  return skipped
}

/** Возвращает, сколько карточек пропущено пределами */
async function writeVocab(
  tx: Tx,
  studentId: string,
  changes: WordChange[],
  limits: LearnVocabLimits,
): Promise<number> {
  const newest = new Map<string, WordChange>()
  for (const word of changes)
    if (word.updatedAt > (newest.get(word.key)?.updatedAt ?? '')) newest.set(word.key, word)
  // Предел проверяем после выбора последней правки: иначе слишком большая новая правка уступила бы
  // место старой из того же пакета, и карточка откатилась бы назад
  const fitting = [...newest.values()].filter((word) => fitsVocab(word, limits))
  if (!fitting.length) return newest.size
  const prepared = await Promise.all(
    fitting.map(async ({ key, card, updatedAt }) => ({
      studentId,
      key,
      card,
      updatedAt: new Date(updatedAt),
      keyHash: await sha256(key),
      bytes: vocabBytes(key, card),
    })),
  )
  // Существующие ключи обновляются всегда, новые — пока словарь не дошёл до предела по числу; рост
  // объёма — пока есть место в байтах. Счёт идёт под замком ученика из sync(), так что два пакета
  // не превысят предел вместе
  const known = new Map(
    (
      await tx
        .select({ keyHash: learnVocab.keyHash, bytes: storedVocabBytes.mapWith(Number) })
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
    ).map(({ keyHash, bytes }) => [keyHash, bytes]),
  )
  const growth = (word: (typeof prepared)[number]) => word.bytes - (known.get(word.keyHash) ?? 0)
  let room = 0
  let bytesLeft = 0
  if (prepared.some((word) => !known.has(word.keyHash) || growth(word) > 0)) {
    const [stored] = await tx
      .select({
        cards: sql<number>`count(*)`.mapWith(Number),
        bytes: sql<number>`coalesce(sum(${storedVocabBytes}), 0)`.mapWith(Number),
      })
      .from(learnVocab)
      .where(eq(learnVocab.studentId, studentId))
    room = limits.cards - (stored?.cards ?? 0)
    bytesLeft = limits.bytes - (stored?.bytes ?? 0)
  }
  const values = prepared.flatMap((word) => {
    const added = growth(word)
    const isNew = !known.has(word.keyHash)
    if ((isNew && room <= 0) || (added > 0 && added > bytesLeft)) return []
    if (isNew) room -= 1
    bytesLeft -= added
    const { bytes: _bytes, ...row } = word
    return [row]
  })
  const skipped = newest.size - values.length
  if (!values.length) return skipped
  await tx
    .insert(learnVocab)
    .values(values)
    .onConflictDoUpdate({
      target: [learnVocab.studentId, learnVocab.keyHash],
      set: { card: sql`excluded.card`, updatedAt: sql`excluded.updated_at` },
      setWhere: lt(learnVocab.updatedAt, sql`excluded.updated_at`),
    })
  return skipped
}

const attemptCutoff = (now: Date, days: number) => new Date(now.getTime() - days * dayMs)

type AttemptRow = typeof learnAttempts.$inferInsert
const attemptDay = (date: Date) => date.toISOString().slice(0, 10)

function cutAnswer(answer: AttemptRow['answer'], limit: number) {
  if (typeof answer !== 'string' || answer.length <= limit) return answer
  // Половину суррогатной пары не оставляем: jsonb не примет такую строку
  return answer.slice(0, limit).replace(/[\uD800-\uDBFF]$/, '')
}

/** Возвращает, сколько попыток пропущено дневным пределом */
async function writeAttempts(
  tx: Tx,
  studentId: string,
  attempts: AttemptRow[],
  limits: LearnAttemptLimits,
): Promise<number> {
  const days = attempts.map(({ answeredAt }) => attemptDay(answeredAt)).sort()
  const [first] = days
  const last = days.at(-1)
  if (!first || !last) return 0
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
  if (!values.length) return attempts.length
  await tx.insert(learnAttempts).values(values).onConflictDoNothing()
  // Общий потолок: сверх него удаляем самые старые попытки ученика. Индекс первичного ключа
  // начинается со student_id, так что счёт не читает чужие строки
  const [total] = await tx
    .select({ count: sql<number>`count(*)`.mapWith(Number) })
    .from(learnAttempts)
    .where(eq(learnAttempts.studentId, studentId))
  const extra = (total?.count ?? 0) - limits.total
  if (extra > 0) {
    const oldest = tx
      .select({ id: learnAttempts.id })
      .from(learnAttempts)
      .where(eq(learnAttempts.studentId, studentId))
      .orderBy(asc(learnAttempts.answeredAt), asc(learnAttempts.id))
      .limit(extra)
    await tx
      .delete(learnAttempts)
      .where(and(eq(learnAttempts.studentId, studentId), inArray(learnAttempts.id, oldest)))
  }
  return attempts.length - values.length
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
  return {
    state(siteId: string, id: string) {
      return db.transaction(async (tx) => {
        const student = await lockedStudent(tx, siteId, id, 'share')
        if (!student) return undefined
        const { email, name } = student
        return { profile: { id, email, name }, snapshot: await readState(tx, student) }
      })
    },

    /**
     * Применяет пакет. undefined — ученика нет; skipped — сколько записей пакета сервер пропустил
     * (урок не опубликован или закрыт без выдачи, запись сверх пределов): кабинет скажет об этом
     * ученику и сверит снимок, а не будет считать, что всё сохранено
     */
    sync(siteId: string, id: string, batch: LearnSyncBatch, now = new Date()) {
      return db.transaction(async (tx): Promise<{ skipped: number } | undefined> => {
        // Сериализуем применение пакетов одного ученика, в том числе при входе с двух устройств.
        const student = await lockedStudent(tx, siteId, id, 'update')
        if (!student) return undefined
        const [receipt] = await tx
          .insert(learnSyncBatches)
          .values({ studentId: id, id: batch.id })
          .onConflictDoNothing()
          .returning({ id: learnSyncBatches.id })
        if (!receipt) return { skipped: 0 }

        const vocab = batch.vocab && cleanVocab(batch.vocab)
        let skipped = (batch.vocab?.length ?? 0) - (vocab?.length ?? 0)
        const changes = correctClock(
          { ...batch, vocab, stats: batch.stats && cleanStrings(batch.stats) },
          now,
        )
        const ids = await resolveLessons(tx, siteId, changes)
        const grants = await readGrants(
          tx,
          id,
          [...ids.values()].filter(({ free }) => !free),
        )
        skipped += await writeProgress(tx, id, changes, ids, grants, now)
        if (changes.vocab?.length) skipped += await writeVocab(tx, id, changes.vocab, vocabLimits)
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
          const published = changes.courses?.filter(({ course }) => slugs.has(course))
          skipped += (changes.courses?.length ?? 0) - (published?.length ?? 0)
          // После записи уроков: сертификат и последний урок уровня приходят и одним пакетом
          const confirmed = published && (await confirmedCertificates(tx, student, published))
          skipped += confirmed?.skipped ?? 0
          await writeStats(tx, student, { ...changes, courses: confirmed?.courses })
        }
        const cutoff = attemptCutoff(now, retentionDays)
        const attempts = (changes.attempts ?? []).flatMap(
          ({ id: attemptId, course, lesson, answeredAt, exercise, answer, correct }) => {
            const target = ids.get(lessonKey(course, lesson))
            const at = Math.min(Date.parse(answeredAt), now.getTime())
            // Срок хранения — политика установки, а не потеря работы: такие попытки не считаем
            if (at <= cutoff.getTime()) return []
            if (!target || !granted(target, grants, at - clockToleranceMs, at + clockToleranceMs)) {
              skipped += 1
              return []
            }
            return [
              {
                studentId: id,
                id: attemptId,
                lessonId: target.id,
                exercise,
                answer: cleanStrings(answer),
                correct,
                answeredAt: new Date(at),
              },
            ]
          },
        )
        skipped += await writeAttempts(tx, id, attempts, attemptLimits)
        return { skipped }
      })
    },

    export(siteId: string, id: string, now = new Date()) {
      return db.transaction(async (tx) => {
        const student = await lockedStudent(tx, siteId, id, 'share')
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
        const accounts = await cleanupAccounts(tx, now)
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
        return attempts.length + accounts + receipts.length + extra.rows.length
      })
    },
  }
}
