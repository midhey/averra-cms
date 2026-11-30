import { learnCurrency } from '@averra/schema'
import { describe, expect, it, vi } from 'vitest'
import { parseConfig } from '../config'
import { PaymentProviderError } from './provider'
import { yookassaProvider } from './yookassa'

const shopId = '123456'
const secretKey = 'test-value-only-in-the-mock'
const amount = { kopecks: 149000, currency: learnCurrency }

describe('Адаптер ЮKassa', () => {
  it('запрашивает оплату и полный возврат с устойчивыми ключами и без автоматического чека', async () => {
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json({
          id: 'remote',
          amount: { value: '1490.00', currency: learnCurrency },
          status: 'waiting_for_capture',
          metadata: { paymentId: 'local' },
          test: true,
          confirmation: { confirmation_url: 'https://payment.example.test/' },
          payment_method: { type: 'bank_card', card: { last4: '4321' } },
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          id: 'remote-refund',
          payment_id: 'remote',
          amount: { value: '1490.00', currency: learnCurrency },
          status: 'succeeded',
        }),
      )
    const provider = yookassaProvider({ shopId, secretKey }, request)
    const returnUrl = 'https://learn.example.test/pay/local'
    const payment = await provider.createPayment({
      paymentId: 'local',
      returnUrl,
      amount,
      description: 'Доступ к курсу',
    })
    expect(payment).toMatchObject({ status: 'pending', amount, test: true, method: 'bank_card' })
    expect(JSON.stringify(payment)).not.toContain('4321')
    const [url, init] = request.mock.calls[0] ?? []
    expect(url).toBe('https://api.yookassa.ru/v3/payments')
    expect(init?.headers).toMatchObject({
      Authorization: `Basic ${btoa(`${shopId}:${secretKey}`)}`,
      'Idempotence-Key': 'local',
    })
    expect(JSON.parse(String(init?.body))).toEqual({
      amount: { value: '1490.00', currency: learnCurrency },
      capture: true,
      confirmation: { type: 'redirect', return_url: returnUrl },
      description: 'Доступ к курсу',
      metadata: { paymentId: 'local' },
    })
    expect(
      await provider.createRefund({ refundId: 'refund', providerPaymentId: 'remote', amount }),
    ).toMatchObject({ status: 'succeeded', amount })
    expect(request.mock.calls[1]?.[1]?.headers).toMatchObject({ 'Idempotence-Key': 'refund' })
    expect(JSON.parse(String(request.mock.calls[1]?.[1]?.body))).toEqual({
      payment_id: 'remote',
      amount: { value: '1490.00', currency: learnCurrency },
    })
  })

  it('не передаёт в ошибки секрет, ответ провайдера и внутреннюю причину fetch', async () => {
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ secretKey }, { status: 500 }))
      .mockRejectedValueOnce(new Error(secretKey))
      .mockResolvedValueOnce(Response.json({ id: shopId, test: secretKey }))
      .mockResolvedValueOnce(Response.json({ id: shopId, test: 'неизвестно' }))
    const provider = yookassaProvider({ shopId, secretKey }, request)
    for (const call of [
      () => provider.getPayment('one'),
      () => provider.getPayment('two'),
      () => provider.shopInfo(),
    ]) {
      const error = await call().catch((error: unknown) => error)
      expect(error).toBeInstanceOf(PaymentProviderError)
      expect(String(error)).not.toContain(secretKey)
      expect(JSON.stringify(error)).not.toContain(secretKey)
    }
    expect(await provider.shopInfo()).toEqual({ shopId, test: undefined })
  })

  it('требует пару ключей и запускает продажи только с включённым learn', () => {
    const config = { YOOKASSA_SHOP_ID: shopId, YOOKASSA_SECRET_KEY: secretKey }
    expect(parseConfig(config, { dev: true }).data?.learnPayment).toBeUndefined()
    expect(parseConfig({}, { dev: true }).success).toBe(true)
    expect(
      parseConfig({ ...config, LEARN_ENABLED: 'true' }, { dev: true }).data?.learnPayment,
    ).toEqual({ shopId, secretKey })
    const bad = parseConfig({ YOOKASSA_SECRET_KEY: secretKey }, { dev: true })
    expect(bad.success).toBe(false)
    expect(JSON.stringify(bad.error)).not.toContain(secretKey)
  })
})
