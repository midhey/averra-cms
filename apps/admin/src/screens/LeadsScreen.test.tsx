// @vitest-environment happy-dom
import { act, cleanup, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { leadsQuery } from '../queries'
import { renderWithRouter } from '../test/render-with-router'
import { NoLeadSelected } from './LeadScreen'
import { LeadsScreen } from './LeadsScreen'

const siteId = '275e2d57-beea-401f-ba32-10192c3fd5bc'
vi.mock('../use-site', () => ({ useSiteId: () => siteId }))
vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  getRouteApi: () => ({ useSearch: () => ({ status: undefined }) }),
  Outlet: () => <NoLeadSelected />,
}))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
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
          pageSlug: 'index',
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
