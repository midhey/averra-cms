import { formatLearnPrice, Uuid } from '@averra/schema'
import { and, eq, sql } from 'drizzle-orm'
import type { Db } from '../../db/client'
import {
  learnPaymentRefunds,
  learnPayments,
  learnStudents,
  siteMembers,
  sites,
  siteUsers,
  users,
} from '../../db/schema'
import { type DbOrTx, enqueueMail, type Tx } from '../../mail/outbox'
import { toMailLine } from '../../mail/templates/line'
import { ownerTargets } from '../../notifications/notify'
import type { RemotePayment, RemoteRefund } from '../../payments/provider'
import { grantPaymentAccess, type Payment, rollbackPaymentAccess } from './payment-access'

export type PaymentEffects = { wake: () => void; adminUrl?: string; log: (message: string) => void }
const paymentIs = (key: Pick<Payment, 'siteId' | 'id'>) =>
  and(eq(learnPayments.siteId, key.siteId), eq(learnPayments.id, key.id))

export async function lockStudent(tx: Tx, siteId: string, studentId: string) {
  const [student] = await tx
    .select({ id: learnStudents.id, email: siteUsers.email })
    .from(learnStudents)
    .innerJoin(siteUsers, eq(siteUsers.id, learnStudents.userId))
    .where(and(eq(learnStudents.siteId, siteId), eq(learnStudents.id, studentId)))
    .for('update', { of: learnStudents })
  return student
}

// Платежи на одну цель делят выдачу. Блокировка ученика сериализует их и совпадает с порядком
// блокировок при удалении аккаунта, когда база отвязывает от него платежи.
export async function lockPayment(tx: Tx, key: Pick<Payment, 'siteId' | 'id' | 'studentId'>) {
  if (key.studentId) await lockStudent(tx, key.siteId, key.studentId)
  const [payment] = await tx.select().from(learnPayments).where(paymentIs(key)).for('update')
  return payment
}

export const paymentAmount = ({ priceKopecks, currency }: Payment) => ({
  kopecks: priceKopecks,
  currency,
})
const sameAmount = (payment: Payment, amount: RemotePayment['amount']) =>
  amount.kopecks === payment.priceKopecks && amount.currency === payment.currency

/** Сколько уже вернули по платежу: сумма подтверждённых провайдером возвратов */
export async function refundedKopecks(db: DbOrTx, paymentId: string) {
  const [row] = await db
    .select({
      total: sql`coalesce(sum(${learnPaymentRefunds.amountKopecks}), 0)`.mapWith(Number),
    })
    .from(learnPaymentRefunds)
    .where(eq(learnPaymentRefunds.paymentId, paymentId))
  return row?.total ?? 0
}

/** Сумма возврата в пределах платежа: частичный из кабинета провайдера тоже подходит */
const fitsPayment = (payment: Payment, amount: RemotePayment['amount']) =>
  amount.currency === payment.currency &&
  amount.kopecks > 0 &&
  amount.kopecks <= payment.priceKopecks

export function matchesRemote(payment: Payment, remote: RemotePayment) {
  return (
    Uuid().safeParse(remote.paymentId).data === payment.id &&
    (!payment.providerPaymentId || payment.providerPaymentId === remote.id) &&
    sameAmount(payment, remote.amount)
  )
}

async function record(tx: Tx, payment: Payment, patch: Partial<Payment>) {
  const [row] = await tx.update(learnPayments).set(patch).where(paymentIs(payment)).returning()
  if (!row) throw new Error('Состояние платежа не записано')
  return row
}

async function saleMailData(tx: Tx, payment: Payment, term: string) {
  const [site] = await tx
    .select({ name: sites.name })
    .from(sites)
    .where(eq(sites.id, payment.siteId))
  return {
    siteName: toMailLine(site?.name ?? '', 80, 'Кабинет ученика'),
    product: toMailLine(payment.title, 128, 'Доступ к курсу'),
    amount: formatLearnPrice(payment.priceKopecks),
    term,
  }
}

/** Владельцы установки и администраторы сайта: им уходят письма о продажах */
async function sellerMail(
  tx: Tx,
  effects: PaymentEffects,
  payment: Payment,
  now: Date,
  mail: { template: 'learn-sale' | 'learn-sale-no-access'; term: string },
) {
  const { siteId } = payment
  const data = await saleMailData(tx, payment, mail.term)
  const owners = await ownerTargets(tx)
  const admins = await tx
    .select({ email: users.email })
    .from(siteMembers)
    .innerJoin(users, eq(users.id, siteMembers.userId))
    .where(and(eq(siteMembers.siteId, siteId), eq(siteMembers.role, 'client')))
  const url = effects.adminUrl
    ? new URL(`/sales?paymentId=${payment.id}`, effects.adminUrl).href
    : payment.returnUrl
  for (const to of new Set([
    ...owners.map(({ address }) => address),
    ...admins.map(({ email }) => email),
  ])) {
    await enqueueMail(tx, { template: mail.template, siteId, to, data: { ...data, url } }, now)
  }
}

/** Почему оплата осталась без доступа: строка письма владельцу, до 100 символов */
export const noAccessReasons = {
  student: 'Ученик удалил аккаунт во время оплаты, оформляем автоматический возврат.',
  duplicate: 'Ученик уже купил этот бессрочный доступ, оформляем автоматический возврат.',
  rejected: 'Автоматический возврат отклонён: верните оплату вручную в «Продажах».',
  stuck: 'Возврат не завершён за сутки: проверьте его в кабинете платёжного провайдера.',
} as const

/**
 * Автовозврат кабинет резервирует в той же транзакции, что подтверждает оплату, поэтому время
 * запроса совпадает со временем оплаты. Возврат, начатый владельцем позже, сюда не подходит.
 */
export const automaticRefund = (payment: Payment) =>
  !payment.accessId &&
  payment.paidAt !== null &&
  payment.refundRequestedAt?.getTime() === payment.paidAt.getTime()

/** Письмо владельцу об оплате без доступа — в транзакции, которая это зафиксировала */
export function queueNoAccessMail(
  tx: Tx,
  effects: PaymentEffects,
  payment: Payment,
  now: Date,
  reason: keyof typeof noAccessReasons,
) {
  return sellerMail(tx, effects, payment, now, {
    template: 'learn-sale-no-access',
    term: noAccessReasons[reason],
  })
}

async function queuePaymentMail(
  tx: Tx,
  effects: PaymentEffects,
  payment: Payment,
  now: Date,
  access?: { expiresAt: Date | null },
) {
  const { siteId, studentId } = payment
  const [student] = studentId
    ? await tx
        .select({ email: siteUsers.email })
        .from(learnStudents)
        .innerJoin(siteUsers, eq(siteUsers.id, learnStudents.userId))
        .where(and(eq(learnStudents.id, studentId), eq(learnStudents.siteId, siteId)))
    : []
  const sale = payment.status === 'succeeded'
  const term = access
    ? access.expiresAt
      ? `Доступ открыт до ${new Intl.DateTimeFormat('ru-RU', { dateStyle: 'long', timeZone: 'UTC' }).format(access.expiresAt)}`.replace(
          /\.?$/,
          '.',
        ) // «2027 г.» уже с точкой
      : 'Доступ открыт бессрочно.'
    : 'Срок доступа можно проверить в кабинете.'
  const data = await saleMailData(tx, payment, term)
  if (student)
    await enqueueMail(
      tx,
      {
        template: sale ? 'learn-access-paid' : 'learn-refund',
        siteId,
        to: student.email,
        data: { ...data, url: payment.returnUrl },
      },
      now,
    )
  if (sale) await sellerMail(tx, effects, payment, now, { template: 'learn-sale', term })
}

export function paymentState(db: Db, effects: PaymentEffects, provider: string) {
  return async function apply(
    key: Payment,
    observation: { remote?: RemotePayment; refund?: RemoteRefund; requestId?: string },
  ) {
    const { remote, refund, requestId } = observation
    const result = await db.transaction(async (tx) => {
      let payment = await lockPayment(tx, key)
      if (!payment || payment.provider !== provider) return undefined
      if (remote && !matchesRemote(payment, remote)) return undefined
      if (
        refund &&
        (refund.providerPaymentId !== (payment.providerPaymentId ?? remote?.id) ||
          !fitsPayment(payment, refund.amount) ||
          (requestId && requestId !== payment.refundId))
      )
        return undefined

      const now = new Date()
      let mailQueued = false
      let opened: { expiresAt: Date | null } | undefined
      if (remote && payment.status === 'pending') {
        const grant =
          remote.status === 'succeeded' ? await grantPaymentAccess(tx, payment, now) : undefined
        // Покупка ничего не дала: письмо об открытом доступе не шлём, ученику придёт письмо о
        // возврате. Возврат резервируем в той же транзакции, чтобы его довёл любой следующий повтор.
        const refused = typeof grant === 'string'
        const access = typeof grant === 'string' ? undefined : grant
        if (grant === 'closed')
          effects.log('Продажи курсов: материал закрыли во время оплаты, оформляем возврат')
        if (grant === 'no_student')
          effects.log('Продажи курсов: ученик удалил аккаунт во время оплаты, оформляем возврат')
        if (grant === 'duplicate')
          effects.log('Продажи курсов: бессрочный доступ уже куплен, оформляем возврат')
        payment = await record(tx, payment, {
          providerPaymentId: remote.id,
          // Пока ID не было, отметка относилась к созданию платежа. Первый опрос доступен сразу.
          ...(!payment.providerPaymentId && { lastCheckedAt: null }),
          status: remote.status,
          confirmationUrl:
            remote.status === 'pending'
              ? (remote.confirmationUrl ?? payment.confirmationUrl)
              : null,
          test: remote.test ?? payment.test,
          method: remote.method ?? payment.method,
          cancellationReason: remote.status === 'canceled' ? remote.cancellationReason : null,
          paidAt: remote.status === 'succeeded' ? now : null,
          accessId: access?.accessId,
          accessExpiresBefore: access?.accessExpiresBefore,
          ...(refused && {
            refundId: crypto.randomUUID(),
            refundRequestedAt: now,
            refundStatus: 'pending' as const,
            providerRefundId: null,
          }),
        })
        opened = access
        // Продажа без доступа выглядела бы для владельца обычной: он мог бы выбить чек. Сообщаем
        // сразу. Удалённому ученику письмо о возврате не придёт, а о двойной оплате он может спросить
        if (grant === 'no_student' || grant === 'duplicate') {
          const reason = grant === 'duplicate' ? 'duplicate' : 'student'
          await queueNoAccessMail(tx, effects, payment, now, reason)
          mailQueued = true
        }
      }

      if (refund && payment.status === 'succeeded') {
        // Свой возврат — запрошенный кабинетом (ключ совпал) или уже известный по ID. Чужой — из
        // кабинета провайдера: он не трогает состояние нашего запроса, только сумму возвратов
        const own =
          Boolean(requestId) ||
          (payment.providerRefundId !== null && refund.id === payment.providerRefundId)
        let complete = false
        if (refund.status === 'succeeded') {
          // Уникальный ID возврата: повтор уведомления не посчитает сумму дважды
          await tx
            .insert(learnPaymentRefunds)
            .values({
              siteId: payment.siteId,
              paymentId: payment.id,
              provider,
              providerRefundId: refund.id,
              amountKopecks: refund.amount.kopecks,
              succeededAt: now,
            })
            .onConflictDoNothing()
          // Доступ снимается только при полном возврате, частичный — скидка задним числом
          complete = (await refundedKopecks(tx, payment.id)) >= payment.priceKopecks
          if (!complete) effects.log('Продажи курсов: учтён частичный возврат')
        }
        // Провайдер отменил автовозврат: деньги у магазина, доступа нет, кабинет возврат больше не
        // повторит. Пишем владельцу один раз — на переходе из ожидания в отказ
        const rejected =
          own &&
          refund.status === 'canceled' &&
          payment.refundStatus === 'pending' &&
          automaticRefund(payment)
        const patch: Partial<Payment> = {
          ...(own && {
            providerRefundId: refund.id,
            refundStatus: refund.status === 'succeeded' ? null : refund.status,
          }),
          ...(complete && {
            status: 'refunded' as const,
            refundedAt: now,
            refundStatus: null,
            providerRefundId: own ? refund.id : (payment.providerRefundId ?? refund.id),
          }),
        }
        if (Object.keys(patch).length) payment = await record(tx, payment, patch)
        if (complete) {
          await rollbackPaymentAccess(tx, payment)
          await queuePaymentMail(tx, effects, payment, now)
          mailQueued = true
        }
        if (rejected) {
          effects.log('Продажи курсов: автоматический возврат отменён, владельцу ушло письмо')
          await queueNoAccessMail(tx, effects, payment, now, 'rejected')
          mailQueued = true
        }
      }
      // После учёта возврата: он мог прийти раньше уведомления об оплате. Частичный покупку не
      // отменяет, а о полностью возвращённой ученику уже ушло письмо о возврате
      if (opened && payment.status === 'succeeded') {
        await queuePaymentMail(tx, effects, payment, now, opened)
        mailQueued = true
      }
      return { payment, mailQueued }
    })
    if (result?.mailQueued) effects.wake()
    return result?.payment
  }
}
