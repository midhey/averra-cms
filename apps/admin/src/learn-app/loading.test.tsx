// @vitest-environment happy-dom
import { defaultTheme, type LearnCabinetTheme, type LearnCourseOutline } from '@averra/schema'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { act, cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { createLearnRouter } from './router'
import { cabinetTestTimeout } from './test-timeout'
import { refreshLearnCabinet } from './worker-update'

vi.mock('./worker-update', () => ({ refreshLearnCabinet: vi.fn(async () => {}) }))

afterEach(() => {
  cleanup()
  delete window.__averraLearnTheme
  document.getElementById('learn-site-theme')?.remove()
  document.querySelector('meta[name="theme-color"]')?.remove()
  vi.unstubAllGlobals()
})

// Тест поднимает весь роутер кабинета: под полной нагрузкой check ему мало 5 секунд
it(
  'сразу рисует оформление сайта, ждёт главную со скелетоном и предлагает обновление при несовместимом ответе',
  async () => {
    const theme = {
      ...defaultTheme,
      browserColor: 'accent',
      colors: { ...defaultTheme.colors, accent: '#224c3a' },
    } as const
    const site = {
      theme,
      name: 'Языковая школа',
      brand: { text: 'Первый урок', mark: 'П', logoUrl: null },
    } satisfies LearnCabinetTheme
    window.__averraLearnTheme = site
    const meta = document.createElement('meta')
    meta.name = 'theme-color'
    document.head.append(meta)
    const siteResponse = Promise.withResolvers<Response>()
    const coursesResponse = Promise.withResolvers<Response>()
    const courseResponse = Promise.withResolvers<Response>()
    const lessonResponse = Promise.withResolvers<Response>()
    const course = {
      slug: 'practice',
      title: 'Практика',
      description: '',
      modules: [],
      exerciseSets: ['basic'],
      hasPlacement: false,
      units: [
        {
          id: 'first',
          title: 'Начало',
          description: '',
          access: 'free',
          lessons: [{ id: 'intro', title: 'Первое задание', access: 'free' }],
        },
      ],
    } satisfies LearnCourseOutline
    const api = '/api/learn/app'
    const requests = new Map([
      [`${api}/theme`, siteResponse],
      [`${api}/courses`, coursesResponse],
      [`${api}/courses/practice`, courseResponse],
      [`${api}/courses/practice/lessons/intro`, lessonResponse],
    ])
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL) => {
        const path = new URL(url, window.location.origin).pathname
        const response = requests.get(path)
        return response ? (await response.promise).clone() : Response.json({}, { status: 404 })
      }),
    )
    const router = createLearnRouter(createMemoryHistory({ initialEntries: ['/learn.html'] }))
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )

    const [header] = await screen.findAllByRole('banner')
    if (!header) throw new Error('Шапка кабинета не найдена')
    expect(within(header).getByRole('link', { name: 'Первый урок' })).toBeTruthy()
    const style = document.getElementById('learn-site-theme')?.textContent
    expect(style).toContain(`--color-accent:${theme.colors.accent}`)
    expect(style).not.toContain(defaultTheme.colors.accent)
    expect(meta.content).toBe(theme.colors.accent)
    expect(document.title).toBe('Главная — Языковая школа')
    const loading = screen.getByRole('status', { busy: true })
    expect(loading.textContent).toBe('Загружаем главную')
    expect(loading.querySelector('[aria-hidden]')).toBeTruthy()
    expect(screen.queryByText('Загружаем материалы…')).toBeNull()

    await act(async () => {
      siteResponse.resolve(Response.json(site))
      coursesResponse.resolve(Response.json([course]))
    })
    await userEvent.click(
      within(screen.getByRole('navigation', { name: 'Кабинет ученика' })).getByRole('link', {
        name: 'Курсы',
      }),
    )
    await userEvent.click(await screen.findByRole('link', { name: 'Открыть курс: Практика' }))
    expect((await screen.findByRole('status', { busy: true })).textContent).toBe(
      'Загружаем программу курса',
    )
    await act(async () => courseResponse.resolve(Response.json(course)))
    await userEvent.click(await screen.findByRole('link', { name: /^Первое задание/ }))
    expect((await screen.findByRole('status', { busy: true })).textContent).toBe('Загружаем урок')
    await act(async () => lessonResponse.resolve(Response.json({ lesson: {} })))

    const refresh = await screen.findByRole('button', { name: 'Обновить кабинет' })
    expect(screen.queryByRole('status', { busy: true })).toBeNull()
    await userEvent.click(refresh)
    expect(refreshLearnCabinet).toHaveBeenCalledOnce()
  },
  cabinetTestTimeout,
)
