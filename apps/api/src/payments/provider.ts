export type PaymentAmount = { kopecks: number; currency: string }

export type RemotePayment = {
  id: string
  paymentId: string | undefined
  amount: PaymentAmount
  status: 'pending' | 'succeeded' | 'canceled'
  confirmationUrl?: string
  test?: boolean
  method?: string
  cancellationReason?: string
}

export type RemoteRefund = {
  id: string
  providerPaymentId: string
  amount: PaymentAmount
  status: RemotePayment['status']
}

export type PaymentProviderInfo = {
  readonly id: string
  readonly label: string
  readonly environmentKeys?: readonly string[]
}

export type PaymentProvider = PaymentProviderInfo & {
  createPayment(input: {
    paymentId: string
    amount: PaymentAmount
    description: string
    returnUrl: string
  }): Promise<RemotePayment>
  getPayment(id: string): Promise<RemotePayment>
  createRefund(input: {
    refundId: string
    providerPaymentId: string
    amount: PaymentAmount
  }): Promise<RemoteRefund>
  getRefund(id: string): Promise<RemoteRefund>
  shopInfo(): Promise<{ shopId: string; test?: boolean }>
  notificationKind(event: string): 'payment' | 'refund' | undefined
}

/** Сообщения, заголовки и тела ошибок провайдера могут содержать секреты и реквизиты. */
export class PaymentProviderError extends Error {
  constructor(readonly kind: 'unavailable' | 'not_found' | 'rejected') {
    super('Платёжный провайдер не подтвердил запрос')
  }
}
