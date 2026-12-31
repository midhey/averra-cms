// @vitest-environment happy-dom
import { act, cleanup, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { leadsQuery } from '../queries'
import { renderWithRouter } from '../test/render-with-router'
import { NoLeadSelected } from './LeadScreen'
import { LeadsScreen } from './LeadsScreen'

const siteId = '275e2d57-beea-401f-ba32-10192c3fd5bc'
// Вкладка из адреса (?status=…): тест выбирает её до отрисовки
const routeSearch = vi.hoisted(() => ({ status: undefined as string | undefined }))
vi.mock('../use-site', () => ({ useSiteId: () => siteId }))
vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  getRouteApi: () => ({ useSearch: () => ({ status: routeSearch.status }) }),
  Outlet: () => <NoLeadSelected />,
}))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  routeSearch.status = undefined
})

it('показывает одну заглушку пустого списка, а с заявками предлагает выбрать запись', async () => {
  const base = `/api/sites/${siteId}`
  const notifications = {
    enabled: true,
    recipients: 'owners' as const,
    reason: null,
    targets: [],
    warning: null,
  }
  const responses: Record<string, unknown> = {
    [base]: { name: 'Тестовый сайт', newLeads: 0 },
    [`${base}/leads`]: { items: [], notifications },
    [`${base}/leads/settings`]: { retentionDays: 180 },
    [`${base}/leads/summary`]: { total: 0, sources: [], pages: [], forms: [] },
    [`${base}/pages`]: [],
  }
  vi.stubGlobal('fetch', async (input: string | URL) =>
    Response.json(responses[new URL(input, window.location.origin).pathname]),
  )
  const { queryClient } = await renderWithRouter(<LeadsScreen />)
  expect(await screen.findByRole('heading', { name: 'Заявок пока нет' })).toBeTruthy()
  expect(screen.queryByRole('heading', { name: 'Выберите заявку' })).toBeNull()
  act(() => {
    queryClient.setQueryData(leadsQuery(siteId).queryKey, {
      items: [
        {
          id: 'a8b0cb06-f35a-4ce7-a686-f8a90bf41563',
          pageId: 'ad012e93-7626-465b-9481-722f57cba3ca',
          pageSlug: 'index',
          recordId: null,
          recordTitle: null,
          blockId: 'contact',
          source: 'block',
          formTitle: 'Запись',
          attribution: {},
          consentText: 'Согласие',
          consentPolicyUrl: 'https://example.test/privacy/',
          pageVersion: 1,
          consentedAt: '2026-12-02T07:00:00.000Z',
          processedAt: null,
          status: 'new',
          createdAt: '2026-12-02T07:00:00.000Z',
          data: [{ name: 'name', label: 'Имя', type: 'name', value: 'Анна' }],
        },
      ],
      notifications,
    })
  })
  expect(await screen.findByRole('heading', { name: 'Выберите заявку' })).toBeTruthy()
  expect(screen.queryByRole('heading', { name: 'Заявок пока нет' })).toBeNull()
})

it('чат Telegram перестал принимать сообщения — предупреждение над заявками', async () => {
  const base = `/api/sites/${siteId}`
  const warning =
    'Telegram «Менеджеры» не принимает сообщения: бота удалили из чата или заблокировали — привяжите чат заново в разделе «Уведомления». Пока заявки уходят владельцам админки письмом'
  const responses: Record<string, unknown> = {
    [base]: { name: 'Тестовый сайт', newLeads: 0 },
    [`${base}/leads`]: {
      items: [],
      notifications: {
        enabled: true,
        recipients: 'custom',
        reason: null,
        targets: ['Telegram «Менеджеры»'],
        warning,
      },
    },
    [`${base}/leads/settings`]: { retentionDays: 180 },
    [`${base}/leads/summary`]: { total: 0, sources: [], pages: [], forms: [] },
    [`${base}/pages`]: [],
  }
  vi.stubGlobal('fetch', async (input: string | URL) =>
    Response.json(responses[new URL(input, window.location.origin).pathname]),
  )
  await renderWithRouter(<LeadsScreen />)
  expect(await screen.findByText('Часть уведомлений о заявках не доходит')).toBeTruthy()
  expect(screen.getByText(`${warning}. Заявки сохраняются здесь.`)).toBeTruthy()
})

it('пустая вкладка: панель — остановка Tab, фокус не уходит со страницы', async () => {
  // Обработанных заявок нет: в панели нечего фокусировать, и по WAI-ARIA остановка — сама панель
  routeSearch.status = 'processed'
  const base = `/api/sites/${siteId}`
  const responses: Record<string, unknown> = {
    [base]: { name: 'Тестовый сайт', newLeads: 0 },
    [`${base}/leads`]: {
      items: [],
      notifications: {
        enabled: true,
        recipients: 'owners',
        reason: null,
        targets: [],
        warning: null,
      },
    },
    [`${base}/leads/settings`]: { retentionDays: 180 },
    [`${base}/leads/summary`]: { total: 0, sources: [], pages: [], forms: [] },
    [`${base}/pages`]: [],
  }
  vi.stubGlobal('fetch', async (input: string | URL) =>
    Response.json(responses[new URL(input, window.location.origin).pathname]),
  )
  const user = userEvent.setup()
  await renderWithRouter(<LeadsScreen />)
  expect(await screen.findByRole('heading', { name: 'Таких заявок нет' })).toBeTruthy()
  const tabs = screen.getByRole('tablist', { name: 'Фильтр заявок' })
  within(tabs).getByRole('tab', { name: 'Обработанные' }).focus()
  await user.tab()
  expect(document.activeElement).toBe(screen.getByRole('tabpanel', { name: 'Обработанные' }))
})
