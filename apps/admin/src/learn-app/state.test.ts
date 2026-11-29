import { describe, expect, it } from 'vitest'
import type { CourseOutline, PublishedLesson } from './api'
import {
  addXp,
  completeLesson,
  courseProgress,
  lessonsProgress,
  liveStreak,
  reviewWord,
  withWord,
} from './progress'
import { cardKey, dueQueue, newCard, review } from './srs'
import { exportState, importState, initialState, StudentState } from './state-schema'
import { createStudentStore, storageKey } from './student-store'

const today = '2026-11-29'
const tomorrow = '2026-11-30'
const word = { word: 'book', translation: 'книга', ipa: '/bʊk/' }
const id = cardKey(word)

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
    const restored = importState(JSON.stringify(exported))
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
    expect(importState(JSON.stringify(oldState))).toEqual(restored)
    expect(
      importState(JSON.stringify({ ...exported, state: { ...oldState, version: 2 } })),
    ).toBeUndefined()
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
