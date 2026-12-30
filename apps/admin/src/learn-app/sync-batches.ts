import {
  applyLearnBatch,
  initialLearnState,
  type LearnAttempt,
  type LearnStudentState,
  type LearnSyncBatch,
  type LearnSyncSnapshot,
  learnBatchBytes,
  learnBatchSize,
  learnDefaultGoal,
} from '@averra/schema'
import { addDays } from './dates'

export function emptySnapshot(name = ''): LearnSyncSnapshot {
  return {
    state: { ...initialLearnState(), name },
    vocabUpdatedAt: {},
    dailyGoalUpdatedAt: null,
    nameUpdatedAt: null,
  }
}

export function hasProgress(state: LearnStudentState) {
  return (
    state.xp > 0 ||
    state.streak.best > 0 ||
    state.dailyGoal !== learnDefaultGoal ||
    [state.courses, state.vocab, state.activity, state.achievements].some(
      (part) => Object.keys(part).length > 0,
    )
  )
}

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b)
const count = (record: Record<string, number>, key: string) =>
  Object.hasOwn(record, key) ? (record[key] ?? 0) : 0

export function learnBatches(
  before: LearnStudentState,
  after: LearnStudentState,
  now: string,
  attempts: LearnAttempt[] = [],
  imported = false,
): LearnSyncBatch[] {
  const lessons: NonNullable<LearnSyncBatch['lessons']> = []
  const courses: NonNullable<LearnSyncBatch['courses']> = []
  for (const [course, current] of Object.entries(after.courses)) {
    const previous = Object.hasOwn(before.courses, course) ? before.courses[course] : undefined
    for (const [lesson, result] of Object.entries(current.lessons)) {
      if (!same(previous?.lessons[lesson], result)) lessons.push({ course, lesson, ...result })
    }
    if (
      !same(previous?.certificates ?? {}, current.certificates) ||
      !same(previous?.placement ?? null, current.placement)
    ) {
      courses.push({ course, certificates: current.certificates, placement: current.placement })
    }
  }

  const vocab: NonNullable<LearnSyncBatch['vocab']> = []
  for (const key of new Set([...Object.keys(before.vocab), ...Object.keys(after.vocab)])) {
    const card = Object.hasOwn(after.vocab, key) ? after.vocab[key] : undefined
    if (same(card, before.vocab[key])) continue
    // В старом хранилище есть только день повтора: восстанавливаем его из срока карточки.
    const day = card?.firstReviewedAt ? addDays(card.due, -card.interval) : card?.addedAt
    const updatedAt = imported && day ? `${day}T00:00:00.000Z` : now
    vocab.push({ key, card: card ?? null, updatedAt })
  }

  const activity: [string, number][] = Object.entries(after.activity).flatMap(([day, value]) => {
    const increase = value - count(before.activity, day)
    return increase > 0 ? [[day, increase]] : []
  })
  const achievements = Object.entries(after.achievements).filter(
    ([key, day]) => before.achievements[key] !== day,
  )
  const xp = Math.max(0, after.xp - before.xp)
  const bestStreak = after.streak.best > before.streak.best ? after.streak.best : undefined
  const dailyGoal =
    after.dailyGoal !== before.dailyGoal ? { value: after.dailyGoal, updatedAt: now } : undefined
  const name = after.name !== before.name ? { value: after.name, updatedAt: now } : undefined

  const first = xp || bestStreak || dailyGoal || name ? { xp, bestStreak, dailyGoal, name } : {}
  return packBatches(
    { lessons, courses, vocab, attempts, activity, achievements },
    first,
    learnBatchBytes - batchReserveBytes,
  )
}

type Parts = {
  lessons: NonNullable<LearnSyncBatch['lessons']>
  courses: NonNullable<LearnSyncBatch['courses']>
  vocab: NonNullable<LearnSyncBatch['vocab']>
  attempts: NonNullable<LearnSyncBatch['attempts']>
  activity: [string, number][]
  achievements: [string, string][]
}
type Stats = Omit<NonNullable<LearnSyncBatch['stats']>, 'activity' | 'achievements'>

// Запас под studentId, id пакета и ключи JSON: сервер считает размер всего тела запроса.
const batchReserveBytes = 4 * 1024
const encoder = new TextEncoder()
const jsonBytes = (value: unknown) => encoder.encode(JSON.stringify(value)).length

/**
 * Режет изменения на пакеты по числу записей и по размеру тела. Длинные карточки слов иначе
 * упираются в лимит сервера, и прогресс ученика перестаёт уходить.
 */
export function packBatches(parts: Parts, stats: Stats, budget: number): LearnSyncBatch[] {
  const batches: LearnSyncBatch[] = []
  const fresh = (): Parts => ({
    lessons: [],
    courses: [],
    vocab: [],
    attempts: [],
    activity: [],
    achievements: [],
  })
  let current = fresh()
  let firstStats: Stats | undefined = Object.keys(stats).length ? stats : undefined
  let bytes = firstStats ? jsonBytes(firstStats) : 0
  let empty = !firstStats

  const flush = () => {
    if (empty) return
    const { activity, achievements, ...rest } = current
    const hasStats = activity.length || achievements.length || firstStats
    batches.push({
      id: crypto.randomUUID(),
      ...rest,
      stats: hasStats ? { activity, achievements, ...firstStats } : undefined,
    })
    current = fresh()
    bytes = 0
    firstStats = undefined
    empty = true
  }

  for (const key of Object.keys(parts) as (keyof Parts)[]) {
    for (const item of parts[key]) {
      const size = jsonBytes(item) + 1
      if (!empty && (current[key].length >= learnBatchSize || bytes + size > budget)) flush()
      // Запись больше лимита сервер не примет ни в каком пакете: она осталась бы в очереди
      // навсегда и задержала остальной прогресс, поэтому её пропускаем.
      if (size > budget) continue
      ;(current[key] as unknown[]).push(item)
      bytes += size
      empty = false
    }
  }
  flush()
  return batches
}

/**
 * Пакеты переноса гостевого прогресса в аккаунт. Прогресс, накопленный гостем, — новая работа: опыт
 * и активность прибавляются к аккаунту. fromFile — гость загрузил файл, то есть снимок, который,
 * возможно, уже есть в аккаунте: тогда уходят сами счётчики файла, а большее выбирает сервер. Разница,
 * посчитанная здесь, удвоила бы опыт: второе устройство могло объединить тот же файл раньше, чем это
 * узнало о первом. Уроки, сертификаты, достижения и карточки сводятся максимумом и последней правкой
 * и так
 */
export function anonymousBatches(
  anonymous: LearnStudentState,
  server: LearnSyncSnapshot,
  now: string,
  fromFile = false,
) {
  // Метка переноса: сервер сверит доступ к закрытым урокам на сейчас (LearnSyncBatch.imported)
  const imported = fromFile ? ('file' as const) : (true as const)
  return learnBatches(
    initialLearnState(),
    {
      ...anonymous,
      name: server.state.name ? '' : anonymous.name,
      dailyGoal: server.dailyGoalUpdatedAt ? learnDefaultGoal : anonymous.dailyGoal,
    },
    now,
    [],
    true,
  ).map((batch) => ({ ...batch, imported }))
}

/** Меняет счётчики пакета файла: опыт и активность по дням */
function mapFileCounters(
  batch: LearnSyncBatch,
  xp: (value: number) => number,
  day: (value: number, day: string) => number,
): LearnSyncBatch {
  const { stats } = batch
  if (!stats) return batch
  return {
    ...batch,
    stats: {
      ...stats,
      ...(stats.xp !== undefined && { xp: xp(stats.xp) }),
      ...(stats.activity && {
        activity: stats.activity.map(([key, value]) => [key, day(value, key)]),
      }),
    },
  }
}

/**
 * Пакет файла, который уходит после пакетов later, хотя стоял до них. Его счётчики — итог, а не
 * прибавка: чтобы набранное позже не растворилось в нём, оно входит и в сам итог
 */
export function fileAfter(batch: LearnSyncBatch, later: LearnSyncBatch[]): LearnSyncBatch {
  if (batch.imported !== 'file') return batch
  const added = later
    .filter((item) => item.imported !== 'file')
    .reduce(applyLearnBatch, emptySnapshot()).state
  return mapFileCounters(
    batch,
    (xp) => xp + added.xp,
    (value, day) => value + (added.activity[day] ?? 0),
  )
}

/** Перенос файла прибавкой: только то, на что он больше аккаунта. Так его принимает и Averra до 0.22 */
export function fileAsAddition(batch: LearnSyncBatch, { state }: LearnSyncSnapshot) {
  return {
    ...mapFileCounters(
      batch,
      (xp) => Math.max(0, xp - state.xp),
      (value, day) => Math.max(0, value - (state.activity[day] ?? 0)),
    ),
    imported: true as const,
  }
}

/**
 * Делит пакет, который сервер отклонил как слишком большой. Такие пакеты могли остаться в
 * очереди от прежней версии кабинета. undefined — делить нечего, повтор не поможет.
 */
export function splitBatch(batch: LearnSyncBatch): LearnSyncBatch[] | undefined {
  const { activity = [], achievements = [], ...stats } = batch.stats ?? {}
  const parts: Parts = {
    lessons: batch.lessons ?? [],
    courses: batch.courses ?? [],
    vocab: batch.vocab ?? [],
    attempts: batch.attempts ?? [],
    activity: activity as Parts['activity'],
    achievements,
  }
  const packed = packBatches(parts, stats, learnBatchBytes - batchReserveBytes)
  // Части пакета переноса остаются переносом
  const batches = batch.imported
    ? packed.map((part) => ({ ...part, imported: batch.imported }))
    : packed
  return batches.length < 2 && batchRecords(batches) === batchRecords([batch]) ? undefined : batches
}

/** Записей в пакетах: уроки, курсы, карточки, ответы, дни активности и достижения */
export function batchRecords(items: LearnSyncBatch[]) {
  return items.reduce(
    (sum, item) =>
      sum +
      (item.lessons?.length ?? 0) +
      (item.courses?.length ?? 0) +
      (item.vocab?.length ?? 0) +
      (item.attempts?.length ?? 0) +
      (item.stats?.activity?.length ?? 0) +
      (item.stats?.achievements?.length ?? 0),
    0,
  )
}
