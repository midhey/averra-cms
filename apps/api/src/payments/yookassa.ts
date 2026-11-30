import { z } from 'zod'
import {
  type PaymentAmount,
  type PaymentProvider,
  PaymentProviderError,
  type RemotePayment,
} from './provider'

export const YOOKASSA = {
  id: 'yookassa',
  label: 'ЮKassa',
  environmentKeys: ['YOOKASSA_SHOP_ID', 'YOOKASSA_SECRET_KEY'],
}
const api = 'https://api.yookassa.ru/v3'
const remoteId = z.string().regex(/^[\w-]{1,128}$/)
const amountSchema = z.object({ value: z.string().regex(/^\d{1,8}\.\d{2}$/), currency: z.string() })
const paymentSchema = z.object({
  id: remoteId,
  status: z.enum(['pending', 'waiting_for_capture', 'succeeded', 'canceled']),
  amount: amountSchema,
  metadata: z.object({ paymentId: z.string().optional() }).optional(),
  confirmation: z
    .object({ confirmation_url: z.url({ protocol: /^https$/ }).optional() })
    .optional(),
  test: z.boolean().optional(),
  payment_method: z.object({ type: z.string().regex(/^\w{1,64}$/) }).optional(),
  cancellation_details: z
    .object({
      party: z.string().regex(/^\w{1,64}$/),
      reason: z.string().regex(/^\w{1,64}$/),
    })
    .optional(),
})
const refundSchema = z.object({
  id: remoteId,
  payment_id: remoteId,
  amount: amountSchema,
  status: z.enum(['succeeded', 'canceled', 'pending']),
})

const amountBody = ({ kopecks, currency }: PaymentAmount) => ({
  value: (kopecks / 100).toFixed(2),
  currency,
})
const readAmount = ({ value, currency }: z.output<typeof amountSchema>): PaymentAmount => ({
  kopecks: Number(value.replace('.', '')),
  currency,
})

export function yookassaProvider(
  { shopId, secretKey }: { shopId: string; secretKey: string },
  request: typeof fetch = fetch,
): PaymentProvider {
  const credential = btoa(`${shopId}:${secretKey}`)

  async function call(path: string, body?: object, idempotenceKey?: string): Promise<unknown> {
    try {
      const response = await request(`${api}${path}`, {
        method: body ? 'POST' : 'GET',
        redirect: 'error',
        headers: {
          Authorization: `Basic ${credential}`,
          ...(body && { 'Content-Type': 'application/json' }),
          ...(idempotenceKey && { 'Idempotence-Key': idempotenceKey }),
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(5_000),
      })
      if (!response.ok) {
        if (response.status === 404 && !body) throw new PaymentProviderError('not_found')
        throw new PaymentProviderError(response.status === 400 ? 'rejected' : 'unavailable')
      }
      const json = await response.text()
      if (json.includes(secretKey) || json.includes(credential)) {
        throw new PaymentProviderError('unavailable')
      }
      const data: unknown = JSON.parse(json)
      if (JSON.stringify(data).includes(secretKey) || JSON.stringify(data).includes(credential)) {
        throw new PaymentProviderError('unavailable')
      }
      return data
    } catch (error) {
      if (error instanceof PaymentProviderError) throw error
      throw new PaymentProviderError('unavailable')
    }
  }

  function parsed<T extends z.ZodType>(schema: T, value: unknown): z.output<T> {
    const result = schema.safeParse(value)
    if (!result.success) throw new PaymentProviderError('unavailable')
    return result.data
  }

  function payment(raw: unknown): RemotePayment {
    const result = parsed(paymentSchema, raw)
    const { cancellation_details: cancellation } = result
    return {
      id: result.id,
      paymentId: result.metadata?.paymentId,
      amount: readAmount(result.amount),
      status: result.status === 'waiting_for_capture' ? 'pending' : result.status,
      confirmationUrl: result.confirmation?.confirmation_url,
      test: result.test,
      method: result.payment_method?.type,
      cancellationReason: cancellation && `${cancellation.party}: ${cancellation.reason}`,
    }
  }

  function refund(raw: unknown) {
    const result = parsed(refundSchema, raw)
    return {
      id: result.id,
      providerPaymentId: result.payment_id,
      amount: readAmount(result.amount),
      status: result.status,
    }
  }

  return {
    ...YOOKASSA,
    async createPayment({ paymentId, amount, description, returnUrl }) {
      return payment(
        await call(
          '/payments',
          {
            amount: amountBody(amount),
            capture: true,
            confirmation: { type: 'redirect', return_url: returnUrl },
            description: Array.from(description).slice(0, 128).join(''),
            metadata: { paymentId },
          },
          paymentId,
        ),
      )
    },
    async getPayment(id) {
      return payment(await call(`/payments/${encodeURIComponent(id)}`))
    },
    async createRefund({ refundId, providerPaymentId, amount }) {
      return refund(
        await call(
          '/refunds',
          {
            payment_id: providerPaymentId,
            amount: amountBody(amount),
          },
          refundId,
        ),
      )
    },
    async getRefund(id) {
      return refund(await call(`/refunds/${encodeURIComponent(id)}`))
    },
    async shopInfo() {
      const { test } = z
        .object({ test: z.boolean().optional().catch(undefined) })
        .catch({})
        .parse(await call('/me'))
      return { shopId, test }
    },
    notificationKind(event) {
      if (event === 'payment.succeeded' || event === 'payment.canceled') return 'payment'
      if (event === 'refund.succeeded') return 'refund'
    },
  }
}
