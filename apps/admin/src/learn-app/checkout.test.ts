// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest'
import { LearnRequestError, learnAccount } from './api'

afterEach(() => vi.unstubAllGlobals())

it('шлёт цену и срок, которые видел ученик, и отдаёт отказ сервера при смене условий', async () => {
  const bodies: unknown[] = []
  vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(new URL(input, 'http://x'), init)
    bodies.push(await request.json())
    return Response.json(
      {
        error: {
          code: 'payment_terms_changed',
          message: 'Цена или срок доступа изменились. Проверь новые условия и оплати снова',
        },
      },
      { status: 409 },
    )
  })
  const product = { id: '00000000-0000-4000-8000-000000000001', priceKopecks: 99000 }
  const error = await learnAccount
    .checkout({ ...product, durationDays: null })
    .catch((reason: unknown) => reason)
  expect(bodies).toEqual([{ productId: product.id, priceKopecks: 99000, durationDays: null }])
  expect(error).toBeInstanceOf(LearnRequestError)
  expect(error).toMatchObject({ status: 409, message: expect.stringContaining('изменились') })
})
