// @vitest-environment happy-dom
import { LearnOverviewQuery } from '@averra/schema'
import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { renderWithRouter } from '../test/render-with-router'
import { LearnOverviewScreen } from './OverviewScreen'
import { ProductsScreen } from './ProductsScreen'
import { SalesScreen } from './SalesScreen'

const siteId = '275e2d57-beea-401f-ba32-10192c3fd5bc'
vi.mock('../use-site', () => ({ useSiteId: () => siteId, useSitePageTitle: () => undefined }))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('показывает тестовые операции по переключателю и сохраняет итоги по реальным', async () => {
  const real = {
    id: '00000000-0000-4000-8000-000000000001',
    title: 'Доступ к практикуму',
    priceKopecks: 75000,
    status: 'succeeded',
    test: false,
    createdAt: '2026-12-01T07:04:00.000Z',
    receiptRegisteredAt: '2026-12-01T07:04:30.000Z',
  }
  const sample = {
    ...real,
    id: '00000000-0000-4000-8000-000000000002',
    title: 'Тестовая покупка',
    status: 'refunded',
    test: true,
  }
  const summary = { received: 100000, paid: 2, refunds: 25000, withoutReceipt: 0 }
  vi.stubGlobal('fetch', async (input: string | URL) => {
    const url = new URL(input, window.location.origin)
    if (url.pathname.endsWith('/settings')) return Response.json({ enabled: true })
    expect(url.pathname).toBe(`/api/sites/${siteId}/learn/sales/payments`)
    const items = url.searchParams.get('showTest') === 'true' ? [real, sample] : [real]
    return Response.json({ items, total: items.length, summary })
  })
  await renderWithRouter(<SalesScreen />)
  await screen.findByRole('link', { name: 'Открыть платёж: Доступ к практикуму' })
  const filter = screen.getByRole<HTMLInputElement>('checkbox', { name: 'Показать тестовые' })
  expect(filter.checked).toBe(false)
  expect(screen.queryByText(sample.title)).toBeNull()
  fireEvent.click(filter)
  const row = await screen.findByRole('row', { name: /Тестовая покупка/ })
  expect(within(row).getByText('Тест', { exact: true })).toBeTruthy()
  expect(screen.getByText('Получено до возвратов').parentElement?.textContent).toMatch(/1\s000\s₽/)
  expect(screen.getByText('Итого после возвратов').parentElement?.textContent).toMatch(/750\s₽/)
})

it('объясняет пустой график выручки при наличии зарегистрированных учеников', async () => {
  vi.stubGlobal('fetch', async () =>
    Response.json({
      courses: [],
      activeWeek: 0,
      funnel: { registered: 1, finishedTrial: 0, startedCheckout: 0, paid: 0 },
      sales: {
        netKopecks: 0,
        previousNetKopecks: 0,
        paying: 0,
        active: 0,
        trialBuyers: 0,
        trialCompleted: 0,
        trialConversion: null,
        revenue: [{ date: '2026-11-30', netKopecks: 0, paid: 0, refunds: 0 }],
      },
      dropOff: null,
      exercises: [],
      contacts: { expiring: 0, inactive: 0, unpaid: 0, completed: 0 },
    }),
  )
  await renderWithRouter(<LearnOverviewScreen search={LearnOverviewQuery.parse({})} />)
  expect(await screen.findByText('Оплат за период нет')).toBeTruthy()
  expect(screen.getByText('Воронка учеников')).toBeTruthy()
})

it('«Проверить возврат» только уточняет начатый возврат и показывает отказ провайдера', async () => {
  const paymentId = '00000000-0000-4000-8000-000000000003'
  const detail = {
    id: paymentId,
    title: 'Доступ к практикуму',
    priceKopecks: 75000,
    status: 'succeeded',
    refundStatus: 'pending' as 'pending' | 'canceled',
    test: false,
    provider: 'yookassa',
    createdAt: '2026-12-01T07:04:00.000Z',
    student: null,
    access: null,
  }
  const posts: string[] = []
  vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(new URL(input, 'http://x'), init)
    const url = new URL(request.url)
    if (request.method === 'POST') {
      posts.push(url.pathname)
      // Во второй вкладке провайдер уже отклонил возврат: сервер лишь сообщает об этом.
      detail.refundStatus = 'canceled'
      return Response.json({ status: 'succeeded', refundStatus: 'canceled' })
    }
    if (url.pathname.endsWith('/settings')) return Response.json({ enabled: true })
    if (url.pathname.endsWith(`/payments/${paymentId}`)) return Response.json(detail)
    return Response.json({
      items: [],
      total: 0,
      summary: { received: 0, paid: 0, refunds: 0, withoutReceipt: 0 },
    })
  })
  await renderWithRouter(<SalesScreen paymentId={paymentId} />)
  fireEvent.click(await screen.findByRole('button', { name: 'Проверить возврат' }))
  expect(await screen.findByText('Провайдер отклонил возврат. Можно повторить.')).toBeTruthy()
  expect(posts).toEqual([`/api/sites/${siteId}/learn/sales/payments/${paymentId}/refund/check`])
  expect(screen.queryByRole('dialog')).toBeNull()
})

it('«Проверить оплату» сверяет ожидающий платёж у провайдера', async () => {
  const paymentId = '00000000-0000-4000-8000-000000000004'
  const detail = {
    id: paymentId,
    title: 'Доступ к практикуму',
    priceKopecks: 75000,
    status: 'pending',
    refundStatus: null,
    test: false,
    provider: 'yookassa',
    providerPaymentId: 'remote-4',
    createdAt: '2026-12-01T07:04:00.000Z',
    student: null,
    access: null,
  }
  const posts: string[] = []
  vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(new URL(input, 'http://x'), init)
    const url = new URL(request.url)
    if (request.method === 'POST') {
      posts.push(url.pathname)
      return Response.json({ status: 'pending', refundStatus: null })
    }
    if (url.pathname.endsWith('/settings')) return Response.json({ enabled: true })
    if (url.pathname.endsWith(`/payments/${paymentId}`)) return Response.json(detail)
    return Response.json({
      items: [],
      total: 0,
      summary: { received: 0, paid: 0, refunds: 0, withoutReceipt: 0 },
    })
  })
  await renderWithRouter(<SalesScreen paymentId={paymentId} />)
  fireEvent.click(await screen.findByRole('button', { name: 'Проверить оплату' }))
  expect(await screen.findByText('Провайдер ещё ждёт оплаты.')).toBeTruthy()
  expect(posts).toEqual([`/api/sites/${siteId}/learn/sales/payments/${paymentId}/check`])
  expect(screen.queryByRole('button', { name: /Вернуть деньги/ })).toBeNull()
})

it('видимый товар снятого материала помечен «Не продаётся», а не «Показывается»', async () => {
  const product = {
    id: '00000000-0000-4000-8000-000000000005',
    courseId: '00000000-0000-4000-8000-000000000006',
    moduleId: 'advanced',
    unitId: null,
    title: 'Модуль целиком',
    priceKopecks: 99000,
    durationDays: 30,
    visible: true,
    position: 0,
    archivedAt: null,
    course: 'Практикум',
    module: null,
    unit: null,
    onSale: false,
  }
  vi.stubGlobal('fetch', async (input: string | URL) => {
    const url = new URL(input, window.location.origin)
    if (url.pathname.endsWith('/settings'))
      return Response.json({ enabled: true, provider: 'ЮKassa', environmentKeys: [], test: true })
    return Response.json({ items: [product], catalog: [] })
  })
  await renderWithRouter(<ProductsScreen />)
  expect(await screen.findByText('Не продаётся: материал снят')).toBeTruthy()
  expect(screen.getByText('Практикум · Модуль недоступен')).toBeTruthy()
  expect(screen.queryByText('Показывается')).toBeNull()
})
