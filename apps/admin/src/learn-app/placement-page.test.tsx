// @vitest-environment happy-dom
import {
  defaultTheme,
  initialLearnState,
  type LearnCourseOutline,
  type LearnPlacementBank,
  type LearnPlacementResult,
} from '@averra/schema'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { act, cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { createLearnRouter } from './router'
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

async function openTest({
  outline = course,
  bank = questions,
  previous,
}: {
  outline?: LearnCourseOutline
  bank?: LearnPlacementBank
  previous?: LearnPlacementResult
} = {}) {
  const endpoint = `/api/learn/app/courses/${outline.slug}`
  const url = `/learn.html/courses/${outline.slug}/test`
  const server = { failing: false }
  vi.stubGlobal('fetch', async (input: string | URL) => {
    const pathname = new URL(input, window.location.origin).pathname
    if (pathname === '/api/learn/app/theme')
      return Response.json({ name: 'Языковая школа', theme: defaultTheme })
    if (pathname === endpoint) return Response.json(outline)
    if (pathname === `${endpoint}/placement` && server.failing)
      return Response.json({}, { status: 502 })
    if (pathname === `${endpoint}/placement`) return Response.json({ questions: bank })
    return Response.json({}, { status: 404 })
  })
  const router = createLearnRouter(createMemoryHistory({ initialEntries: [url] }))
  const { studentStore, storageKey } = await import('./student-store')
  studentStore.update(() => {
    const state = initialLearnState()
    if (previous)
      state.courses[outline.slug] = { lessons: {}, certificates: {}, placement: previous }
    return state
  })
  router.history.replace(url)
  const query = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={query}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return { user: userEvent.setup(), saved: () => localStorage.getItem(storageKey), query, server }
}

// Чип уровня части: на экране «B1», для диктора — «Уровень B1»
const levelTag = (level: string) => (_: string, element: Element | null) =>
  element?.textContent === `Уровень ${level}` && element.children.length > 0

it(
  'строит вступление из уровней курса и частей опубликованного банка',
  async () => {
    await openTest({
      outline: {
        ...course,
        title: 'Теория музыки',
        modules: [
          { id: 'b2', title: 'Сложные темы', level: 'B2', description: '' },
          { id: 'a1', title: 'Основы', level: 'A1', description: '' },
          { id: 'practice', title: 'Практика', level: 'C2', description: '' },
        ],
      },
      bank: [
        ...questions,
        ...Array.from({ length: 12 }, (_, index): LearnPlacementBank[number] => ({
          id: `listening-${index + 1}`,
          skill: 'listening',
          level: 'B2',
          audio: 'Пример для задания со звуком.',
          prompt: 'Что прозвучало?',
          options: ['Первый вариант', 'Второй вариант', 'Третий вариант'],
          answer: 1,
        })),
      ],
    })
    const intro = within(
      // Первая отрисовка под нагрузкой полного прогона бывает дольше секунды
      await screen.findByRole('region', { name: 'Тест уровня' }, { timeout: 15_000 }),
    )
    expect(intro.getByText(/узнайте, с какого урока начать/)).toBeTruthy()
    expect(intro.getByText('12–16')).toBeTruthy()
    expect(intro.getByText('около 4–5 минут')).toBeTruthy()
    expect(intro.getByText('наушники или колонки')).toBeTruthy()
    expect(intro.getByText(/Можно без регистрации/)).toBeTruthy()
    expect(
      intro
        .getByText(/послушайте и ответьте/)
        .querySelector('svg')
        ?.getAttribute('stroke'),
    ).toBe('currentColor')
    const preview = within(intro.getByRole('figure', { name: 'Пример результата' }))
    const scale = within(preview.getByRole('list', { name: 'Шкала уровней' }))
    expect(scale.getAllByRole('listitem').map((level) => level.textContent?.split(',')[0])).toEqual(
      ['A1', 'B2'],
    )
    expect(scale.getByText('A1').closest('li')?.getAttribute('aria-current')).toBe('step')
    expect(preview.getByText('«Ваш уровень — A1» + уровень каждой части')).toBeTruthy()
  },
  cabinetTestTimeout,
)

it(
  'даёт выбрать ответ цифрой, переводит к следующей части и показывает её только после нажатия',
  async () => {
    const { user, saved } = await openTest()
    const before = saved()
    const start = await screen.findByRole('button', { name: 'Начать тест' })
    expect(start.getAttribute('aria-describedby')).toBe(screen.getByText('около 1 минуты').id)
    expect(screen.getByText('только браузер')).toBeTruthy()
    expect(screen.queryByText('наушники или колонки')).toBeNull()
    await user.click(start)
    const progress = within(screen.getByRole('list', { name: 'Части теста' }))
    const grammarProgress = progress.getByText('Грамматика').closest('li')
    expect(grammarProgress?.getAttribute('aria-current')).toBe('step')
    expect(progress.getByText('Лексика').closest('li')?.getAttribute('data-state')).toBe('ahead')
    expect(progress.queryByText('Чтение')).toBeNull()
    expect(screen.getByText(/вопрос 1 из 2/)).toBeTruthy()

    for (let index = 0; index < 2; index++) {
      expect(screen.getByRole('button', { name: 'Ответить' })).toHaveProperty('disabled', true)
      await user.keyboard('4')
      expect(screen.getByRole('radio', { name: 'has', checked: true })).toBe(document.activeElement)
      await user.click(screen.getByRole('button', { name: 'Ответить' }))
    }
    expect(grammarProgress?.getAttribute('data-state')).toBe('done')
    expect(screen.getByRole('heading', { name: 'Часть «Грамматика» завершена' })).toBe(
      document.activeElement,
    )
    expect(screen.getByText('Дальше — лексика. 2 вопроса, около 1 минуты.')).toBeTruthy()
    expect(screen.queryByRole('radio')).toBeNull()
    expect(screen.queryByText(/Уровень B1/)).toBeNull()
    expect(saved()).toBe(before)

    await user.click(screen.getByRole('button', { name: 'Начать часть 2' }))
    expect(screen.getByText(/вопрос 1 из 2/)).toBeTruthy()
    await user.keyboard('4')
    expect(screen.queryByRole('radio', { checked: true })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Не знаю' }))
    await user.click(screen.getByRole('button', { name: 'Не знаю' }))
    expect(screen.getByRole('heading', { name: 'Ваш уровень — A1' })).toBe(document.activeElement)
    const scale = within(screen.getByRole('list', { name: 'Шкала уровней' }))
    expect(scale.getByText('A1').closest('li')?.getAttribute('aria-current')).toBe('step')
    expect(screen.getByText(/Общий уровень — по более слабой части/)).toBeTruthy()
    const good = within(screen.getByRole('region', { name: 'Грамматика' }))
    const weak = within(screen.getByRole('region', { name: 'Лексика' }))
    expect(good.getByText(levelTag('B1'))).toBeTruthy()
    expect(good.getByText('Уверенно:').parentElement?.textContent).toBe('Уверенно: Present Simple')
    expect(weak.getByText(levelTag('A1'))).toBeTruthy()
    expect(weak.getByText('Эта часть слабее — начните с неё')).toBeTruthy()
    expect(weak.getByText('Путались:').parentElement?.textContent).toBe('Путались: Еда и покупки')
    expect(screen.getAllByText('Эта часть слабее — начните с неё')).toHaveLength(1)
    await user.click(screen.getByText('Разбор ответов'))
    expect(
      within(screen.getByRole('region', { name: 'Ответы по частям' }))
        .getAllByRole('heading', { level: 3 })
        .map((heading) => heading.textContent),
    ).toEqual(['Грамматика', 'Лексика'])
    expect(screen.getAllByText('Пропущено')).toHaveLength(2)
    expect(saved()).toContain('"skills":{"grammar":"B1","vocabulary":"A1"}')
    // Тест проходится целиком — две части по 8–12 ответов. Отдельно это пара секунд, но в общем
    // прогоне рядом сотни файлов, и 5 секунд по умолчанию не хватало
  },
  cabinetTestTimeout,
)

it('сбрасывает незавершённую попытку и сохраняет предыдущий результат', async () => {
  const { user, saved } = await openTest({
    outline: {
      ...course,
      modules: [{ id: 'a1', title: 'Начальный', level: 'A1', description: '' }],
    },
    previous: {
      level: 'B2',
      skills: { grammar: 'C1', vocabulary: 'B1' },
      takenAt: '2026-11-29',
    },
  })
  const before = saved()
  await user.click(await screen.findByRole('button', { name: 'Начать тест' }))
  await user.click(screen.getByRole('button', { name: 'Не знаю' }))
  await user.click(screen.getByRole('button', { name: 'Не знаю' }))
  await user.click(screen.getByRole('button', { name: 'Прервать тест' }))
  expect(saved()).toBe(before)
  expect(screen.getByRole('heading', { name: 'Тест уровня' })).toBe(document.activeElement)
  await user.click(screen.getByRole('link', { name: 'Посмотреть результат' }))
  expect(await screen.findByRole('heading', { name: 'Ваш уровень — B2' })).toBeTruthy()
  const scale = within(screen.getByRole('list', { name: 'Шкала уровней' }))
  expect(scale.getByText('B2').closest('li')?.getAttribute('aria-current')).toBe('step')
  expect(scale.getAllByRole('listitem').map((level) => level.textContent?.split(',')[0])).toEqual([
    'A1',
    'B1',
    'B2',
    'C1',
  ])
  expect(
    within(screen.getByRole('region', { name: 'Лексика' })).getByText(levelTag('B1')),
  ).toBeTruthy()
  expect(screen.queryByText('Разбор ответов')).toBeNull()
  await user.click(screen.getByRole('link', { name: 'Пройти тест ещё раз' }))
  expect(await screen.findByRole('button', { name: 'Начать тест' })).toBeTruthy()
  expect(saved()).toBe(before)
})

it(
  'сбой фонового запроса не убирает вопрос начатого теста',
  async () => {
    // По одному вопросу на часть: какой окажется на экране, не зависит от случая
    const { user, query, server } = await openTest({ bank: [grammar, vocabulary] })
    await user.click(await screen.findByRole('button', { name: 'Начать тест' }))
    const question = grammar.prompt
    await screen.findByText(question)
    server.failing = true
    await act(async () => {
      await query.invalidateQueries({ queryKey: ['learn', 'placement'] })
      // Подписчиков React Query будит отдельной задачей
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(query.getQueryState(['learn', 'placement', course.slug])?.status).toBe('error')
    expect(screen.getByText(question)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Прервать тест' })).toBeTruthy()
  },
  cabinetTestTimeout,
)
