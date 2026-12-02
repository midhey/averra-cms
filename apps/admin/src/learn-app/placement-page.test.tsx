// @vitest-environment happy-dom
import {
  defaultTheme,
  initialLearnState,
  type LearnCourseOutline,
  type LearnPlacementBank,
  type LearnPlacementResult,
} from '@averra/schema'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from '@tanstack/react-router'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { cabinetTestTimeout } from './test-timeout'

const course = {
  slug: 'english',
  title: 'Английский',
  description: '',
  modules: [],
  exerciseSets: ['basic'],
  hasPlacement: true,
  units: [],
} satisfies LearnCourseOutline

const grammar = {
  id: 'grammar-1',
  skill: 'grammar',
  level: 'A2',
  topic: 'Present Simple',
  prompt: 'She ___ lunch every day.',
  options: ['have', 'having', 'is have', 'has'],
  answer: 3,
} satisfies LearnPlacementBank[number]
const vocabulary = {
  id: 'vocabulary-1',
  skill: 'vocabulary',
  level: 'A1',
  topic: 'Еда и покупки',
  prompt: 'Choose a fruit.',
  options: ['apple', 'cheese', 'milk'],
  answer: 0,
} satisfies LearnPlacementBank[number]
const questions = [
  vocabulary,
  { ...vocabulary, id: 'vocabulary-2', prompt: 'Choose a drink.' },
  grammar,
  { ...grammar, id: 'grammar-2', prompt: 'He ___ a car.' },
]

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.unstubAllGlobals()
})

async function openTest(path = 'test', previous?: LearnPlacementResult) {
  const endpoint = `/api/learn/app/courses/${course.slug}`
  const url = `/learn.html/courses/${course.slug}/${path}`
  vi.stubGlobal('fetch', async (input: string | URL) => {
    const pathname = new URL(input, window.location.origin).pathname
    if (pathname === '/api/learn/app/theme')
      return Response.json({ name: 'Языковая школа', theme: defaultTheme })
    if (pathname === endpoint) return Response.json(course)
    if (pathname === `${endpoint}/placement`) return Response.json({ questions })
    return Response.json({}, { status: 404 })
  })
  window.history.replaceState(null, '', url)
  const { router } = await import('./router')
  const { studentStore, storageKey } = await import('./student-store')
  studentStore.update(() => {
    const state = initialLearnState()
    if (previous)
      state.courses[course.slug] = { lessons: {}, certificates: {}, placement: previous }
    return state
  })
  router.history.replace(url)
  const query = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={query}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return { user: userEvent.setup(), saved: () => localStorage.getItem(storageKey) }
}

it(
  'даёт выбрать ответ цифрой, переводит к следующей части и показывает её только после нажатия',
  async () => {
    const { user, saved } = await openTest()
    const before = saved()
    const start = await screen.findByRole('button', { name: 'Начать тест' })
    expect(start.getAttribute('aria-describedby')).toBe(screen.getByText('Около 1 минуты').id)
    await user.click(start)
    const progress = within(screen.getByRole('list', { name: 'Части теста' }))
    const grammarProgress = progress.getByRole('progressbar', { name: 'Грамматика' })
    expect(grammarProgress.getAttribute('value')).toBe('0')
    expect(progress.getByRole('progressbar', { name: 'Лексика' })).toBeTruthy()
    expect(progress.queryByRole('progressbar', { name: 'Чтение' })).toBeNull()

    for (let index = 0; index < 2; index++) {
      expect(screen.getByRole('button', { name: 'Ответить' })).toHaveProperty('disabled', true)
      await user.keyboard('4')
      expect(screen.getByRole('radio', { name: 'has', checked: true })).toBe(document.activeElement)
      await user.click(screen.getByRole('button', { name: 'Ответить' }))
    }
    expect(grammarProgress.getAttribute('value')).toBe('2')
    expect(screen.getByRole('heading', { name: 'Часть «Грамматика» завершена' })).toBe(
      document.activeElement,
    )
    expect(screen.getByText('Дальше — лексика. 2 вопроса, около 1 минуты.')).toBeTruthy()
    expect(screen.queryByRole('radio')).toBeNull()
    expect(screen.queryByText(/Уровень B1/)).toBeNull()
    expect(saved()).toBe(before)

    await user.click(screen.getByRole('button', { name: 'Начать часть 2' }))
    expect(screen.getByText('Вопрос 1')).toBeTruthy()
    await user.keyboard('4')
    expect(screen.queryByRole('radio', { checked: true })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Не знаю' }))
    await user.click(screen.getByRole('button', { name: 'Не знаю' }))
    expect(screen.getByRole('heading', { name: 'Твой уровень — A1' })).toBe(document.activeElement)
    expect(screen.getByText(/Общий уровень — по более слабой части/)).toBeTruthy()
    const good = within(screen.getByRole('region', { name: 'Грамматика' }))
    const weak = within(screen.getByRole('region', { name: 'Лексика' }))
    expect(good.getByText('Уровень B1')).toBeTruthy()
    expect(good.getByText('Уверенно:').parentElement?.textContent).toBe('Уверенно: Present Simple')
    expect(weak.getByText('Уровень A1')).toBeTruthy()
    expect(weak.getByText('Эта часть слабее — начни с неё')).toBeTruthy()
    expect(weak.getByText('Путались:').parentElement?.textContent).toBe('Путались: Еда и покупки')
    expect(screen.getAllByText('Эта часть слабее — начни с неё')).toHaveLength(1)
    await user.click(screen.getByText('Разбор ответов'))
    expect(
      screen.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent),
    ).toEqual(['Грамматика', 'Лексика'])
    expect(screen.getAllByText('Пропущено')).toHaveLength(2)
    expect(saved()).toContain('"skills":{"grammar":"B1","vocabulary":"A1"}')
    // Тест проходится целиком — две части по 8–12 ответов. Отдельно это пара секунд, но в общем
    // прогоне рядом сотни файлов, и 5 секунд по умолчанию не хватало
  },
  cabinetTestTimeout,
)

it('сбрасывает незавершённую попытку и сохраняет предыдущий результат', async () => {
  const { user, saved } = await openTest('test', {
    level: 'B2',
    skills: { grammar: 'C1', vocabulary: 'B1' },
    takenAt: '2026-11-29',
  })
  const before = saved()
  await user.click(await screen.findByRole('button', { name: 'Начать тест' }))
  await user.click(screen.getByRole('button', { name: 'Не знаю' }))
  await user.click(screen.getByRole('button', { name: 'Не знаю' }))
  await user.click(screen.getByRole('button', { name: 'Прервать тест' }))
  expect(saved()).toBe(before)
  expect(screen.getByRole('heading', { name: 'Тест уровня' })).toBe(document.activeElement)
  await user.click(screen.getByRole('link', { name: 'Последний результат · B2' }))
  expect(await screen.findByRole('heading', { name: 'Твой уровень — B2' })).toBeTruthy()
  expect(
    within(screen.getByRole('region', { name: 'Лексика' })).getByText('Уровень B1'),
  ).toBeTruthy()
  expect(screen.queryByText('Разбор ответов')).toBeNull()
})
