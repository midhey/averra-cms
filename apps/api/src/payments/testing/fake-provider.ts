import {
  type PaymentProvider,
  PaymentProviderError,
  type RemotePayment,
  type RemoteRefund,
} from '../provider'
import { YOOKASSA } from '../yookassa'

export function fakePaymentProvider(confirmationRoot = 'https://payments.example.test/') {
  const payments = new Map<string, RemotePayment>()
  const byKey = new Map<string, string>()
  const returnUrls = new Map<string, string>()
  const refunds = new Map<string, RemoteRefund>()
  const refundKeys = new Map<string, string>()
  let nextRefundStatus: RemoteRefund['status'] = 'succeeded'

  function get<T>(rows: Map<string, T>, id: string) {
    const row = rows.get(id)
    if (!row) throw new PaymentProviderError('not_found')
    return structuredClone(row)
  }

  const provider: PaymentProvider = {
    ...YOOKASSA,
    async createPayment({ paymentId, amount, returnUrl }) {
      const saved = byKey.get(paymentId)
      if (saved) return get(payments, saved)
      const id = crypto.randomUUID()
      const payment: RemotePayment = {
        id,
        paymentId,
        amount,
        status: 'pending',
        test: true,
        confirmationUrl: new URL(id, confirmationRoot).href,
      }
      payments.set(id, payment)
      byKey.set(paymentId, id)
      returnUrls.set(id, returnUrl)
      return get(payments, id)
    },
    async getPayment(id) {
      return get(payments, id)
    },
    async createRefund({ refundId, providerPaymentId, amount }) {
      const saved = refundKeys.get(refundId)
      if (saved) return get(refunds, saved)
      if (get(payments, providerPaymentId).status !== 'succeeded')
        throw new PaymentProviderError('rejected')
      const id = crypto.randomUUID()
      const refund = { id, providerPaymentId, amount, status: nextRefundStatus }
      nextRefundStatus = 'succeeded'
      refunds.set(id, refund)
      refundKeys.set(refundId, id)
      return get(refunds, id)
    },
    async getRefund(id) {
      return get(refunds, id)
    },
    async shopInfo() {
      return { shopId: '123456', test: true }
    },
    notificationKind(event) {
      if (event === 'refund.succeeded') return 'refund'
      if (event === 'payment.succeeded' || event === 'payment.canceled') return 'payment'
    },
  }

  return {
    provider,
    setPayment(id: string, patch: Partial<RemotePayment>) {
      payments.set(id, { ...get(payments, id), ...patch })
    },
    setRefund(id: string, patch: Partial<RemoteRefund>) {
      refunds.set(id, { ...get(refunds, id), ...patch })
    },
    /** Возврат из личного кабинета провайдера: мимо API, любой суммы */
    cabinetRefund(providerPaymentId: string, kopecks: number) {
      const { amount } = get(payments, providerPaymentId)
      const id = crypto.randomUUID()
      refunds.set(id, {
        id,
        providerPaymentId,
        amount: { ...amount, kopecks },
        status: 'succeeded',
      })
      return id
    },
    nextRefund(status: RemoteRefund['status']) {
      nextRefundStatus = status
    },
    returnUrl(id: string) {
      return get(returnUrls, id)
    },
  }
}
