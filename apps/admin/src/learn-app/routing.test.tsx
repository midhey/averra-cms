// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from '@tanstack/react-router'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

// Экраны кабинета грузятся лениво: под нагрузкой полного прогона первый импорт дольше 5 с
it('в dev открывает вложенный адрес кабинета и запрашивает материалы без cookie', {
  timeout: 20_000,
}, async () => {
  const endpoint = '/api/learn/app/courses'
  const course = {
    slug: 'english',
    title: 'Английский',
    description: '',
    modules: [],
    hasPlacement: false,
  }
  const fetch = vi.fn(async (url: string | URL, init?: RequestInit) => {
    expect(init?.credentials).toBe('omit')
    const path = new URL(url, window.location.origin).pathname
    if (path === endpoint) return Response.json([course])
    if (path === `${endpoint}/english`) {
      return Response.json({
        ...course,
        units: [
          {
            id: 'first',
            title: 'Начало',
            description: '',
            lessons: [{ id: 'intro', title: 'Знакомство', access: 'locked' }],
          },
        ],
      })
    }
    return Response.json({}, { status: 404 })
  })
  vi.stubGlobal('fetch', fetch)
  window.history.replaceState(null, '', '/learn.html')
  const { router } = await import('./router')
  const query = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const user = userEvent.setup()
  render(
    <QueryClientProvider client={query}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )

  await user.click(await screen.findByRole('link', { name: 'Английский' }))
  await user.click(await screen.findByRole('link', { name: 'Знакомство Закрыт' }))
  expect(await screen.findByText('Урок откроется, когда преподаватель даст доступ.')).toBeTruthy()
  expect(window.location.pathname).toBe('/learn.html/courses/english/lessons/intro')
  expect(fetch.mock.calls.some(([url]) => String(url).includes('/lessons/'))).toBe(false)
})
