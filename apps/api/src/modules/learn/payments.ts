import { learnCurrency, Uuid } from '@averra/schema'
import { and, desc, eq, isNotNull, isNull, lte, or } from 'drizzle-orm'
import type { Db } from '../../db/client'
import { learnPayments } from '../../db/schema'
import type { PaymentProvider } from '../../payments/provider'
import { PaymentProviderError } from '../../payments/provider'
import { type Payment, paymentAccess } from './payment-access'
import {
  lockPayment,
  lockStudent,
  matchesRemote,
  type PaymentEffects,
  paymentAmount,
  paymentState,
} from './payment-state'
import { salesOfferUrl, salesSettings, sellableProduct } from './products-repo'

const pollDelayMs = 5000
// Повторяем POST только внутри срока, когда провайдер гарантирует идемпотентность.
const retryWindowMs = 23 * 60 * 60_000
const isFresh = (date: Date) => Date.now() - date.getTime() < retryWindowMs
const saleIs = (siteId: string, id: string) =>
  and(eq(learnPayments.id, id), eq(learnPayments.siteId, siteId))

export function learnPaymentsService(db: Db, provider: PaymentProvider, effects: PaymentEffects) {
  const apply = paymentState(db, effects, provider.id)
  const unknownNotification = () =>
    effects.log('Продажи курсов: уведомление о неизвестной или несовпадающей операции')

  const shops = new Map<string, { expires: number; info: ReturnType<typeof readShopInfo> }>()

  async function readShopInfo(siteId: string) {
    const shop = await provider.shopInfo().catch((error: unknown) => {
      if (error instanceof PaymentProviderError) return undefined
      throw error
    })
    const shopId = shop?.shopId ?? null
    if (shop?.test !== undefined) return { shopId, test: shop.test }

    // Режим прошлого платежа годится, только если его подтверждают ключи текущего магазина.
    const [last] = await db
      .select()
      .from(learnPayments)
      .where(
        and(
          eq(learnPayments.siteId, siteId),
          eq(learnPayments.provider, provider.id),
          isNotNull(learnPayments.test),
          isNotNull(learnPayments.providerPaymentId),
        ),
      )
      .orderBy(desc(learnPayments.createdAt))
      .limit(1)
    if (!last?.providerPaymentId) return { shopId, test: null }
    try {
      const remote = await provider.getPayment(last.providerPaymentId)
      return { shopId, test: matchesRemote(last, remote) ? (remote.test ?? last.test) : null }
    } catch (error) {
      if (error instanceof PaymentProviderError) return { shopId, test: null }
      throw error
    }
  }

  async function pollPayment(payment: Payment) {
    if (
      payment.status !== 'pending' ||
      !payment.providerPaymentId ||
      payment.provider !== provider.id
    )
      return payment
    const now = new Date()
    const [claimed] = await db
      .update(learnPayments)
      .set({ lastCheckedAt: now })
      .where(
        and(
          saleIs(payment.siteId, payment.id),
          eq(learnPayments.status, 'pending'),
          or(
            isNull(learnPayments.lastCheckedAt),
            lte(learnPayments.lastCheckedAt, new Date(now.getTime() - pollDelayMs)),
          ),
        ),
      )
      .returning({ id: learnPayments.id })
    if (!claimed) return payment
    try {
      const remote = await provider.getPayment(payment.providerPaymentId)
      return (await apply(payment, { remote })) ?? payment
    } catch (error) {
      if (!(error instanceof PaymentProviderError)) throw error
      return payment
    }
  }

  return {
    provider,
    shopInfo(siteId: string) {
      const now = Date.now()
      const cached = shops.get(siteId)
      if (cached && cached.expires > now) return cached.info
      const info = readShopInfo(siteId)
      shops.set(siteId, { expires: now + 60_000, info })
      return info
    },
    async checkout(input: {
      site: { id: string; settings: unknown }
      studentId: string
      productId: string
      siteUrl?: string
      appUrl: string
    }) {
      const { site, studentId, productId, siteUrl, appUrl } = input
      const siteId = site.id
      if (!salesOfferUrl(site, siteUrl, await salesSettings(db, siteId)))
        return { kind: 'no_offer' } as const
      const payment = await db.transaction(async (tx) => {
        if (!(await lockStudent(tx, siteId, studentId))) return undefined
        const product = await sellableProduct(tx, siteId, productId)
        if (!product) return undefined
        const [pending] = await tx
          .select()
          .from(learnPayments)
          .where(
            and(
              eq(learnPayments.siteId, siteId),
              eq(learnPayments.studentId, studentId),
              eq(learnPayments.productId, productId),
              eq(learnPayments.provider, provider.id),
              eq(learnPayments.status, 'pending'),
            ),
          )
          .orderBy(desc(learnPayments.createdAt))
          .limit(1)
        if (pending) return pending
        const { courseId, moduleId, unitId, title, priceKopecks, durationDays } = product
        const id = crypto.randomUUID()
        const [row] = await tx
          .insert(learnPayments)
          .values({
            id,
            siteId,
            studentId,
            productId,
            courseId,
            moduleId,
            unitId,
            title,
            priceKopecks,
            durationDays,
            currency: learnCurrency,
            provider: provider.id,
            returnUrl: new URL(`/pay/${id}`, appUrl).href,
          })
          .returning()
        return row
      })
      if (!payment) return { kind: 'missing' } as const
      if (isFresh(payment.createdAt) && payment.confirmationUrl)
        return { kind: 'ready', payment } as const
      if (payment.providerPaymentId)
        return { kind: 'ready', payment: await pollPayment(payment) } as const
      if (!isFresh(payment.createdAt)) return { kind: 'needs_confirmation' } as const
      try {
        const remote = await provider.createPayment({
          paymentId: payment.id,
          amount: paymentAmount(payment),
          description: payment.title,
          returnUrl: payment.returnUrl,
        })
        const updated = await apply(payment, { remote })
        if (!updated) throw new PaymentProviderError('unavailable')
        return { kind: 'ready', payment: updated } as const
      } catch (error) {
        if (!(error instanceof PaymentProviderError) || error.kind !== 'rejected') throw error
        // При явном отказе следующий клик создаёт новый платёж. При таймауте сохраняем ключ.
        await db
          .update(learnPayments)
          .set({ status: 'canceled' })
          .where(
            and(
              saleIs(siteId, payment.id),
              eq(learnPayments.status, 'pending'),
              isNull(learnPayments.providerPaymentId),
            ),
          )
        throw error
      }
    },

    async studentPayment(siteId: string, studentId: string, id: string) {
      const [row] = await db
        .select()
        .from(learnPayments)
        .where(and(saleIs(siteId, id), eq(learnPayments.studentId, studentId)))
      if (!row) return undefined
      const payment = await pollPayment(row)
      return {
        payment,
        access: payment.status === 'succeeded' ? await paymentAccess(db, payment) : undefined,
      }
    },

    async notification(siteId: string, event: string, objectId: string) {
      const kind = provider.notificationKind(event)
      if (!kind) return
      try {
        const refund = kind === 'refund' ? await provider.getRefund(objectId) : undefined
        if (refund && (refund.id !== objectId || refund.status !== 'succeeded'))
          return unknownNotification()
        const remoteId = refund?.providerPaymentId ?? objectId
        const remote = await provider.getPayment(remoteId)
        const id = Uuid().safeParse(remote.paymentId).data
        if (!id || remote.id !== remoteId || (refund && remote.status !== 'succeeded'))
          return unknownNotification()
        const [row] = await db.select().from(learnPayments).where(saleIs(siteId, id))
        if (!row || row.provider !== provider.id || !matchesRemote(row, remote))
          return unknownNotification()
        if (!(await apply(row, { remote, refund }))) unknownNotification()
      } catch (error) {
        if (error instanceof PaymentProviderError && error.kind === 'not_found')
          return unknownNotification()
        throw error
      }
    },

    async refund(siteId: string, id: string) {
      const [row] = await db.select().from(learnPayments).where(saleIs(siteId, id))
      if (!row) return { kind: 'missing' } as const
      if (row.status === 'refunded') return { kind: 'ready', payment: row } as const
      const reserved = await db.transaction(async (tx) => {
        const payment = await lockPayment(tx, row)
        if (payment?.status === 'refunded') return payment
        if (
          !payment ||
          payment.provider !== provider.id ||
          payment.status !== 'succeeded' ||
          !payment.providerPaymentId
        )
          return undefined
        if (payment.refundStatus === 'pending' && payment.refundId) return payment
        const [saved] = await tx
          .update(learnPayments)
          .set({
            refundId: crypto.randomUUID(),
            refundRequestedAt: new Date(),
            refundStatus: 'pending',
            providerRefundId: null,
          })
          .where(saleIs(siteId, id))
          .returning()
        return saved
      })
      if (!reserved) return { kind: 'unavailable' } as const
      if (reserved.status === 'refunded') return { kind: 'ready', payment: reserved } as const
      const { refundId, refundRequestedAt, providerPaymentId, providerRefundId } = reserved
      if (!refundId || !refundRequestedAt || !providerPaymentId)
        return { kind: 'unavailable' } as const
      if (!providerRefundId && !isFresh(refundRequestedAt))
        return { kind: 'needs_confirmation' } as const
      try {
        const refund = providerRefundId
          ? await provider.getRefund(providerRefundId)
          : await provider.createRefund({
              refundId,
              providerPaymentId,
              amount: paymentAmount(reserved),
            })
        if (providerRefundId && refund.id !== providerRefundId)
          throw new PaymentProviderError('unavailable')
        const payment = await apply(reserved, { refund, requestId: refundId })
        if (!payment) throw new PaymentProviderError('unavailable')
        return { kind: 'ready', payment } as const
      } catch (error) {
        if (
          error instanceof PaymentProviderError &&
          error.kind === 'rejected' &&
          !providerRefundId
        ) {
          await db
            .update(learnPayments)
            .set({ refundStatus: 'canceled' })
            .where(
              and(
                saleIs(siteId, id),
                eq(learnPayments.status, 'succeeded'),
                eq(learnPayments.refundId, refundId),
                isNull(learnPayments.providerRefundId),
              ),
            )
        }
        throw error
      }
    },
  }
}

export type LearnPaymentsService = ReturnType<typeof learnPaymentsService>
