import {
  initialLearnState,
  type LearnAttempt,
  type LearnStudentState,
  type LearnSyncBatch,
  type LearnSyncSnapshot,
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

  const changes = Math.max(
    lessons.length,
    courses.length,
    vocab.length,
    attempts.length,
    activity.length,
    achievements.length,
    xp || bestStreak || dailyGoal || name ? 1 : 0,
  )
  const batches: LearnSyncBatch[] = []
  for (let offset = 0; offset < changes; offset += learnBatchSize) {
    const end = offset + learnBatchSize
    const first = offset === 0
    const stats =
      activity.length > offset ||
      achievements.length > offset ||
      (first && (xp || bestStreak || dailyGoal || name))
        ? {
            activity: activity.slice(offset, end),
            achievements: achievements.slice(offset, end),
            ...(first && { xp, bestStreak, dailyGoal, name }),
          }
        : undefined
    batches.push({
      id: crypto.randomUUID(),
      lessons: lessons.slice(offset, end),
      courses: courses.slice(offset, end),
      vocab: vocab.slice(offset, end),
      attempts: attempts.slice(offset, end),
      stats,
    })
  }
  return batches
}

export function anonymousBatches(
  anonymous: LearnStudentState,
  server: LearnSyncSnapshot,
  now: string,
) {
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
  )
}
