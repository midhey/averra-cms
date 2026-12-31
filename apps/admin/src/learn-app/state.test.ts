import {
  applyLearnBatch,
  cabinetAchievements,
  type LearnAchievementCondition,
  type LearnCabinetAchievement,
  type LearnProgressImport,
} from '@averra/schema'
import { describe, expect, it } from 'vitest'
import type { CourseOutline, PublishedLesson } from './api'
import {
  addXp,
  awardCertificates,
  completeLesson,
  courseProgress,
  lessonsProgress,
  liveStreak,
  reviewWord,
  unlockAchievements,
  visibleAchievements,
  withWord,
} from './progress'
import { cardKey, dueQueue, GRADES, newCard, review, reviewInterval } from './srs'
import { exportState, importState, initialState, StudentState } from './state-schema'
import { createStudentStore, storageKey } from './student-store'
import { emptySnapshot, learnBatches } from './sync-batches'

const today = '2026-11-29'
const tomorrow = '2026-11-30'
const word = { word: 'book', translation: 'книга', ipa: '/bʊk/' }
const id = cardKey(word)
const englishBook: LearnProgressImport = {
  format: 'englishbook',
  courses: { main: 'english', it: 'english-it' },
}

const outline: CourseOutline = {
  slug: 'english',
  title: 'Английский',
  description: '',
  hasPlacement: true,
  exerciseSets: ['language'],
  modules: [{ id: 'a1', level: 'A1', title: 'A1', description: '' }],
  units: [
    {
      id: 'first-unit',
      title: 'Первый юнит',
      description: '',
      moduleId: 'a1',
      access: 'free',
      lessons: [
        { id: 'first', title: 'Первый урок', access: 'free' },
        { id: 'second', title: 'Второй урок', access: 'locked' },
      ],
    },
  ],
}
const lesson: PublishedLesson = {
  id: 'first',
  title: 'Первый урок',
  access: 'free',
  blocks: [{ type: 'vocabulary', id: 'words', props: { items: [word] } }],
}

describe('локальное состояние ученика', () => {
  it('переживает перезагрузку, сохраняет изменения соседней вкладки и экспортируется', () => {
    const saved = new Map<string, string>()
    const storage = () => ({
      getItem: (key: string) => saved.get(key) ?? null,
      setItem: (key: string, value: string) => saved.set(key, value),
    })
    const a = createStudentStore(storage)
    const b = createStudentStore(storage)
    a.update((state) => withWord(state, word, today))
    b.update((state) => ({ ...state, dailyGoal: 45 }))
    a.refresh()
    const { state } = a.getSnapshot()
    expect(state).toMatchObject({ dailyGoal: 45, vocab: { [id]: word } })
    expect(createStudentStore(storage).getSnapshot().state).toEqual(state)
    expect(importState(exportState(state))).toEqual(state)
  })

  it('отклоняет незнакомый формат, версию и испорченные значения', () => {
    expect(importState('не JSON')).toBeUndefined()
    expect(
      importState(exportState(initialState()).replace('"version": 1', '"version": 2')),
    ).toBeUndefined()
    expect(
      importState(exportState(initialState()).replace('"dailyGoal": 30', '"dailyGoal": 0')),
    ).toBeUndefined()
    const values = new Map([[storageKey, '{"version":2}']])
    const store = createStudentStore(() => ({
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => values.set(key, value),
    }))
    expect(store.getSnapshot()).toEqual({ state: initialState(), volatile: true })
    expect(values.get(storageKey)).toBe('{"version":2}')
  })

  it('переносит экспорт EnglishBook v1 в два курса с результатом теста и словарём', () => {
    const oldState = {
      version: 1,
      placement: { level: 'B1', skills: { grammar: 'B1', listening: 'A2' }, takenAt: today },
      lessons: {
        'a1-u01-l01': { score: 0.9, completedAt: today },
        'it-code-u01-l01': { score: 1, completedAt: today },
      },
      vocab: {
        book: {
          ...word,
          id: 'book',
          source: 'lesson',
          ef: 2.6,
          interval: 1,
          reps: 1,
          lapses: 0,
          due: today,
          addedAt: '2026-11-28',
        },
      },
      xp: 63,
      dailyGoal: 25,
      activity: { [today]: 63 },
      streak: { current: 1, best: 5, lastDay: today },
      achievements: { 'first-lesson': today },
      levelsDone: { A1: today },
      offers: { lastShown: {}, dismissedUntil: {}, hidden: [] },
      topicErrors: {},
      theme: 'dark',
      name: 'Анна',
    }
    const exported = { app: 'englishbook', exportedAt: `${today}T15:00:00.000Z`, state: oldState }
    const restored = importState(JSON.stringify(exported), englishBook)
    if (!restored) throw new Error('Экспорт EnglishBook не распознан')
    expect(restored.courses).toEqual({
      english: {
        lessons: { 'a1-u01-l01': { score: 0.9, completedAt: today } },
        certificates: { a1: today },
        placement: oldState.placement,
      },
      'english-it': {
        lessons: { 'it-code-u01-l01': { score: 1, completedAt: today } },
        certificates: {},
        placement: null,
      },
    })
    expect(restored).toMatchObject({
      xp: 63,
      dailyGoal: 25,
      activity: oldState.activity,
      streak: oldState.streak,
      achievements: oldState.achievements,
      name: 'Анна',
    })
    expect(dueQueue(restored.vocab, today, 0)).toMatchObject([
      [
        id,
        {
          ...word,
          interval: 1,
          ef: 2.6,
          reps: 1,
          due: today,
          addedAt: '2026-11-28',
        },
      ],
    ])
    expect(restored).not.toHaveProperty('offers')
    expect(importState(exportState(restored))).toEqual(restored)
    expect(importState(JSON.stringify(oldState), englishBook)).toEqual(restored)
    expect(
      importState(JSON.stringify({ ...exported, state: { ...oldState, version: 2 } }), englishBook),
    ).toBeUndefined()

    // Без настройки кабинет не читает чужой формат, а курсы берёт из настройки владельца.
    expect(importState(JSON.stringify(exported))).toBeUndefined()
    const custom = importState(JSON.stringify(exported), {
      format: 'englishbook',
      courses: { main: 'basics' },
    })
    expect(Object.keys(custom?.courses ?? {})).toEqual(['basics'])
    expect(custom?.courses.basics?.lessons).toEqual(restored.courses.english?.lessons)
    const shared = importState(JSON.stringify(exported), {
      format: 'englishbook',
      courses: { main: 'english', it: 'english' },
    })
    expect(Object.keys(shared?.courses.english?.lessons ?? {})).toEqual([
      'a1-u01-l01',
      'it-code-u01-l01',
    ])
  })

  it('держит состояние в памяти, если браузер отказал в записи', () => {
    const store = createStudentStore(() => ({
      getItem: () => null,
      setItem: () => {
        throw new Error('Хранилище заполнено')
      },
    }))
    store.update((state) => addXp(state, 10, today))
    store.refresh()
    store.update((state) => addXp(state, 2, today))
    expect(store.getSnapshot()).toMatchObject({
      state: { xp: 12, activity: { [today]: 12 } },
      volatile: true,
    })
  })
})

describe('интервалы словаря', () => {
  it('увеличивает интервал при повторении и сбрасывает серию при забывании', () => {
    const first = review(newCard(word, today), 4, today)
    expect(first).toMatchObject({ interval: 1, reps: 1, due: tomorrow, ef: 2.5 })
    const second = review(first, 4, tomorrow)
    expect(second).toMatchObject({ interval: 6, reps: 2, due: '2026-12-06' })
    expect(review(second, 4, '2026-12-06')).toMatchObject({ interval: 15, due: '2026-12-21' })
    expect(review(second, 1, '2026-12-06')).toMatchObject({
      interval: 1,
      reps: 0,
      lapses: 1,
      due: '2026-12-07',
      ef: 1.96,
    })
    expect(review(newCard(word, today), 5, today).interval).toBe(4)
  })

  it('считает подсказки для всех оценок без изменения карточки', () => {
    const fresh = newCard(word, today)
    const learning = review(fresh, 4, today)
    const learned = Object.freeze({ ...learning, reps: 8, interval: 3_000 })
    expect(GRADES.map(({ quality }) => reviewInterval(fresh, quality))).toEqual([1, 1, 1, 4])
    expect(GRADES.map(({ quality }) => reviewInterval(learning, quality))).toEqual([1, 6, 6, 7])
    for (const { quality } of GRADES) {
      expect(reviewInterval(learned, quality)).toBe(review(learned, quality, tomorrow).interval)
    }
    expect(learned).toMatchObject({ reps: 8, interval: 3_000, firstReviewedAt: today })
  })

  it('ставит просроченное первым и ограничивает число новых карточек за день', () => {
    const fresh = newCard(word, today)
    const old = review(newCard(word, '2026-11-26'), 4, '2026-11-26')
    const state = { ...initialState(), vocab: { first: fresh, second: fresh, old } }
    expect(dueQueue(state.vocab, today, 1).map(([key]) => key)).toEqual(['old', 'first'])
    const after = reviewWord(state, 'first', 4, today)
    expect(after.xp).toBe(1)
    expect(dueQueue(after.vocab, today, 1).map(([key]) => key)).toEqual(['old'])
    expect(dueQueue(after.vocab, tomorrow, 1).map(([key]) => key)).toEqual([
      'old',
      'first',
      'second',
    ])
  })
})

describe('серия и прогресс', () => {
  it('считает календарные дни, сохраняет рекорд при пропуске дня', () => {
    const first = addXp(initialState(), 2, today)
    const same = addXp(first, 3, today)
    const next = addXp(same, 10, tomorrow)
    expect(next).toMatchObject({
      xp: 15,
      activity: { [today]: 5, [tomorrow]: 10 },
      streak: { current: 2, best: 2, lastDay: tomorrow },
    })
    expect(liveStreak(next, '2026-12-01')).toBe(2)
    expect(liveStreak(next, '2026-12-02')).toBe(0)
    expect(addXp(next, 1, '2026-12-02').streak).toMatchObject({ current: 1, best: 2 })
  })

  it('хранит лучший результат, добавляет слова один раз и выдаёт сертификат за весь уровень', () => {
    const first = completeLesson(initialState(), outline, lesson, { correct: 1, score: 1 }, today)
    expect(first).toMatchObject({
      xp: 17,
      achievements: { 'first-lesson': today, perfect: today },
      vocab: { [id]: word },
    })
    const lessons = outline.units.flatMap((unit) => unit.lessons)
    expect(lessonsProgress(lessons, courseProgress(first, 'english'))).toEqual({
      done: 1,
      total: 2,
      next: undefined,
    })
    expect(courseProgress(first, 'english').certificates).toEqual({})
    const retry = completeLesson(first, outline, lesson, { correct: 0, score: 0 }, tomorrow)
    expect(courseProgress(retry, 'english').lessons.first?.score).toBe(1)
    expect(Object.keys(retry.vocab)).toEqual([id])
    expect(courseProgress(retry, 'other').lessons).toEqual({})
    const opened: CourseOutline = {
      ...outline,
      units: outline.units.map((unit) => ({
        ...unit,
        lessons: unit.lessons.map((entry) => ({ ...entry, access: 'free' })),
      })),
    }
    const done = completeLesson(
      retry,
      opened,
      { ...lesson, id: 'second' },
      { correct: 3, score: 0.6 },
      tomorrow,
    )
    expect(courseProgress(done, 'english').certificates).toEqual({ a1: tomorrow })
    const later = completeLesson(done, opened, lesson, { correct: 1, score: 1 }, '2026-12-01')
    expect(courseProgress(later, 'english').certificates).toEqual({ a1: tomorrow })
    expect(StudentState.safeParse(later).success).toBe(true)
  })
})

it('датирует сертификат днём первой успешной пересдачи при обоих порядках синхронизации', () => {
  const retryDay = '2026-12-10'
  const failed = completeLesson(initialState(), outline, lesson, { correct: 2, score: 0.4 }, today)
  const passed = completeLesson(failed, outline, lesson, { correct: 5, score: 1 }, retryDay)
  const other = completeLesson(
    failed,
    outline,
    { ...lesson, id: 'second' },
    { correct: 1, score: 1 },
    tomorrow,
  )
  const stamp = `${retryDay}T12:00:00.000Z`
  const first = learnBatches(initialState(), failed, stamp)
  const phone = learnBatches(failed, other, stamp)
  const computer = learnBatches(failed, passed, stamp)
  for (const parts of [
    [...phone, ...computer],
    [...computer, ...phone],
  ]) {
    const { state } = [...first, ...parts].reduce(applyLearnBatch, emptySnapshot())
    const awarded = courseProgress(awardCertificates(state, [outline]), 'english')
    expect(awarded.certificates).toEqual({ a1: retryDay })
    expect(awarded.lessons.first).toMatchObject({ completedAt: today, passedAt: retryDay })
  }
})

it('выдаёт сертификат уровня, уроки которого прошли без связи на двух устройствах', () => {
  const now = `${tomorrow}T12:00:00.000Z`
  const passed = (lessonId: string, day: string) =>
    learnBatches(
      initialState(),
      completeLesson(
        initialState(),
        outline,
        { ...lesson, id: lessonId },
        { correct: 1, score: 1 },
        day,
      ),
      now,
    )
  const phone = passed('first', today)
  const computer = passed('second', tomorrow)
  for (const batches of [
    [...phone, ...computer],
    [...computer, ...phone],
  ]) {
    const { state } = batches.reduce(applyLearnBatch, emptySnapshot())
    expect(courseProgress(state, 'english').certificates).toEqual({})
    const awarded = awardCertificates(state, [outline])
    // Дата одна при любом порядке объединения — день последнего урока уровня
    expect(courseProgress(awarded, 'english').certificates).toEqual({ a1: tomorrow })
    expect(awardCertificates(awarded, [outline])).toBe(awarded)
    // Выданный сертификат остаётся, даже если в уровне появился новый урок
    const extended = {
      ...outline,
      units: outline.units.map((unit) => ({
        ...unit,
        lessons: [...unit.lessons, { id: 'third', title: 'Третий урок', access: 'free' as const }],
      })),
    }
    expect(awardCertificates(awarded, [extended])).toBe(awarded)
    expect(awardCertificates(state, [extended])).toBe(state)
  }
})

it('открывает свои достижения по данным ученика и сохраняет дату после смены условий', () => {
  const conditions: LearnAchievementCondition[] = [
    { type: 'lessons', threshold: 2 },
    { type: 'streak', threshold: 3 },
    { type: 'words', threshold: 2 },
    { type: 'learned-words', threshold: 1 },
    { type: 'xp', threshold: 40 },
    { type: 'placement' },
    { type: 'course', slug: 'english' },
    { type: 'level', slug: 'english', key: 'a1' },
  ]
  const definitions: LearnCabinetAchievement[] = conditions.map((condition) => ({
    id: `custom-${condition.type}`,
    title: 'Достижение',
    description: 'Условие для проверки.',
    icon: 'star',
    condition,
  }))
  expect(unlockAchievements(initialState(), today, definitions, [outline]).achievements).toEqual({})
  const state = {
    ...initialState(),
    xp: 40,
    streak: { current: 1, best: 3, lastDay: today },
    vocab: {
      [id]: { ...newCard(word, today), interval: 21, reps: 3 },
      extra: { ...newCard(word, today), interval: 7, reps: 2 },
    },
    courses: {
      english: {
        lessons: {
          first: { score: 1, completedAt: today },
          second: { score: 0.5, completedAt: today },
        },
        certificates: {},
        placement: { level: 'A1' as const, skills: {}, takenAt: today },
      },
    },
  }
  const partial = unlockAchievements(state, today, definitions, [outline])
  expect(partial.achievements).toEqual(
    Object.fromEntries(definitions.slice(0, 6).map(({ id }) => [id, today])),
  )
  const features = { placement: true, vocabulary: true, levels: true }
  const learned = visibleAchievements(state, features, definitions).find(
    ({ id }) => id === 'custom-learned-words',
  )
  expect(learned?.progress).toEqual({ done: 1, total: 1 })
  expect(visibleAchievements(state, features, definitions, [outline]).at(-1)?.progress).toEqual({
    done: 1,
    total: 2,
  })
  const complete = completeLesson(
    partial,
    outline,
    { ...lesson, id: 'second' },
    { correct: 1, score: 0.6 },
    tomorrow,
    [],
  )
  expect(unlockAchievements(complete, tomorrow, definitions).achievements).toEqual(
    partial.achievements,
  )
  const awarded = unlockAchievements(complete, tomorrow, definitions, [outline])
  expect(awarded.achievements).toEqual({
    ...partial.achievements,
    'custom-course': tomorrow,
    'custom-level': tomorrow,
  })
  const anotherUnit = {
    id: 'a2-unit',
    moduleId: 'a2',
    title: 'Второй уровень',
    description: '',
    access: 'locked',
    lessons: [{ id: 'third', title: 'Урок другого уровня', access: 'locked' }],
  } as const
  const extended: CourseOutline = {
    ...outline,
    units: [...outline.units, { ...anotherUnit, lessons: [...anotherUnit.lessons] }],
  }
  expect(unlockAchievements(complete, tomorrow, definitions, [extended]).achievements).toEqual({
    ...partial.achievements,
    'custom-level': tomorrow,
  })
  const renamed = definitions.map((item) =>
    item.id === 'custom-course'
      ? {
          ...item,
          title: 'Новое название',
          condition: { type: 'xp', threshold: 1_000_000 } as const,
        }
      : item,
  )
  expect(unlockAchievements(awarded, tomorrow, renamed, [outline])).toBe(awarded)
})

it('выключенное встроенное достижение не выдаётся при завершении урока', () => {
  const definitions = cabinetAchievements({
    achievements: { builtIn: { perfect: { disabled: true } }, custom: [] },
  })
  const state = completeLesson(
    initialState(),
    outline,
    lesson,
    { correct: 1, score: 1 },
    today,
    definitions,
  )
  expect(state.achievements).toEqual({ 'first-lesson': today })
})
