import type { LearnPaymentStatus } from '@averra/schema'
import { StatusPill, type StatusTone } from '../ui/StatusPill'

export const paymentStatuses = {
  pending: 'Ожидает оплаты',
  succeeded: 'Оплачен',
  canceled: 'Отменён',
  refunded: 'Возврат',
} satisfies Record<LearnPaymentStatus, string>
const tones = {
  pending: 'warning',
  succeeded: 'success',
  canceled: 'neutral',
  refunded: 'info',
} satisfies Record<LearnPaymentStatus, StatusTone>

export function PaymentStatus({
  status,
  refundStatus,
}: {
  status: LearnPaymentStatus
  refundStatus?: 'pending' | 'canceled' | null
}) {
  if (status === 'succeeded' && refundStatus === 'pending')
    return <StatusPill tone="warning">Возврат ожидается</StatusPill>
  return <StatusPill tone={tones[status]}>{paymentStatuses[status]}</StatusPill>
}
