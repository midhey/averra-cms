import {
  type LearnCourseDetails,
  type LearnCourseProgress,
  type LearnLessonProgress,
  type LearnSyncBatch,
  type LearnSyncSnapshot,
  learnPassScore,
} from './student'

const oneDayMs = 86_400_000

type LevelModule = { id: string; level?: string | undefined }
type LevelCourse = {
  modules: readonly LevelModule[]
  /** В каталоге кабинета курс бывает без юнитов: тогда пройденных уровней не видно */
  units?:
    | readonly { moduleId?: string | undefined; lessons: readonly { id: string }[] }[]
    | undefined
}

/** Модуль — уровень: у треков EnglishBook поле level задаёт рекомендацию, а ключ уровнем не является */
export function isLearnLevel<T extends LevelModule>(
  module: T,
): module is T & { level: NonNullable<T['level']> } {
  return module.level !== undefined && module.id === module.level.toLowerCase()
}

/**
 * Уровни курса, пройденные целиком, и день последнего урока каждого. Правило одно на кабинет и API:
 * кабинет по нему выдаёт сертификат уровня, а API проверяет, что присланный сертификат есть за что
 * выдать, — по урокам, которые сохранил сам
 */
export function passedLearnLevels(course: LevelCourse, lessons: LearnCourseProgress['lessons']) {
  const passed = new Map<string, string>()
  for (const module of course.modules) {
    if (!isLearnLevel(module)) continue
    const attempts = (course.units ?? [])
      .filter((unit) => unit.moduleId === module.id)
      .flatMap((unit) => unit.lessons)
      .map(({ id }) => (Object.hasOwn(lessons, id) ? lessons[id] : undefined))
    if (attempts.length === 0) continue
    if (attempts.some((attempt) => (attempt?.score ?? 0) < learnPassScore)) continue
    const days = attempts.map((attempt) => attempt?.passedAt ?? attempt?.completedAt ?? '')
    passed.set(
      module.id,
      days.reduce((last, day) => (day > last ? day : last), ''),
    )
  }
  return passed
}

function firstDay(previous: string | undefined, day: string) {
  return previous && previous < day ? previous : day
}

export function learnPassedAt(result: LearnLessonProgress | undefined) {
  if (!result || result.score < learnPassScore) return undefined
  return result.passedAt ?? result.completedAt
}

export function mergeLearnLesson(
  previous: LearnLessonProgress | undefined,
  incoming: LearnLessonProgress,
): LearnLessonProgress {
  const completedAt = firstDay(previous?.completedAt, incoming.completedAt)
  const earlier = learnPassedAt(previous)
  const passed = learnPassedAt(incoming)
  const passedAt = passed ? firstDay(earlier, passed) : earlier
  return {
    score: Math.max(previous?.score ?? 0, incoming.score),
    completedAt,
    ...(passedAt && passedAt !== completedAt && { passedAt }),
  }
}

export function mergeLearnCourse(previous: LearnCourseDetails, incoming: LearnCourseDetails) {
  const certificates = { ...previous.certificates }
  for (const [key, day] of Object.entries(incoming.certificates)) {
    certificates[key] = firstDay(certificates[key], day)
  }
  const placement =
    incoming.placement &&
    (!previous.placement || incoming.placement.takenAt >= previous.placement.takenAt)
      ? incoming.placement
      : previous.placement
  return { certificates, placement }
}

function activityStreak(activity: Record<string, number>, best: number) {
  const days = Object.keys(activity)
    .filter((day) => (activity[day] ?? 0) > 0)
    .sort()
  let current = 0
  let lastDay: string | null = null
  for (const day of days) {
    current = lastDay && Date.parse(day) - Date.parse(lastDay) === oneDayMs ? current + 1 : 1
    best = Math.max(best, current)
    lastDay = day
  }
  return { current, best, lastDay }
}

export function applyLearnBatch(
  snapshot: LearnSyncSnapshot,
  batch: LearnSyncBatch,
): LearnSyncSnapshot {
  const { stats } = batch
  const { state } = snapshot
  const total = (current: number, incoming: number) =>
    batch.imported === 'file' ? Math.max(current, incoming) : current + incoming
  const courses = { ...state.courses }
  for (const { course, ...details } of batch.courses ?? []) {
    const previous = (Object.hasOwn(courses, course) ? courses[course] : undefined) ?? {
      lessons: {},
      certificates: {},
      placement: null,
    }
    courses[course] = { lessons: previous.lessons, ...mergeLearnCourse(previous, details) }
  }
  for (const { course, lesson, ...result } of batch.lessons ?? []) {
    const progress = (Object.hasOwn(courses, course) ? courses[course] : undefined) ?? {
      lessons: {},
      certificates: {},
      placement: null,
    }
    const previous = progress.lessons[lesson]
    courses[course] = {
      ...progress,
      lessons: {
        ...progress.lessons,
        [lesson]: mergeLearnLesson(previous, result),
      },
    }
  }

  const vocab = { ...state.vocab }
  const vocabUpdatedAt = { ...snapshot.vocabUpdatedAt }
  for (const { key, card, updatedAt } of batch.vocab ?? []) {
    if (Object.hasOwn(vocabUpdatedAt, key) && updatedAt <= (vocabUpdatedAt[key] ?? '')) continue
    Object.defineProperty(vocabUpdatedAt, key, {
      value: updatedAt,
      enumerable: true,
      configurable: true,
      writable: true,
    })
    if (card)
      Object.defineProperty(vocab, key, {
        value: card,
        enumerable: true,
        configurable: true,
        writable: true,
      })
    else delete vocab[key]
  }

  const activity = { ...state.activity }
  for (const [day, xp] of stats?.activity ?? []) activity[day] = total(activity[day] ?? 0, xp)
  const achievements = { ...state.achievements }
  for (const [key, day] of stats?.achievements ?? [])
    achievements[key] = firstDay(achievements[key], day)
  const goal = stats?.dailyGoal
  const name = stats?.name
  const newGoal = goal && goal.updatedAt > (snapshot.dailyGoalUpdatedAt ?? '')
  const newName = name && name.updatedAt > (snapshot.nameUpdatedAt ?? '')

  return {
    state: {
      ...state,
      courses,
      vocab,
      xp: total(state.xp, stats?.xp ?? 0),
      activity,
      streak: activityStreak(activity, Math.max(state.streak.best, stats?.bestStreak ?? 0)),
      achievements,
      dailyGoal: newGoal ? goal.value : state.dailyGoal,
      name: newName ? name.value : state.name,
    },
    vocabUpdatedAt,
    dailyGoalUpdatedAt: newGoal ? goal.updatedAt : snapshot.dailyGoalUpdatedAt,
    nameUpdatedAt: newName ? name.updatedAt : snapshot.nameUpdatedAt,
  }
}
