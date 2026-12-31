// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider, QueryObserver } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { MailData } from '../mail/mail-format'
import { meQuery, queryKeys, switchSiteRole } from '../queries'
import { Outbox } from './MailScreen'

const failed = (id: string, recipient: string) => ({
  id,
  recipient,
  template: 'password-reset',
  status: 'failed',
  attempts: 5,
  nextAttemptAt: '2026-12-01T10:00:00.000Z',
  lastError: 'SMTP не ответил',
  sentAt: null,
  createdAt: '2026-12-01T09:00:00.000Z',
  canRetry: true,
})

beforeEach(() => {
  // Широкий экран: очередь таблицей
  vi.stubGlobal('matchMedia', (query: string) => ({
    media: query,
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function mount(initial: ReturnType<typeof failed>[]) {
  let mails = initial
  let release: () => void = () => {}
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string | URL, init?: RequestInit) => {
      const path = new URL(String(input), window.location.origin).pathname
      if (path === '/api/mail/outbox') return Response.json(mails)
      if (init?.method === 'POST' && path.endsWith('/retry')) {
        // Ответ держим, пока тест не проверит кнопку во время запроса
        await new Promise<void>((resolve) => {
          release = resolve
        })
        // Письмо снова в очереди: повторять больше нечего, кнопка уходит
        mails = mails.map((mail) =>
          path.includes(`/${mail.id}/`) ? { ...mail, status: 'pending', canRetry: false } : mail,
        )
        return Response.json({ ok: true })
      }
      throw new Error(`Неизвестный маршрут ${path}`)
    }),
  )
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={queryClient}>
      <Outbox
        titles={new Map()}
        settings={{ maxAttempts: 5, retentionDays: 30 } as MailData['settings']}
      />
    </QueryClientProvider>,
  )
  return { queryClient, release: () => release() }
}

it('«Повторить» не выключается во время запроса, а после него фокус — на соседнее письмо', async () => {
  const request = mount([failed('a', 'anna@example.com'), failed('b', 'boris@example.com')])
  const first = await screen.findByRole('button', { name: 'Повторить письмо для anna@example.com' })
  const second = screen.getByRole('button', { name: 'Повторить письмо для boris@example.com' })
  first.focus()
  fireEvent.click(first)

  // Нажатая кнопка остаётся в фокусе: занята, но не disabled
  await waitFor(() => expect(first.getAttribute('aria-busy')).toBe('true'))
  expect((first as HTMLButtonElement).disabled).toBe(false)
  expect(second.getAttribute('aria-disabled')).toBe('true')
  expect(document.activeElement).toBe(first)

  request.release()
  await screen.findByText('Письмо для anna@example.com снова в очереди')
  await waitFor(() => expect(document.activeElement).toBe(second))
})

it('смена роли скрывает адреса очереди и сбрасывает прежние права владельца', async () => {
  const { queryClient } = mount([failed('a', 'anna@example.com')])
  await screen.findByText('anna@example.com')
  queryClient.setQueryData(queryKeys.me, { role: 'owner' })
  const identity = new QueryObserver(queryClient, meQuery())
  const stop = identity.subscribe(() => {})
  const reply = Promise.withResolvers<Response>()
  vi.stubGlobal('fetch', (input: string) =>
    String(input).endsWith('/me') ? reply.promise : new Promise(() => {}),
  )
  await act(() => switchSiteRole(queryClient, 'site'))
  await waitFor(() => expect(screen.queryByText('anna@example.com')).toBeNull())
  expect(queryClient.getQueryData(queryKeys.me)).toBeUndefined()
  reply.resolve(Response.json({ kind: 'user', user: { role: 'member' } }))
  await waitFor(() => expect(identity.getCurrentResult().data).toMatchObject({ role: 'member' }))
  stop()
})
