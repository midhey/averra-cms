// @vitest-environment happy-dom
import { defaultTheme, type LearnCourseOutline } from '@averra/schema'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from '@tanstack/react-router'
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.unstubAllGlobals()
})

it('показывает прогресс и доступы, переключает уровни с клавиатуры и открывает прямой адрес', {
  timeout: 20_000,
}, async () => {
  const endpoint = '/api/learn/app/courses'
  let salesEnabled = false
  let offerUrl: string | null = null
  let testPayment = true
  const course = {
    slug: 'english',
    title: 'Английский',
    description: 'Практика английского',
    exerciseSets: ['basic'],
    cabinetIntro: 'Уроки для самостоятельной практики',
    cabinetResume: 'Снова за тетрадь',
    tutorFormPath: '/zapis/#forma',
    modules: [
      { id: 'a1', level: 'A1', title: 'Начальный уровень', description: 'Начало обучения' },
      { id: 'a2', level: 'A2', title: 'Элементарный уровень', description: '' },
    ],
    hasPlacement: true,
    units: [
      {
        id: 'first',
        title: 'Начало',
        description: '',
        moduleId: 'a1',
        access: 'free',
        lessons: [
          { id: 'intro', title: 'Знакомство', access: 'free' },
          { id: 'practice', title: 'Практика', access: 'free' },
          { id: 'review', title: 'Повторение', access: 'free' },
        ],
      },
      {
        id: 'second',
        title: 'Разговоры',
        description: '',
        moduleId: 'a1',
        access: 'locked',
        lessons: [{ id: 'closed', title: 'Диалог', access: 'locked' }],
      },
    ],
  } satisfies LearnCourseOutline
  const fetch = vi.fn(async (url: string | URL, init?: RequestInit) => {
    expect(init?.credentials).toBe('omit')
    const path = new URL(url, window.location.origin).pathname
    if (path === '/api/learn/app/theme') {
      return Response.json({
        name: 'Языковая школа',
        brand: { text: 'Школа', mark: 'Я', logoUrl: null },
        siteUrl: 'https://example.test',
        theme: defaultTheme,
        salesEnabled,
      })
    }
    if (path === endpoint) {
      return Response.json([
        course,
        {
          ...course,
          slug: 'practice',
          title: 'Разговорный курс',
          hasPlacement: false,
          units: course.units.slice(1),
        },
      ])
    }
    if (path === `${endpoint}/english`) return Response.json(course)
    if (path === `${endpoint}/english/products`)
      return Response.json({
        offerUrl,
        test: testPayment,
        items: [
          {
            id: '00000000-0000-4000-8000-000000000001',
            title: 'Разговоры на месяц',
            priceKopecks: 149000,
            durationDays: 30,
            moduleId: null,
            unitKey: 'second',
            unit: 'Разговоры',
            course: course.title,
            module: null,
          },
        ],
      })
    if (path === `${endpoint}/english/lessons/intro`) {
      return Response.json({ id: 'intro', title: 'Знакомство', access: 'free', blocks: [] })
    }
    return Response.json({}, { status: 404 })
  })
  vi.stubGlobal('fetch', fetch)
  window.history.replaceState(null, '', '/learn.html')
  const { router } = await import('./router')
  const { studentStore } = await import('./student-store')
  const query = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const user = userEvent.setup()
  render(
    <QueryClientProvider client={query}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )

  const courseLink = await screen.findByRole('link', { name: 'Открыть курс: Английский' })
  expect(screen.queryByRole('heading', { name: /^Продолжим/ })).toBeNull()
  expect(screen.getByText('Есть бесплатные уроки')).toBeTruthy()
  expect(screen.getByText('По доступу')).toBeTruthy()
  expect(await screen.findByRole('link', { name: 'Школа' })).toBeTruthy()
  expect(document.title).toBe('Курсы — Языковая школа')
  expect(document.body.textContent).not.toContain('Averra Learn')
  expect(screen.getByText('Уроки для самостоятельной практики')).toBeTruthy()
  expect(screen.getByRole('link', { name: /Занятия с преподавателем/ }).getAttribute('href')).toBe(
    'https://example.test/zapis/#forma',
  )
  act(() =>
    studentStore.update((state) => ({
      ...state,
      courses: {
        english: {
          lessons: { intro: { completedAt: '2026-11-30', score: 1 } },
          certificates: {},
          placement: null,
        },
      },
    })),
  )
  expect(await screen.findByRole('heading', { name: 'Продолжим: Практика' })).toBeTruthy()
  expect(screen.getByText('Снова за тетрадь')).toBeTruthy()
  expect(screen.getByRole('progressbar', { name: 'Пройдено в юните' }).getAttribute('value')).toBe(
    '1',
  )

  await user.click(courseLink)
  expect(
    within(screen.getByRole('navigation', { name: 'Кабинет ученика' }))
      .getByRole('link', { name: 'Курсы' })
      .getAttribute('aria-current'),
  ).toBe('location')
  expect(await screen.findByRole('link', { name: /^Знакомство.*Пройден.*100%/ })).toBeTruthy()
  expect(screen.getByRole('link', { name: /^Практика.*Следующий/ })).toBeTruthy()
  expect(screen.getByRole('link', { name: /^Повторение.*Не начат/ })).toBeTruthy()
  const closed = within(screen.getByRole('article', { name: 'Разговоры' }))
  expect(closed.getByText('Диалог')).toBeTruthy()
  expect(closed.getByText('Откроется, когда преподаватель даст доступ')).toBeTruthy()
  expect(closed.queryByRole('link', { name: 'Диалог' })).toBeNull()

  screen.getByRole('tab', { name: /^A1/ }).focus()
  await user.keyboard('{ArrowRight}')
  expect(screen.getByRole('tab', { name: /^A2/, selected: true })).toBe(document.activeElement)
  expect(screen.getByRole('heading', { name: 'Элементарный уровень' })).toBeTruthy()
  expect(window.location.pathname).toMatch(/^\/learn\.html\/courses\/english\/?$/)

  await act(async () => {
    router.history.push('/learn.html/courses/english/lessons/closed')
  })
  expect(await screen.findByText('Урок откроется, когда преподаватель даст доступ.')).toBeTruthy()
  expect(window.location.pathname).toBe('/learn.html/courses/english/lessons/closed')
  expect(fetch.mock.calls.some(([url]) => String(url).endsWith('/lessons/closed'))).toBe(false)
  expect(fetch.mock.calls.some(([url]) => String(url).endsWith('/products'))).toBe(false)

  salesEnabled = true
  await act(async () => {
    await query.invalidateQueries({ queryKey: ['learn', 'theme'] })
  })
  expect(screen.queryByRole('link', { name: 'Войти, чтобы оплатить' })).toBeNull()
  offerUrl = 'https://example.test/oferta/'
  await act(async () => {
    await query.invalidateQueries({ queryKey: ['learn', 'products'] })
  })
  expect(await screen.findByRole('heading', { name: 'Открыть доступ' })).toBeTruthy()
  const testNotice = 'Тестовый режим оплаты: деньги не спишутся'
  expect(screen.getByText(testNotice)).toBeTruthy()
  expect(screen.getByRole('link', { name: 'условия оферты' }).getAttribute('href')).toBe(offerUrl)
  expect(screen.getByRole('radio', { name: /Разговоры на месяц.*1 месяц/ })).toBeTruthy()
  testPayment = false
  await act(async () => {
    await query.invalidateQueries({ queryKey: ['learn', 'products'] })
  })
  await waitFor(() => expect(screen.queryByText(testNotice)).toBeNull())

  await act(async () => {
    router.history.push('/learn.html/courses/english')
  })
  expect(await screen.findByRole('link', { name: /Диалог.*· Закрыт/ })).toBeTruthy()
})
