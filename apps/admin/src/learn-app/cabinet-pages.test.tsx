// @vitest-environment happy-dom
import { defaultTheme, initialLearnState, LearnCourseOutline } from '@averra/schema'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from '@tanstack/react-router'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { cabinetTestTimeout } from './test-timeout'

const photo = LearnCourseOutline.parse({
  slug: 'photo',
  title: 'Мобильная фотография',
  description: 'Композиция и работа со светом.',
  hasPlacement: false,
  hasVocabulary: false,
  modules: [
    { id: 'basics', title: 'Основы', description: 'Настройки камеры телефона.' },
    { id: 'practice', title: 'Практика', description: 'Съёмка в вечернем городе.' },
  ],
  units: [
    {
      id: 'camera',
      title: 'Камера телефона',
      description: '',
      moduleId: 'basics',
      access: 'free',
      lessons: [{ id: 'focus', title: 'Экспозиция и фокус', access: 'free' }],
    },
  ],
})

const focusLesson = {
  id: 'focus',
  title: 'Экспозиция и фокус',
  access: 'free',
  blocks: [
    {
      id: 'theory',
      type: 'theory',
      props: { text: 'Коснись объекта на экране, чтобы навести фокус.' },
    },
    {
      id: 'choice',
      type: 'exercise',
      props: {
        id: 'focus-choice',
        type: 'choice',
        prompt: 'Как навести фокус?',
        options: ['Коснуться объекта на экране', 'Включить вспышку'],
        answer: 0,
      },
    },
  ],
}

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

async function openCabinet(course: LearnCourseOutline) {
  const catalog = '/api/learn/app/courses'
  const endpoint = `${catalog}/${course.slug}`
  vi.stubGlobal('fetch', async (input: string | URL) => {
    const pathname = new URL(input, window.location.origin).pathname
    if (pathname === '/api/learn/app/theme')
      return Response.json({ name: 'Школа', theme: defaultTheme })
    if (pathname === catalog) return Response.json([course])
    if (pathname === endpoint) return Response.json(course)
    if (pathname === `${endpoint}/lessons/focus`) return Response.json(focusLesson)
    return Response.json({}, { status: 404 })
  })
  const url = '/learn.html'
  window.history.replaceState(null, '', url)
  const { router } = await import('./router')
  const { studentStore } = await import('./student-store')
  studentStore.update(() => initialLearnState())
  router.history.replace(url)
  const query = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={query}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return userEvent.setup()
}

it('показывает названия и задания опубликованного курса без словаря и теста', {
  timeout: cabinetTestTimeout,
}, async () => {
  const user = await openCabinet(photo)
  expect(await screen.findByRole('heading', { level: 1, name: 'Мои курсы' })).toBeTruthy()
  expect(await screen.findByRole('article', { name: photo.title })).toBeTruthy()
  expect(screen.getByRole('link', { name: 'Начать первый урок' }).getAttribute('href')).toBe(
    '/learn.html/courses/photo/lessons/focus',
  )
  expect(screen.queryByRole('link', { name: /словарь/i })).toBeNull()
  expect(screen.queryByRole('region', { name: 'Не уверены в уровне?' })).toBeNull()

  await user.click(screen.getByRole('link', { name: `Открыть курс: ${photo.title}` }))
  const modules = within(await screen.findByRole('tablist', { name: 'Модули' }))
  expect(modules.getByRole('tab', { name: 'Основы 0 из 1', selected: true })).toBeTruthy()
  await user.click(modules.getByRole('tab', { name: 'Практика 0 из 0' }))
  expect(screen.getByRole('heading', { name: 'Практика' })).toBeTruthy()
  expect(screen.queryByRole('link', { name: 'Тест уровня' })).toBeNull()

  await user.click(screen.getByRole('link', { name: 'Начать курс' }))
  expect(await screen.findByRole('heading', { name: focusLesson.title })).toBeTruthy()
  const exercises = within(screen.getByRole('region', { name: 'Упражнения' }))
  expect(exercises.getByText('Как навести фокус?')).toBeTruthy()
  expect(exercises.getByRole('radio', { name: 'Коснуться объекта на экране' })).toBeTruthy()
  const disclosure = screen.getByText('В уроке · Правило').closest('details')
  if (!disclosure) throw new Error('Мобильное оглавление урока не найдено')
  expect(within(disclosure).getByText('1 из 2')).toBeTruthy()
  const href = within(disclosure).getByText('Упражнения · 0/1').getAttribute('href')
  expect(href).toBe(`#${screen.getByRole('region', { name: 'Упражнения' }).id}`)
  expect(within(disclosure).queryByText(/Слова урока/)).toBeNull()

  await user.click(screen.getByRole('link', { name: 'Прогресс' }))
  expect(await screen.findByText(/XP — очки за занятия/)).toBeTruthy()
  expect(screen.queryByText(/тест уровня|повтор карточки|слов в словаре/i)).toBeNull()
})

it('объясняет пустой словарь и показывает неделю с границей месяца и правилами XP', {
  timeout: cabinetTestTimeout,
}, async () => {
  vi.setSystemTime(new Date(2026, 11, 2, 12))
  const english = LearnCourseOutline.parse({
    slug: 'english',
    title: 'Английский',
    description: '',
    hasVocabulary: true,
    hasPlacement: true,
    units: [],
  })
  const user = await openCabinet(english)
  const nav = within(await screen.findByRole('navigation', { name: 'Кабинет ученика' }))
  await user.click(await nav.findByRole('link', { name: 'Словарь' }))
  expect(await screen.findByText(/Слова появятся здесь после завершения уроков/)).toBeTruthy()
  expect(screen.getByRole('link', { name: 'К урокам' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Повторить слова' })).toBeNull()

  await user.click(screen.getByRole('link', { name: 'Прогресс' }))
  const week = within(await screen.findByRole('list', { name: 'Опыт по дням, XP' }))
  expect(week.getAllByRole('listitem')).toHaveLength(7)
  expect(week.getByRole('listitem', { name: /четверг, 26 ноября/ })).toBeTruthy()
  expect(
    week.getByRole('listitem', { name: /вторник, 1 декабря/ }).hasAttribute('data-month-start'),
  ).toBe(true)
  expect(
    week.getByRole('listitem', { name: /среда, 2 декабря/ }).getAttribute('aria-current'),
  ).toBe('date')
  const rules = await screen.findByText(/XP — очки за занятия/)
  expect(rules.textContent).toContain('первое завершение урока — 10, за повторное — 5')
  expect(rules.textContent).toContain('за каждый верный ответ — 2, за результат 100% — ещё 5')
  expect(rules.textContent).toContain('За тест уровня — 20. За повтор карточки — 1.')
})
