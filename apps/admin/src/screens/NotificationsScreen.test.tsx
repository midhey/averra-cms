// @vitest-environment happy-dom
import { cleanup, screen, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { cabinetTestTimeout } from '../learn-app/test-timeout'
import { renderWithRouter } from '../test/render-with-router'
import { NotificationsScreen } from './NotificationsScreen'

const siteId = '275e2d57-beea-401f-ba32-10192c3fd5bc'
vi.mock('../use-site', () => ({ useSiteId: () => siteId }))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

/**
 * Экран уведомлений с ролью из ответа о сайте. Права решает API (его тесты), здесь — что экран
 * слушается роли: чего роль не может, того не показывает
 */
async function renderAs(access: 'owner' | 'client') {
  const site = `/api/sites/${siteId}`
  const responses: Record<string, unknown> = {
    [site]: { name: 'Школа', access },
    [`${site}/notifications`]: {
      channels: [],
      recipients: [],
      summary: { enabled: true, targets: [], reason: null, warning: null },
    },
    [`${site}/mail-templates`]: [],
    '/api/notifications': {
      channels: [],
      telegramLock: null,
      events: [],
      monitoringEnabled: true,
      recipients: [],
    },
    '/api/notifications/outbox': [],
  }
  vi.stubGlobal('fetch', async (input: string | URL) => {
    const body = responses[new URL(input, window.location.origin).pathname]
    return body === undefined ? Response.json({}, { status: 404 }) : Response.json(body)
  })
  await renderWithRouter(<NotificationsScreen />, '/notifications')
  return screen.findByRole('region', { name: 'Новые заявки' }, { timeout: 15_000 })
}

it('владельцу — каналы, получатели заявок и служебные события', {
  timeout: cabinetTestTimeout,
}, async () => {
  await renderAs('owner')
  expect(screen.getByRole('region', { name: 'Каналы' })).toBeTruthy()
  expect(screen.getByRole('region', { name: 'Служебные события' })).toBeTruthy()
})

it('клиенту — только получатели заявок, без каналов и служебных', {
  timeout: cabinetTestTimeout,
}, async () => {
  const leads = await renderAs('client')
  expect(screen.queryByRole('region', { name: 'Каналы' })).toBeNull()
  expect(screen.queryByRole('region', { name: 'Служебные события' })).toBeNull()
  // Без бота привязать чат нельзя — и сказано, кто его подключает
  expect(within(leads).getByText(/Бота подключает владелец админки/)).toBeTruthy()
})
