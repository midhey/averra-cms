import {
  cabinetAchievements,
  type LearnAchievementCondition,
  type LearnAchievementId,
  type LearnCabinetAchievement,
  type LearnCabinetTheme,
  learnPassScore,
} from '@averra/schema'
import type { CatalogCourse, CourseOutline, PublishedLesson } from './api'
import { daysBetween } from './dates'
import { cardKey, type Grade, isLearnedWord, newCard, review } from './srs'
import type { CourseProgress, PlacementResult, SrsCard, StudentState } from './state-schema'

export const passScore = learnPassScore
export const xp = { exercise: 2, lesson: 10, replay: 5, perfect: 5, test: 20, review: 1 } as const
const emptyCourse: CourseProgress = { lessons: {}, certificates: {}, placement: null }

type CourseModule = CourseOutline['modules'][number]
type LessonEntry = CourseOutline['units'][number]['lessons'][number]

export const lessonIsOpen = (entry: LessonEntry) =>
  entry.access === 'free' || entry.granted === true

export function courseProgress(state: StudentState, slug: string) {
  return Object.hasOwn(state.courses, slug) ? (state.courses[slug] ?? emptyCourse) : emptyCourse
}

export function lessonAttempt(lessons: CourseProgress['lessons'], id: string) {
  return Object.hasOwn(lessons, id) ? lessons[id] : undefined
}

export function isLevel(
  module: CourseModule,
): module is CourseModule & { level: NonNullable<CourseModule['level']> } {
  // У треков EnglishBook поле level задаёт рекомендацию, а ключ не является уровнем CEFR.
  return module.level !== undefined && module.id === module.level.toLowerCase()
}

export function courseHasVocabulary(course: Pick<CourseOutline, 'hasVocabulary' | 'exerciseSets'>) {
  return course.hasVocabulary ?? course.exerciseSets.includes('language')
}

export function courseFeatures(courses: readonly CatalogCourse[] = []) {
  return {
    vocabulary: courses.some(courseHasVocabulary),
    placement: courses.some(({ hasPlacement }) => hasPlacement),
    levels: courses.some(({ modules }) => modules.some(isLevel)),
  }
}

export function lessonsProgress(lessons: LessonEntry[], progress: CourseProgress) {
  const passed = (lesson: LessonEntry) =>
    (lessonAttempt(progress.lessons, lesson.id)?.score ?? 0) >= passScore
  return {
    done: lessons.filter(passed).length,
    total: lessons.length,
    next: lessons.find((lesson) => lessonIsOpen(lesson) && !passed(lesson)),
  }
}

/**
 * Юниты по модулям. Без Map.groupBy: его нет в Safari до 17.4, а программа курса и главная
 * кабинета открываются и на старых айфонах
 */
export function unitsByModule(units: CourseOutline['units']) {
  const byModule = new Map<string | undefined, CourseOutline['units']>()
  for (const unit of units) {
    const group = byModule.get(unit.moduleId)
    if (group) group.push(unit)
    else byModule.set(unit.moduleId, [unit])
  }
  return byModule
}

export function moduleResults(course: CourseOutline, progress: CourseProgress) {
  const byModule = unitsByModule(course.units)
  const modules: { module?: CourseModule; title: string; units: CourseOutline['units'] }[] =
    course.modules.map((module) => ({
      module,
      title: module.title,
      units: byModule.get(module.id) ?? [],
    }))
  const known = new Set(course.modules.map(({ id }) => id))
  const ungrouped = course.units.filter(
    ({ moduleId }) => moduleId === undefined || !known.has(moduleId),
  )
  if (ungrouped.length) modules.push({ title: 'Программа курса', units: ungrouped })
  return modules.map(({ module, title, units }) => {
    const lessons = units.flatMap(({ lessons }) => lessons)
    const { done, total } = lessonsProgress(lessons, progress)
    const best = lessons.reduce<number | undefined>((score, { id }) => {
      const attempt = lessonAttempt(progress.lessons, id)
      return attempt ? Math.max(score ?? 0, attempt.score) : score
    }, undefined)
    return { module, title, done, total, best }
  })
}

export function courseStudy(course: CourseOutline, progress: CourseProgress) {
  const entries = course.units.flatMap((unit, unitIndex) =>
    unit.lessons.map((lesson, lessonIndex) => ({
      unit,
      unitNumber: unitIndex + 1,
      lesson,
      lessonNumber: lessonIndex + 1,
      attempt: lessonAttempt(progress.lessons, lesson.id),
    })),
  )
  let last = -1
  let lastStudiedAt = ''
  for (const [index, { attempt }] of entries.entries()) {
    // Прогресс хранит только день. В один день приоритет у более позднего урока по программе.
    if (attempt && attempt.completedAt >= lastStudiedAt) {
      last = index
      lastStudiedAt = attempt.completedAt
    }
  }
  const upcoming = (entry: (typeof entries)[number]) =>
    lessonIsOpen(entry.lesson) && (entry.attempt?.score ?? 0) < passScore
  return {
    lastStudiedAt,
    last: entries[last],
    next: entries.slice(Math.max(0, last)).find(upcoming) ?? entries.find(upcoming),
  }
}

export function liveStreak({ streak }: StudentState, today: string) {
  const gap = streak.lastDay ? daysBetween(streak.lastDay, today) : Infinity
  return gap >= 0 && gap <= 1 ? streak.current : 0
}

export function addXp(state: StudentState, amount: number, today: string): StudentState {
  const { streak } = state
  const gap = streak.lastDay ? daysBetween(streak.lastDay, today) : Infinity
  const current = gap === 1 ? streak.current + 1 : 1
  return {
    ...state,
    xp: state.xp + amount,
    activity: { ...state.activity, [today]: (state.activity[today] ?? 0) + amount },
    streak: gap > 0 ? { current, best: Math.max(current, streak.best), lastDay: today } : streak,
  }
}

type Feature = keyof ReturnType<typeof courseFeatures>
type AchievementRule =
  | LearnAchievementCondition
  | { type: 'perfect' | 'certificate' }
  | { type: 'reviews'; threshold: number }
const builtInRules: Record<LearnAchievementId, AchievementRule & { feature?: Feature }> = {
  placement: { type: 'placement', feature: 'placement' },
  'first-lesson': { type: 'lessons', threshold: 1 },
  'ten-lessons': { type: 'lessons', threshold: 10 },
  perfect: { type: 'perfect' },
  'streak-3': { type: 'streak', threshold: 3 },
  'streak-7': { type: 'streak', threshold: 7 },
  'words-50': { type: 'words', threshold: 50, feature: 'vocabulary' },
  reviews: { type: 'reviews', threshold: 20, feature: 'vocabulary' },
  level: { type: 'certificate', feature: 'levels' },
}

const defaultAchievements = cabinetAchievements()
export const achievementDefinitions = (theme?: LearnCabinetTheme) =>
  theme?.achievements ??
  (theme?.achievementIcons
    ? cabinetAchievements({ achievementIcons: theme.achievementIcons })
    : defaultAchievements)

function checkAchievements(
  state: StudentState,
  definitions: readonly LearnCabinetAchievement[],
  catalog: readonly CatalogCourse[],
) {
  const courses = Object.values(state.courses)
  const lessons = courses.flatMap((course) => Object.values(course.lessons))
  const words = Object.values(state.vocab)
  const counters = {
    lessons: lessons.length,
    streak: state.streak.best,
    words: words.length,
    'learned-words': words.filter(isLearnedWord).length,
    reviews: words.filter((card) => card.interval >= 7).length,
    xp: state.xp,
  }

  function result(rule: AchievementRule) {
    if ('threshold' in rule) return { done: counters[rule.type], total: rule.threshold }
    switch (rule.type) {
      case 'perfect':
        return lessons.some(({ score }) => score === 1)
      case 'certificate':
        return courses.some(({ certificates }) => Object.keys(certificates).length > 0)
      case 'placement':
        return courses.some(({ placement }) => placement !== null)
      case 'course':
      case 'level': {
        const units = catalog.find(({ slug }) => slug === rule.slug)?.units ?? []
        const inScope =
          rule.type === 'level' ? units.filter(({ moduleId }) => moduleId === rule.key) : units
        const { done, total } = lessonsProgress(
          inScope.flatMap((unit) => unit.lessons),
          courseProgress(state, rule.slug),
        )
        return total > 0 ? { done, total } : false
      }
    }
  }

  return definitions.map((item) => {
    const rule = 'condition' in item ? item.condition : builtInRules[item.id]
    const evaluation = result(rule)
    const progress = typeof evaluation === 'object' ? evaluation : undefined
    return {
      ...item,
      feature: 'feature' in rule ? rule.feature : undefined,
      progress,
      met: progress ? progress.done >= progress.total : evaluation === true,
    }
  })
}

export function visibleAchievements(
  state: StudentState,
  features: ReturnType<typeof courseFeatures>,
  definitions: readonly LearnCabinetAchievement[],
  catalog: readonly CatalogCourse[] = [],
) {
  return checkAchievements(state, definitions, catalog).filter(
    ({ id, feature }) => !feature || features[feature] || state.achievements[id],
  )
}

type EvaluatedAchievement = ReturnType<typeof visibleAchievements>[number]

export function achievementProgress({ progress, met }: EvaluatedAchievement) {
  return progress
    ? { total: progress.total, done: Math.min(progress.done, progress.total) }
    : { total: 1, done: met ? 1 : 0 }
}

export function closestAchievement(
  state: StudentState,
  achievements: readonly EvaluatedAchievement[],
) {
  let closest: EvaluatedAchievement | undefined
  let highest = -1
  for (const achievement of achievements) {
    if (state.achievements[achievement.id] || achievement.met) continue
    const { done, total } = achievementProgress(achievement)
    const share = done / total
    if (share > highest) {
      closest = achievement
      highest = share
    }
  }
  return closest
}

/**
 * Сертификаты уровней, пройденных целиком. Дата — день последнего урока уровня: она одна на всех
 * устройствах, где бы сертификат ни появился. Выданные сертификаты и их даты не меняются
 */
function withCertificates(course: CatalogCourse, progress: CourseProgress): CourseProgress {
  const byModule = unitsByModule(course.units ?? [])
  const earned: CourseProgress['certificates'] = {}
  for (const module of course.modules) {
    if (!isLevel(module) || progress.certificates[module.id]) continue
    const lessons = (byModule.get(module.id) ?? []).flatMap((unit) => unit.lessons)
    const { done, total } = lessonsProgress(lessons, progress)
    if (total === 0 || done < total) continue
    earned[module.id] = lessons.reduce((last, { id }) => {
      const day = lessonAttempt(progress.lessons, id)?.completedAt ?? ''
      return day > last ? day : last
    }, '')
  }
  if (!Object.keys(earned).length) return progress
  return { ...progress, certificates: { ...progress.certificates, ...earned } }
}

/**
 * Сертификаты по сохранённому прогрессу. Уроки одного уровня могли пройти без связи на двух
 * устройствах: целиком уровень виден только после объединения, когда завершать уже нечего
 */
export function awardCertificates(
  state: StudentState,
  catalog: readonly CatalogCourse[] = [],
): StudentState {
  const courses = { ...state.courses }
  let changed = false
  for (const course of catalog) {
    const before = courseProgress(state, course.slug)
    const after = withCertificates(course, before)
    if (after === before) continue
    courses[course.slug] = after
    changed = true
  }
  return changed ? { ...state, courses } : state
}

export function unlockAchievements(
  state: StudentState,
  today: string,
  definitions: readonly LearnCabinetAchievement[],
  catalog: readonly CatalogCourse[] = [],
): StudentState {
  const locked = definitions.filter(({ id }) => !state.achievements[id])
  if (locked.length === 0) return state
  const won = checkAchievements(state, locked, catalog).filter(({ met }) => met)
  if (!won.length) return state
  const dates = Object.fromEntries(won.map(({ id }) => [id, today]))
  return { ...state, achievements: { ...state.achievements, ...dates } }
}

function saveWord(
  vocab: StudentState['vocab'],
  item: Pick<SrsCard, 'word' | 'translation' | 'ipa' | 'example'>,
  today: string,
) {
  const word = item.word.trim()
  const translation = item.translation.trim()
  if (!word || !translation) return false
  const key = cardKey({ word, translation })
  if (Object.hasOwn(vocab, key)) return false
  vocab[key] = newCard({ ...item, word, translation }, today)
  return true
}

export function withWord(
  state: StudentState,
  item: Pick<SrsCard, 'word' | 'translation' | 'ipa' | 'example'>,
  today: string,
  definitions: readonly LearnCabinetAchievement[] = defaultAchievements,
) {
  const vocab = { ...state.vocab }
  return saveWord(vocab, item, today)
    ? unlockAchievements({ ...state, vocab }, today, definitions)
    : state
}

/** Ученик сам убирает слово; синхронизация отправит пустую карточку и удалит её в аккаунте */
export function withoutWord(state: StudentState, key: string): StudentState {
  if (!Object.hasOwn(state.vocab, key)) return state
  const { [key]: _removed, ...vocab } = state.vocab
  return { ...state, vocab }
}

/** «Вернуть» после удаления: карточка возвращается с прежними интервалами */
export function restoreWord(state: StudentState, key: string, card: SrsCard): StudentState {
  return { ...state, vocab: { ...state.vocab, [key]: card } }
}

export function reviewWord(
  state: StudentState,
  key: string,
  grade: Grade,
  today: string,
  definitions: readonly LearnCabinetAchievement[] = defaultAchievements,
) {
  const card = Object.hasOwn(state.vocab, key) ? state.vocab[key] : undefined
  if (!card) return state
  const vocab = { ...state.vocab, [key]: review(card, grade, today) }
  return unlockAchievements(addXp({ ...state, vocab }, xp.review, today), today, definitions)
}

export function savePlacement(
  state: StudentState,
  slug: string,
  result: PlacementResult,
  definitions: readonly LearnCabinetAchievement[] = defaultAchievements,
) {
  const course = { ...courseProgress(state, slug), placement: result }
  const courses = { ...state.courses, [slug]: course }
  return unlockAchievements(
    addXp({ ...state, courses }, xp.test, result.takenAt),
    result.takenAt,
    definitions,
  )
}

export function completeLesson(
  state: StudentState,
  outline: CourseOutline,
  lesson: PublishedLesson,
  attempt: { correct: number; score: number },
  today: string,
  definitions: readonly LearnCabinetAchievement[] = defaultAchievements,
) {
  const course = courseProgress(state, outline.slug)
  const previous = lessonAttempt(course.lessons, lesson.id)
  const score = Math.max(attempt.score, previous?.score ?? 0)
  const lessons = { ...course.lessons, [lesson.id]: { score, completedAt: today } }
  const updated = withCertificates(outline, { ...course, lessons })

  const vocab = { ...state.vocab }
  for (const block of lesson.blocks) {
    if (block.type !== 'vocabulary') continue
    for (const item of block.props.items) {
      saveWord(vocab, item, today)
    }
  }
  const earnedXp =
    attempt.correct * xp.exercise +
    (previous ? xp.replay : xp.lesson) +
    (attempt.score === 1 ? xp.perfect : 0)
  const courses = { ...state.courses, [outline.slug]: updated }
  return unlockAchievements(
    addXp({ ...state, courses, vocab }, earnedXp, today),
    today,
    definitions,
    [outline],
  )
}
