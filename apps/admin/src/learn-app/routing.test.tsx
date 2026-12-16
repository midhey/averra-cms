// @vitest-environment happy-dom
import { defaultTheme, type LearnCourseOutline } from '@averra/schema'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from '@tanstack/react-router'
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { levelLabel } from './CatalogPage'
import { createLearnRouter } from './router'

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.unstubAllGlobals()
})

it('показывает прогресс и доступы, переключает уровни с клавиатуры и открывает прямой адрес', async () => {
  const endpoint = '/api/learn/app/courses'
  let salesEnabled = false
  let offerUrl: string | null = null
  let testPayment = true
  let multipleOffers = false
  const course: LearnCourseOutline = {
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
    hasVocabulary: true,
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
  }
  const conversation = {
    ...course,
    slug: 'practice',
    title: 'Разговорный курс',
    cabinetIntro: 'Приветствие другого курса',
    hasPlacement: false,
    hasVocabulary: false,
  }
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
    // Список старого формата может вернуть курс без сохранённого в нём оглавления.
    if (path === endpoint) return Response.json([course, { ...conversation, units: undefined }])
    if (path === `${endpoint}/english`) return Response.json(course)
    if (path === `${endpoint}/practice`)
      return Response.json({ ...conversation, units: course.units.slice(1) })
    if (path === `${endpoint}/english/products` || path === `${endpoint}/practice/products`)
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
          ...(multipleOffers
            ? [
                {
                  id: '00000000-0000-4000-8000-000000000002',
                  title: 'Весь курс навсегда',
                  priceKopecks: 349000,
                  durationDays: null,
                  moduleId: null,
                  unitKey: null,
                  unit: null,
                  course: course.title,
                  module: null,
                },
              ]
            : []),
        ],
      })
    return Response.json({}, { status: 404 })
  })
  vi.stubGlobal('fetch', fetch)
  window.history.replaceState(null, '', '/learn.html/courses')
  // Роутер — после replaceState: браузерная история берёт адрес при создании
  const router = createLearnRouter()
  const { studentStore } = await import('./student-store')
  const query = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const user = userEvent.setup()
  render(
    <QueryClientProvider client={query}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )

  const courseLink = await screen.findByRole(
    'link',
    { name: 'Открыть курс: Английский' },
    // Ждём ответа на запросы темы и каталога; страницы кабинета уже загружены статическим импортом
    { timeout: 3_000 },
  )
  expect(screen.getByRole('heading', { name: 'Курсы', level: 1 })).toBeTruthy()
  expect(screen.getByRole('heading', { name: 'Все курсы' })).toBeTruthy()
  expect(screen.getByText('Уроки для самостоятельной практики')).toBeTruthy()
  expect(screen.queryByText('Приветствие другого курса')).toBeNull()
  expect(screen.queryByRole('link', { name: 'Продолжить урок' })).toBeNull()
  const header = screen.getByRole('navigation', { name: 'Кабинет ученика' }).closest('header')
  if (!header) throw new Error('Шапка кабинета не найдена')
  expect(await within(header).findByRole('link', { name: 'Школа' })).toBeTruthy()
  expect(document.title).toBe('Курсы — Языковая школа')
  expect(document.body.textContent).not.toContain('Averra Learn')
  const englishCard = within(screen.getByRole('article', { name: 'Английский' }))
  expect(englishCard.getByText(/A1–A2/)).toBeTruthy()
  expect(levelLabel(['A1', 'A2', 'B1', 'C2'])).toBe('A1–C2')
  expect(englishCard.getByText('3 бесплатно')).toBeTruthy()
  expect(englishCard.getAllByRole('link')).toEqual([courseLink])
  const placement = within(screen.getByRole('region', { name: 'Не уверены в уровне?' }))
  expect(placement.getByRole('link', { name: 'Пройти тест' }).getAttribute('href')).toBe(
    '/learn.html/courses/english/test',
  )
  const conversationCard = within(screen.getByRole('article', { name: 'Разговорный курс' }))
  expect(await conversationCard.findByText('Доступ закрыт')).toBeTruthy()
  expect(conversationCard.getAllByRole('link')).toHaveLength(1)
  expect(
    conversationCard
      .getByRole('link', { name: 'Программа курса: Разговорный курс' })
      .getAttribute('href'),
  ).toBe('/learn.html/courses/practice')
  expect(screen.getByRole('link', { name: /Записаться на занятие/ }).getAttribute('href')).toBe(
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
  expect(englishCard.getByText(/^Идёт · \d+%$/)).toBeTruthy()
  const nav = within(screen.getByRole('navigation', { name: 'Кабинет ученика' }))
  await user.click(nav.getByRole('link', { name: 'Главная' }))
  const resume = within(await screen.findByRole('region', { name: 'Практика' }))
  expect(resume.getByText('Снова за тетрадь')).toBeTruthy()
  expect(resume.getByRole('link', { name: 'Продолжить урок' }).getAttribute('href')).toBe(
    '/learn.html/courses/english/lessons/practice',
  )
  const meter = resume.getByRole('progressbar', { name: 'Пройдено уроков курса' })
  expect(meter.getAttribute('value')).toBe('1')
  expect(meter.getAttribute('max')).toBe('4')
  const nearby = within(resume.getByRole('list', { name: 'Соседние уроки' })).getAllByRole(
    'listitem',
  )
  expect(nearby).toHaveLength(4)
  expect(nearby[0]?.textContent).toContain('Знакомство — пройден')
  expect(nearby[1]?.textContent).toContain('Практика')
  expect(nearby[1]?.getAttribute('aria-current')).toBe('step')
  expect(nearby[2]?.textContent).toContain('Повторение')
  expect(nearby[3]?.textContent).toMatch(/Диалог.*Закрыт/)
  await user.click(nav.getByRole('link', { name: 'Курсы' }))
  await user.click(await screen.findByRole('link', { name: 'Продолжить: Английский' }))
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
  expect(screen.getByRole('heading', { name: 'A2 — Элементарный уровень' })).toBeTruthy()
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
  expect(await screen.findByRole('heading', { name: 'Диалог' })).toBeTruthy()
  const testNotice = 'Тестовый режим оплаты: деньги не спишутся'
  expect(screen.getByText(testNotice)).toBeTruthy()
  expect(screen.getByRole('link', { name: 'условия оферты' }).getAttribute('href')).toBe(offerUrl)
  expect(screen.queryByRole('radio')).toBeNull()
  const priceCard = within(screen.getByRole('region', { name: 'Разговоры на месяц' }))
  const scope = priceCard.getByRole('list', { name: 'Что входит' })
  expect(scope.textContent).toContain('Уровень A1 · 1 урок')
  expect(scope.textContent).toContain('Доступ на 30 дней')
  expect(
    scope.compareDocumentPosition(priceCard.getByText('Цена')) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy()
  expect(
    scope.compareDocumentPosition(screen.getByRole('link', { name: 'Войти, чтобы оплатить' })) &
      Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy()
  await user.click(priceCard.getByText('Юниты в доступе'))
  expect(priceCard.getByText('Разговоры · 1 урок')).toBeTruthy()
  testPayment = false
  multipleOffers = true
  await act(async () => {
    await query.invalidateQueries({ queryKey: ['learn', 'products'] })
  })
  await waitFor(() => expect(screen.queryByText(testNotice)).toBeNull())
  await user.click(screen.getByRole('radio', { name: /Весь курс навсегда/ }))
  const full = within(screen.getByRole('region', { name: 'Весь курс навсегда' }))
  expect(full.getByText('Уровень A1 · 4 урока')).toBeTruthy()
  expect(full.getByText('Бессрочный доступ')).toBeTruthy()

  await act(async () => {
    router.history.push('/learn.html/courses/english')
  })
  expect(await screen.findByRole('link', { name: /Диалог.*закрыт/ })).toBeTruthy()
  expect(screen.getByRole('link', { name: 'Выбрать доступ' })).toBeTruthy()

  act(() =>
    studentStore.update((state) => ({
      ...state,
      courses: {
        english: {
          lessons: Object.fromEntries(
            course.units
              .flatMap(({ lessons }) => lessons)
              .map(({ id }) => [id, { completedAt: '2026-11-30', score: 1 }]),
          ),
          certificates: {},
          placement: null,
        },
      },
    })),
  )
  await user.click(
    within(screen.getByRole('navigation', { name: 'Кабинет ученика' })).getByRole('link', {
      name: 'Курсы',
    }),
  )
  const finished = within(await screen.findByRole('article', { name: 'Английский' }))
  expect(finished.getByText('Пройден ✓')).toBeTruthy()
  expect(screen.queryByRole('link', { name: /Продолжить урок|Начать первый урок/ })).toBeNull()
  const paid = within(screen.getByRole('article', { name: 'Разговорный курс' }))
  expect(await paid.findByText('от 1 490 ₽')).toBeTruthy()
})
