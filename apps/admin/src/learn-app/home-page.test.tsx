// @vitest-environment happy-dom
import {
  defaultTheme,
  initialLearnState,
  type LearnCabinetHome,
  LearnCourseOutline,
  type LearnStudentState,
} from '@averra/schema'
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, createRouter, RouterProvider } from '@tanstack/react-router'
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { dayKey } from './dates'
import { studentStore } from './student-store'
import { cabinetTestTimeout } from './test-timeout'

const course = LearnCourseOutline.parse({
  slug: 'course',
  title: 'Первые шаги',
  cabinetIntro: 'Добро пожаловать в курс',
  description: 'Короткие уроки и практика.',
  modules: [
    { id: 'a1', level: 'A1', title: 'Основы', description: '' },
    { id: 'b1', level: 'B1', title: 'Практика', description: '' },
  ],
  hasPlacement: true,
  placementQuestionCount: 14,
  hasVocabulary: true,
  hasReference: true,
  referenceArticleCount: 3,
  units: [
    {
      id: 'intro',
      title: 'Основы',
      description: '',
      access: 'free',
      lessons: [
        { id: 'first', title: 'Знакомство', access: 'free' },
        { id: 'second', title: 'Практика', access: 'free' },
        { id: 'closed', title: 'Закрытый урок', access: 'locked' },
      ],
    },
  ],
})

const endpoint = '/api/learn/app/courses'
const lesson = {
  id: 'first',
  title: 'Знакомство',
  access: 'free',
  blocks: [
    {
      id: 'task',
      type: 'exercise',
      props: {
        id: 'choice',
        type: 'choice',
        prompt: 'Сколько будет 2 + 2?',
        options: ['Три', 'Четыре'],
        answer: 1,
        explanation: 'Два и ещё два — четыре.',
      },
    },
  ],
}

afterEach(() => {
  cleanup()
  studentStore.update(() => initialLearnState())
  onlineManager.setOnline(true)
  vi.unstubAllGlobals()
})

async function openHome({
  home,
  state,
  published = course,
  example = lesson,
  loadCatalog,
}: {
  home?: LearnCabinetHome
  state?: LearnStudentState
  published?: LearnCourseOutline
  example?: typeof lesson
  loadCatalog?: () => Response
} = {}) {
  const fetch = vi.fn(async (url: string | URL, init?: RequestInit) => {
    const path = new URL(url, window.location.origin).pathname
    if (path === '/api/learn/app/theme')
      return Response.json({ name: 'Школа', theme: defaultTheme, home })
    if (path === endpoint) return loadCatalog ? loadCatalog() : Response.json([published])
    if (path === `${endpoint}/course/lessons/first`) {
      expect(init?.credentials).toBe('omit')
      return Response.json(example)
    }
    return Response.json({}, { status: 404 })
  })
  vi.stubGlobal('fetch', fetch)
  const { router: cabinet } = await import('./router')
  const history = createMemoryHistory({ initialEntries: ['/learn.html/'] })
  const router = createRouter({ ...cabinet.options, history })
  studentStore.update(() => state ?? initialLearnState())
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, networkMode: 'always' } },
  })
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return { client, fetch, history, user: userEvent.setup() }
}

it('даёт гостю ответить в общем плеере без XP, попыток и записей прогресса', {
  timeout: cabinetTestTimeout,
}, async () => {
  const { user, fetch, history } = await openHome()
  const main = within(await screen.findByRole('main'))
  expect(await main.findByRole('heading', { level: 1, name: 'Первые шаги A1–B1' })).toBeTruthy()
  const facts = within(main.getByRole('list', { name: 'Коротко о курсе' }))
  expect(facts.getByText('3 урока')).toBeTruthy()
  expect(facts.getByText('2 урока бесплатно')).toBeTruthy()
  expect(facts.getByText('Без регистрации')).toBeTruthy()
  expect(main.getByRole('link', { name: 'Сразу к урокам' }).getAttribute('href')).toBe(
    '/learn.html/courses/course/lessons/first',
  )
  expect(main.getByRole('link', { name: 'Узнать свой уровень' }).getAttribute('href')).toBe(
    '/learn.html/courses/course/test',
  )
  const contents = within(main.getByRole('region', { name: 'Содержание' }))
  expect(contents.getByText('14 вопросов в наборе')).toBeTruthy()
  expect(contents.getByText('3 статьи')).toBeTruthy()

  const example = within(main.getByRole('figure'))
  expect(example.getByText('Сколько будет 2 + 2?')).toBeTruthy()
  expect(example.queryByText('Верно', { exact: true })).toBeNull()
  const before = studentStore.getSnapshot()
  await user.click(example.getByRole('radio', { name: 'Четыре' }))
  await user.click(example.getByRole('button', { name: 'Проверить' }))
  expect(example.getByRole('status').textContent).toContain('Верно')
  expect(example.getByText('Верно', { exact: true })).toBeTruthy()
  expect(studentStore.getSnapshot()).toBe(before)
  expect(fetch.mock.calls.every(([, init]) => init?.method === 'GET' || !init?.method)).toBe(true)
  expect(
    fetch.mock.calls
      .filter(([url]) => String(url).includes('/lessons/'))
      .map(([url]) => new URL(url).pathname),
  ).toEqual([`${endpoint}/course/lessons/first`])

  const nav = within(screen.getByRole('navigation', { name: 'Кабинет ученика' }))
  expect(nav.getByRole('link', { name: 'Главная' }).getAttribute('aria-current')).toBe('page')
  await user.click(nav.getByRole('link', { name: 'Курсы' }))
  expect(await screen.findByRole('heading', { level: 1, name: 'Мои курсы' })).toBeTruthy()
  expect(history.location.pathname).toMatch(/^\/learn\.html\/courses\/?$/)
})

it('в строгом виде оставляет текст заголовка и показывает пояснение неверного ответа', {
  timeout: cabinetTestTimeout,
}, async () => {
  const { user } = await openHome({
    home: { style: 'plain', note: 'Подпись', title: 'Курс *с нуля* <b>с практикой</b>' },
  })
  const title = await screen.findByRole('heading', {
    level: 1,
    name: 'Курс с нуля <b>с практикой</b>',
  })
  expect(title.closest('[data-home-style]')?.getAttribute('data-home-style')).toBe('plain')
  expect(title.querySelector('mark, b')).toBeNull()
  expect(screen.queryByText('Подпись')).toBeNull()
  const example = within(screen.getByRole('figure'))
  await user.click(example.getByRole('radio', { name: 'Три' }))
  await user.click(example.getByRole('button', { name: 'Проверить' }))
  expect(example.getByText('Неверно.', { exact: true })).toBeTruthy()
  expect(example.getByText('Два и ещё два — четыре.')).toBeTruthy()
})

it('без подходящего упражнения скрывает карточку и оставляет доступный урок', {
  timeout: cabinetTestTimeout,
}, async () => {
  await openHome({
    published: { ...course, hasVocabulary: false, hasPlacement: false, hasReference: false },
    example: { ...lesson, blocks: [] },
  })
  expect(await screen.findByRole('link', { name: 'Сразу к урокам' })).toBeTruthy()
  expect(screen.queryByRole('figure')).toBeNull()
  expect(screen.queryByRole('link', { name: 'Узнать свой уровень' })).toBeNull()
  const contents = within(screen.getByRole('region', { name: 'Содержание' }))
  expect(contents.queryByRole('link', { name: /словарь|справочник|тест/i })).toBeNull()
})

it('при закрытой программе ведёт к курсу без обещания бесплатного урока', {
  timeout: cabinetTestTimeout,
}, async () => {
  const { fetch } = await openHome({
    published: {
      ...course,
      units: course.units.map((unit) => ({
        ...unit,
        lessons: unit.lessons.map((lesson) => ({ ...lesson, access: 'locked' })),
      })),
    },
  })
  const start = await screen.findByRole('link', { name: 'Сразу к урокам' })
  expect(start.getAttribute('href')).toBe('/learn.html/courses/course')
  expect(screen.queryByText('Без регистрации')).toBeNull()
  expect(screen.queryByRole('figure')).toBeNull()
  expect(fetch.mock.calls.some(([url]) => String(url).includes('/lessons/'))).toBe(false)
})

it('приветствует ученика, показывает урок, цель и фактический прогресс в содержании', {
  timeout: cabinetTestTimeout,
}, async () => {
  const today = dayKey()
  const state: LearnStudentState = {
    ...initialLearnState(),
    name: 'Анна',
    xp: 31,
    dailyGoal: 50,
    activity: { [today]: 31 },
    streak: { current: 4, best: 4, lastDay: today },
    courses: {
      course: {
        lessons: { first: { score: 1, completedAt: today } },
        placement: { level: 'A1', skills: {}, takenAt: today },
        certificates: {},
      },
    },
    vocab: {
      light: {
        word: 'свет',
        translation: 'light',
        due: today,
        addedAt: today,
        ef: 2.5,
        interval: 0,
        reps: 0,
        lapses: 0,
      },
    },
    achievements: { 'first-lesson': today },
  }
  const { fetch } = await openHome({ state })
  expect(await screen.findByRole('heading', { level: 1, name: 'Продолжим с урока 2' })).toBeTruthy()
  expect(screen.getByText('С возвращением, Анна!')).toBeTruthy()
  expect(screen.getByText(/Уровень по тесту/).querySelector('strong')?.textContent).toBe('A1')
  expect(screen.getByRole('link', { name: 'Продолжить урок' }).getAttribute('href')).toBe(
    '/learn.html/courses/course/lessons/second',
  )
  const todayCard = within(screen.getByRole('region', { name: 'Сегодня' }))
  expect(todayCard.getByRole('img', { name: 'Опыт за сегодня: 31 из 50 XP' })).toBeTruthy()
  expect(todayCard.getByText('4 дня подряд')).toBeTruthy()
  expect(todayCard.getByText('1 слово к повтору')).toBeTruthy()
  expect(todayCard.getByRole('link', { name: 'Повторить слова' }).getAttribute('href')).toBe(
    '/learn.html/vocab',
  )
  const contents = within(screen.getByRole('region', { name: 'Содержание' }))
  expect(contents.getByText('1 из 3 уроков')).toBeTruthy()
  expect(contents.getByText('1 слово · 1 к повтору')).toBeTruthy()
  expect(contents.getByText('1 из 9 достижений')).toBeTruthy()
  expect(contents.getByText('3 статьи')).toBeTruthy()
  expect(screen.queryByRole('figure')).toBeNull()
  expect(fetch.mock.calls.some(([url]) => String(url).includes('/lessons/'))).toBe(false)
})

it('без кеша остаётся на скелетоне офлайн и загружает главную при подключении', {
  timeout: cabinetTestTimeout,
}, async () => {
  onlineManager.setOnline(false)
  const loadCatalog = vi.fn(() => {
    if (!onlineManager.isOnline()) throw new TypeError('Нет сети')
    return Response.json([course])
  })
  const { client } = await openHome({ loadCatalog })
  expect((await screen.findByRole('status', { busy: true })).textContent).toBe('Загружаем главную')
  await waitFor(() => expect(client.getQueryState(['learn', 'courses'])?.status).toBe('error'))
  expect(loadCatalog).toHaveBeenCalledOnce()
  expect(screen.queryByText('Материалы не загрузились')).toBeNull()
  await act(async () => onlineManager.setOnline(true))
  expect(await screen.findByRole('heading', { level: 1, name: 'Первые шаги A1–B1' })).toBeTruthy()
})
