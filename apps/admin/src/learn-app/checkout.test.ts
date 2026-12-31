// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest'
import { LearnRequestError, learnAccount } from './api'

afterEach(() => vi.unstubAllGlobals())

it('шлёт условия, которые видел ученик, и отдаёт отказ сервера при смене условий', async () => {
  const bodies: unknown[] = []
  vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(new URL(input, 'http://x'), init)
    bodies.push(await request.json())
    return Response.json(
      {
        error: {
          code: 'payment_terms_changed',
          message: 'Условия покупки изменились. Проверь их и оплати снова',
        },
      },
      { status: 409 },
    )
  })
  const product = { id: '00000000-0000-4000-8000-000000000001' }
  const terms = {
    priceKopecks: 99000,
    durationDays: null,
    version: 'a1b2',
    unit: 'first',
    lesson: 'start',
  }
  const error = await learnAccount
    .checkout({ ...product, ...terms })
    .catch((reason: unknown) => reason)
  expect(bodies).toEqual([{ productId: product.id, ...terms }])
  expect(error).toBeInstanceOf(LearnRequestError)
  expect(error).toMatchObject({ status: 409, message: expect.stringContaining('изменились') })
})
