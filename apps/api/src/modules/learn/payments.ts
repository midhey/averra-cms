import { type LearnCheckoutInput, learnCurrency, learnTerm, Uuid } from '@averra/schema'
import { and, desc, eq, isNotNull, isNull, lte, or, type SQL, sql } from 'drizzle-orm'
import type { Db } from '../../db/client'
import { learnPaymentRefunds, learnPayments } from '../../db/schema'
import type { PaymentProvider } from '../../payments/provider'
import { PaymentProviderError } from '../../payments/provider'
import { createRateLimiter } from '../../rate-limit'
import { lifetimePaidAccess, type Payment, paymentAccess } from './payment-access'
import {
  lockPayment,
  lockStudent,
  matchesRemote,
  type PaymentEffects,
  paymentAmount,
  paymentState,
  queueNoAccessMail,
  refundedKopecks,
} from './payment-state'
import {
  productOpensUnit,
  purchaseVersion,
  salesOfferUrl,
  salesSettings,
  sellableProduct,
} from './products-repo'

const pollDelayMs = 5000
// Запрос к ЮKassa ограничен пятью секундами. Оставляем запас на запись ответа:
// без ID провайдера у ученика ещё нет страницы, на которой он мог бы заплатить.
const openingWindowMs = 2 * 60_000
// Повторяем POST только внутри срока, когда провайдер гарантирует идемпотентность.
const retryWindowMs = 23 * 60 * 60_000
const isFresh = (date: Date) => Date.now() - date.getTime() < retryWindowMs
/** Столько незавершённых возвратов за один круг фоновой проверки: остальные — на следующем */
const refundsPerRound = 50
/** Оплата без доступа, возврат которой начат и ещё не подтверждён провайдером */
const unfinishedRefund = and(
  eq(learnPayments.status, 'succeeded'),
  eq(learnPayments.refundStatus, 'pending'),
  isNull(learnPayments.accessId),
)
// Уведомления открыты без входа. Строка журнала о неизвестной операции — не чаще раза в 10 минут
// (с числом пропущенных), запросы к провайдеру по возвратам, которых мы не создавали (возврат из
// личного кабинета ЮKassa), — общим лимитом, а их отказы помнятся: иначе аноним с разных IP
// заставлял бы API ходить к провайдеру с ключами магазина и забивал журнал
const unknownLogMs = 10 * 60_000
const unknownRefundLookupsPerMinute = 30
const rejectedRefundMs = 10 * 60_000
const rejectedRefundsMax = 1000
const saleIs = (siteId: string, id: string) =>
  and(eq(learnPayments.id, id), eq(learnPayments.siteId, siteId))
export const abandonedPaymentReason = 'Провайдер не ответил на попытку оплаты, ученик начал новую'
export const changedTermsReason = 'Условия товара изменились до оплаты, ученик начал новую попытку'

type CheckoutTerms = Omit<LearnCheckoutInput, 'productId'>
type Product = NonNullable<Awaited<ReturnType<typeof sellableProduct>>>
// Ожидающий платёж повторяем, только если ученик платит ровно то, что сейчас видит в кабинете.
const sameTerms = (payment: Payment, product: Product, seen?: CheckoutTerms) =>
  payment.checkoutUnit === (seen?.unit ?? null) &&
  payment.checkoutLesson === (seen?.lesson ?? null) &&
  payment.courseId === product.courseId &&
  payment.moduleId === product.moduleId &&
  payment.unitId === product.unitId &&
  payment.title === product.title &&
  payment.priceKopecks === product.priceKopecks &&
  payment.durationDays === product.durationDays &&
  payment.currency === learnCurrency

export function learnPaymentsService(db: Db, provider: PaymentProvider, effects: PaymentEffects) {
  const apply = paymentState(db, effects, provider.id)
  const unknownLog = { at: -Infinity, skipped: 0 }
  function unknownNotification() {
    const now = Date.now()
    if (now - unknownLog.at < unknownLogMs) {
      unknownLog.skipped += 1
      return
    }
    const skipped = unknownLog.skipped ? ` (ещё ${unknownLog.skipped} с прошлой записи)` : ''
    unknownLog.at = now
    unknownLog.skipped = 0
    effects.log(`Продажи курсов: уведомление о неизвестной или несовпадающей операции${skipped}`)
  }
  const refundLookups = createRateLimiter({ max: unknownRefundLookupsPerMinute, windowMs: 60_000 })
  // id возврата → до какого времени не спрашивать о нём провайдера. Map в порядке добавления
  const rejectedRefunds = new Map<string, number>()
  function rejectRefund(id: string) {
    rejectedRefunds.delete(id)
    if (rejectedRefunds.size >= rejectedRefundsMax) {
      const oldest = rejectedRefunds.keys().next()
      if (!oldest.done) rejectedRefunds.delete(oldest.value)
    }
    rejectedRefunds.set(id, Date.now() + rejectedRefundMs)
  }

  /**
   * Стоит ли спрашивать провайдера об операции из уведомления. Платёж — только тот, что создали
   * мы: ID провайдера сохраняется до того, как ученик получает страницу оплаты, так что оплатить
   * платёж без этой записи нельзя. Возврат может быть сделан в кабинете провайдера, его ID мы не
   * знаем — такие проверяются в пределах общего лимита. 'later' — лимит исчерпан
   */
  async function worthAsking(siteId: string, kind: 'payment' | 'refund', objectId: string) {
    const column =
      kind === 'payment' ? learnPayments.providerPaymentId : learnPayments.providerRefundId
    const [known] = await db
      .select({ id: learnPayments.id })
      .from(learnPayments)
      .where(
        and(
          eq(learnPayments.siteId, siteId),
          eq(learnPayments.provider, provider.id),
          eq(column, objectId),
        ),
      )
      .limit(1)
    if (known) return 'yes' as const
    if (kind === 'payment') return 'no' as const
    // Уже учтённый возврат (частичный из кабинета провайдера): повтор уведомления — без лимита
    const [counted] = await db
      .select({ id: learnPaymentRefunds.id })
      .from(learnPaymentRefunds)
      .where(
        and(
          eq(learnPaymentRefunds.siteId, siteId),
          eq(learnPaymentRefunds.provider, provider.id),
          eq(learnPaymentRefunds.providerRefundId, objectId),
        ),
      )
      .limit(1)
    if (counted) return 'yes' as const
    const until = rejectedRefunds.get(objectId)
    if (until !== undefined && until > Date.now()) return 'no' as const
    return refundLookups.take('unknown').allowed ? ('yes' as const) : ('later' as const)
  }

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

  function shopInfo(siteId: string) {
    const now = Date.now()
    const cached = shops.get(siteId)
    if (cached && cached.expires > now) return cached.info
    const info = readShopInfo(siteId)
    shops.set(siteId, { expires: now + 60_000, info })
    return info
  }

  /** Не чаще раза в pollDelayMs: соседние запросы ученика и админки не дёргают провайдера */
  async function claimCheck(payment: Payment, condition: SQL | undefined) {
    const now = new Date()
    const [claimed] = await db
      .update(learnPayments)
      .set({ lastCheckedAt: now })
      .where(
        and(
          saleIs(payment.siteId, payment.id),
          condition,
          or(
            isNull(learnPayments.lastCheckedAt),
            lte(learnPayments.lastCheckedAt, new Date(now.getTime() - pollDelayMs)),
          ),
        ),
      )
      .returning({ id: learnPayments.id })
    return Boolean(claimed)
  }

  async function pollPayment(payment: Payment) {
    if (!payment.providerPaymentId || payment.provider !== provider.id) return payment
    if (payment.status === 'succeeded') return retryClosedSale(payment)
    if (payment.status !== 'pending') return payment
    if (!(await claimCheck(payment, eq(learnPayments.status, 'pending')))) return payment
    const remote = await provider.getPayment(payment.providerPaymentId).catch(providerFailure)
    if (!remote) return payment
    const current = (await apply(payment, { remote })) ?? payment
    // Сбой возврата повторит следующее уведомление или следующий опрос (retryClosedSale), ученик
    // пока увидит, что возврат оформляется.
    return (await refundClosedSale(current).catch(providerFailure)) ?? current
  }

  // Автовозврат зарезервирован, но провайдер не ответил или ещё не завершил его. Доводим при каждом
  // опросе платежа (страница /pay, карточка в кабинете) и в фоновой проверке (checkRefunds), не
  // чаще раза в pollDelayMs.
  async function retryClosedSale(payment: Payment) {
    if (payment.accessId || payment.refundStatus !== 'pending') return payment
    if (!(await claimCheck(payment, unfinishedRefund))) return payment
    return (await refundClosedSale(payment).catch(providerFailure)) ?? payment
  }

  /** Возврат за сутки не завершён: дальше его судьбу выясняет владелец. Одно письмо на возврат */
  async function reportStuckRefund({ siteId, id }: Payment) {
    const now = new Date()
    const reported = await db.transaction(async (tx) => {
      const [stuck] = await tx
        .update(learnPayments)
        .set({ refundNoticeAt: now })
        .where(
          and(
            saleIs(siteId, id),
            unfinishedRefund,
            isNull(learnPayments.refundNoticeAt),
            lte(learnPayments.refundRequestedAt, new Date(now.getTime() - retryWindowMs)),
          ),
        )
        .returning()
      if (stuck) await queueNoAccessMail(tx, effects, stuck, now, 'stuck')
      return Boolean(stuck)
    })
    if (!reported) return
    effects.log('Продажи курсов: возврат не завершён за сутки, владельцу ушло письмо')
    effects.wake()
  }

  function providerFailure(error: unknown): undefined {
    if (!(error instanceof PaymentProviderError)) throw error
    return undefined
  }

  async function settle(key: Payment, observation: Parameters<typeof apply>[1]) {
    const payment = await apply(key, observation)
    return payment && (await refundClosedSale(payment))
  }

  // Доступ не выдан (grantPaymentAccess: материал закрыли, ученика нет, такой доступ уже куплен), и
  // возврат зарезервирован вместе с подтверждением оплаты. Здесь только доводим его до провайдера,
  // повтор уведомления продолжит тот же возврат. Старые продажи без доступа сами по себе возврат не
  // запускают.
  async function refundClosedSale(payment: Payment) {
    if (payment.status !== 'succeeded' || payment.accessId || payment.refundStatus !== 'pending')
      return payment
    // 'check', а не 'request': возврат уже зарезервирован. Если его тем временем отклонили, новый
    // начинает только владелец
    const result = await refund(payment.siteId, payment.id, 'check', true)
    return result.kind === 'ready' ? result.payment : payment
  }

  // Ожидающий платёж с ID провайдера сверяем перед повтором: магазин мог смениться, а
  // попытка — истечь. undefined — старую попытку повторять нельзя, нужна новая.
  async function reusablePayment(payment: Payment & { providerPaymentId: string }) {
    try {
      const remote = await provider.getPayment(payment.providerPaymentId)
      if (!matchesRemote(payment, remote)) return undefined
      const applied = (await apply(payment, { remote })) ?? payment
      // Сбой возврата не должен вернуть ученику страницу уже проведённой оплаты.
      const current = (await refundClosedSale(applied).catch(providerFailure)) ?? applied
      return current.status === 'canceled' ? undefined : current
    } catch (error) {
      if (!(error instanceof PaymentProviderError)) throw error
      return error.kind === 'not_found' ? undefined : payment
    }
  }

  function openPayment(
    input: {
      siteId: string
      studentId: string
      productId: string
      appUrl: string
      seen?: CheckoutTerms
      test: boolean | null
    },
    skip?: string,
  ) {
    const { siteId, studentId, productId, appUrl, seen, test } = input
    return db.transaction(async (tx) => {
      if (!(await lockStudent(tx, siteId, studentId))) return { kind: 'missing' } as const
      const product = await sellableProduct(tx, siteId, productId)
      if (!product) return { kind: 'missing' } as const
      // Ученик платит за то, что видел: товар правили, пока была открыта вкладка, — не продаём
      // по новым условиям молча. Смену цены ЮKassa покажет, а срок и другой материал ученик узнал
      // бы только после. Цена и срок отдельно — для вкладок, которые версию ещё не присылают
      if (
        (seen?.version !== undefined && seen.version !== purchaseVersion(product, test)) ||
        (seen?.priceKopecks !== undefined && seen.priceKopecks !== product.priceKopecks) ||
        (seen?.durationDays !== undefined && seen.durationDays !== product.durationDays) ||
        (seen?.unit !== undefined && !(await productOpensUnit(tx, product, seen.unit, seen.lesson)))
      )
        return { kind: 'terms_changed' } as const
      if (await lifetimePaidAccess(tx, studentId, product))
        return { kind: 'access_exists' } as const
      // Даже две ещё не оплаченные страницы опасны: после бессрочной оплаты срок уже не прибавится.
      const [other] = await tx
        .select()
        .from(learnPayments)
        .where(
          and(
            eq(learnPayments.studentId, studentId),
            eq(learnPayments.courseId, product.courseId),
            eq(learnPayments.status, 'pending'),
            product.unitId
              ? eq(learnPayments.unitId, product.unitId)
              : isNull(learnPayments.unitId),
            product.moduleId
              ? eq(learnPayments.moduleId, product.moduleId)
              : isNull(learnPayments.moduleId),
            product.durationDays === null
              ? isNotNull(learnPayments.durationDays)
              : isNull(learnPayments.durationDays),
            or(
              isNotNull(learnPayments.providerPaymentId),
              sql`coalesce(${learnPayments.lastCheckedAt}, ${learnPayments.createdAt}) > ${new Date(Date.now() - openingWindowMs).toISOString()}::timestamptz`,
            ),
          ),
        )
        .limit(1)
      if (other) return { kind: 'other_pending', payment: other } as const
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
      const terms = pending && sameTerms(pending, product, seen)
      if (
        pending &&
        pending.id !== skip &&
        terms &&
        (pending.providerPaymentId || isFresh(pending.createdAt))
      ) {
        // Повторный запрос с тем же ключом снова занимает окно, даже если попытка начата давно.
        if (!pending.providerPaymentId)
          await tx
            .update(learnPayments)
            .set({ lastCheckedAt: new Date() })
            .where(saleIs(siteId, pending.id))
        return { kind: 'ready', payment: pending } as const
      }
      if (pending && !pending.providerPaymentId) {
        // Без ID провайдера ученик не получал страницу оплаты, поэтому заплатить по этой
        // попытке нельзя. После суток ключ идемпотентности уже не защищает от второго платежа.
        await tx
          .update(learnPayments)
          .set({
            status: 'canceled',
            cancellationReason: terms ? abandonedPaymentReason : changedTermsReason,
          })
          .where(
            and(
              saleIs(siteId, pending.id),
              eq(learnPayments.status, 'pending'),
              isNull(learnPayments.providerPaymentId),
            ),
          )
      }
      // Попытку с ID провайдера оставляем ожидать: если ученик всё же оплатит её в другой
      // вкладке, уведомление выдаст доступ.
      const { courseId, moduleId, unitId, title, priceKopecks, durationDays } = product
      const id = crypto.randomUUID()
      const [row] = await tx
        .insert(learnPayments)
        .values({
          id,
          siteId,
          studentId,
          productId,
          checkoutUnit: seen?.unit,
          checkoutLesson: seen?.lesson,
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
      if (!row) throw new Error('Попытка оплаты не записана')
      return { kind: 'ready', payment: row } as const
    })
  }

  /**
   * Полный возврат. `check` только уточняет уже начатый возврат: устаревшая вкладка админки не
   * должна создать новый, если провайдер отклонил прошлый. `automatic` — возврат оплаты без
   * доступа, который начал сам кабинет: об отказе провайдера владельцу уходит письмо.
   */
  async function refund(
    siteId: string,
    id: string,
    mode: 'request' | 'check' = 'request',
    automatic = false,
  ) {
    const [row] = await db.select().from(learnPayments).where(saleIs(siteId, id))
    if (!row) return { kind: 'missing' } as const
    if (row.status === 'refunded') return { kind: 'ready', payment: row } as const
    if (mode === 'check' && row.refundStatus !== 'pending')
      return { kind: 'ready', payment: row } as const
    // Тестовый платёж при ключах боевого магазина: боевой магазин его не знает, и запрос возврата
    // завис бы в ожидании. Отказываем сразу и снимаем резерв, который не дошёл до провайдера
    if (row.test === true && !row.providerRefundId && (await shopInfo(siteId)).test === false) {
      if (row.refundStatus === 'pending')
        await db
          .update(learnPayments)
          .set({ refundStatus: 'canceled' })
          .where(
            and(
              saleIs(siteId, id),
              eq(learnPayments.refundStatus, 'pending'),
              isNull(learnPayments.providerRefundId),
            ),
          )
      return { kind: 'test_shop' } as const
    }
    const reserved = await db.transaction(async (tx) => {
      const payment = await lockPayment(tx, row)
      if (payment?.status === 'refunded') return { payment, settled: true }
      if (
        !payment ||
        payment.provider !== provider.id ||
        payment.status !== 'succeeded' ||
        !payment.providerPaymentId
      )
        return undefined
      if (payment.refundStatus === 'pending' && payment.refundId) return { payment, settled: false }
      if (mode === 'check') return { payment, settled: true }
      const [saved] = await tx
        .update(learnPayments)
        .set({
          refundId: crypto.randomUUID(),
          refundRequestedAt: new Date(),
          refundStatus: 'pending',
          refundNoticeAt: null,
          providerRefundId: null,
        })
        .where(saleIs(siteId, id))
        .returning()
      return saved && { payment: saved, settled: false }
    })
    if (!reserved) return { kind: 'unavailable' } as const
    if (reserved.settled) return { kind: 'ready', payment: reserved.payment } as const
    const pending = reserved.payment
    const { refundId, refundRequestedAt, providerPaymentId, providerRefundId } = pending
    if (!refundId || !refundRequestedAt || !providerPaymentId)
      return { kind: 'unavailable' } as const
    if (!providerRefundId && !isFresh(refundRequestedAt))
      return { kind: 'needs_confirmation' } as const
    // Часть могли уже вернуть в кабинете провайдера: из админки возвращаем остаток
    const remaining = pending.priceKopecks - (await refundedKopecks(db, pending.id))
    try {
      const remote = providerRefundId
        ? await provider.getRefund(providerRefundId)
        : await provider.createRefund({
            refundId,
            providerPaymentId,
            amount: { ...paymentAmount(pending), kopecks: remaining },
          })
      if (providerRefundId && remote.id !== providerRefundId)
        throw new PaymentProviderError('unavailable')
      const payment = await apply(pending, { refund: remote, requestId: refundId })
      if (!payment) throw new PaymentProviderError('unavailable')
      return { kind: 'ready', payment } as const
    } catch (error) {
      if (error instanceof PaymentProviderError && error.kind === 'rejected' && !providerRefundId) {
        const notified = await db.transaction(async (tx) => {
          const [canceled] = await tx
            .update(learnPayments)
            .set({ refundStatus: 'canceled' })
            .where(
              and(
                saleIs(siteId, id),
                eq(learnPayments.status, 'succeeded'),
                eq(learnPayments.refundStatus, 'pending'),
                eq(learnPayments.refundId, refundId),
                isNull(learnPayments.providerRefundId),
              ),
            )
            .returning()
          // Деньги у магазина, доступа у ученика нет, повторять возврат кабинет не будет: без
          // письма владелец узнал бы об этом, только заметив карточку в «Продажах»
          if (!automatic || !canceled || canceled.accessId) return false
          await queueNoAccessMail(tx, effects, canceled, new Date(), 'rejected')
          return true
        })
        if (notified) {
          effects.log('Продажи курсов: автоматический возврат отклонён, владельцу ушло письмо')
          effects.wake()
        }
      }
      throw error
    }
  }

  return {
    provider,
    shopInfo,
    async checkout(input: {
      site: { id: string; settings: unknown }
      studentId: string
      productId: string
      seen?: CheckoutTerms
      siteUrl?: string
      appUrl: string
    }) {
      const { site, studentId, productId, seen, siteUrl, appUrl } = input
      const siteId = site.id
      if (!salesOfferUrl(site, siteUrl, await salesSettings(db, siteId)))
        return { kind: 'no_offer' } as const
      // До транзакции: режим магазина спрашивают у провайдера, под замком ученика этого не делаем
      const test = seen?.version === undefined ? null : (await shopInfo(siteId)).test
      const open = { siteId, studentId, productId, appUrl, seen, test }
      let opened = await openPayment(open)
      if (opened.kind === 'other_pending' && opened.payment.providerPaymentId) {
        const current = await reusablePayment({
          ...opened.payment,
          providerPaymentId: opened.payment.providerPaymentId,
        })
        if (current?.status !== 'pending') opened = await openPayment(open)
      }
      if (opened.kind === 'ready' && opened.payment.providerPaymentId) {
        const reused = await reusablePayment({
          ...opened.payment,
          providerPaymentId: opened.payment.providerPaymentId,
        })
        if (reused) return { kind: 'ready', payment: reused } as const
        opened = await openPayment(open, opened.payment.id)
        // Параллельный запрос уже открыл новую попытку у провайдера: отдаём её.
        if (opened.kind === 'ready' && opened.payment.providerPaymentId)
          return { kind: 'ready', payment: await pollPayment(opened.payment) } as const
      }
      if (opened.kind !== 'ready') return opened
      const payment = opened.payment
      try {
        const remote = await provider.createPayment({
          paymentId: payment.id,
          amount: paymentAmount(payment),
          // Срок — в описании: ЮKassa показывает его до подтверждения оплаты
          description: `${payment.title} · ${learnTerm(payment.durationDays)}`,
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

    /**
     * Ручная сверка ожидающего платежа из «Продаж»: уведомление могло не дойти, а ученик —
     * не вернуться на /pay. Ошибку провайдера не гасим: владелец должен увидеть, что сверка не
     * удалась. `not_found` — провайдер не знает платёж, обычно после смены магазина
     */
    async checkPayment(siteId: string, id: string) {
      const [row] = await db.select().from(learnPayments).where(saleIs(siteId, id))
      if (!row) return { kind: 'missing' } as const
      if (row.status !== 'pending' || !row.providerPaymentId || row.provider !== provider.id)
        return { kind: 'ready', payment: row } as const
      if (!(await claimCheck(row, eq(learnPayments.status, 'pending'))))
        return { kind: 'ready', payment: row } as const
      try {
        const remote = await provider.getPayment(row.providerPaymentId)
        if (!matchesRemote(row, remote)) return { kind: 'not_found' } as const
        const current = (await apply(row, { remote })) ?? row
        const payment = (await refundClosedSale(current).catch(providerFailure)) ?? current
        return { kind: 'ready', payment } as const
      } catch (error) {
        if (error instanceof PaymentProviderError && error.kind === 'not_found')
          return { kind: 'not_found' } as const
        throw error
      }
    },

    /**
     * Уведомление провайдера: сверить операцию у него и применить. 'retry' — проверить сейчас
     * нельзя (лимит), провайдер должен прислать уведомление повторно
     */
    async notification(siteId: string, event: string, objectId: string): Promise<'ok' | 'retry'> {
      const kind = provider.notificationKind(event)
      if (!kind) return 'ok'
      const ask = await worthAsking(siteId, kind, objectId)
      if (ask === 'later') return 'retry'
      if (ask === 'no') return 'ok'
      try {
        const refund = kind === 'refund' ? await provider.getRefund(objectId) : undefined
        if (refund && (refund.id !== objectId || refund.status !== 'succeeded')) {
          rejectRefund(objectId)
          unknownNotification()
          return 'ok'
        }
        const remoteId = refund?.providerPaymentId ?? objectId
        const remote = await provider.getPayment(remoteId)
        const id = Uuid().safeParse(remote.paymentId).data
        const [row] = id ? await db.select().from(learnPayments).where(saleIs(siteId, id)) : []
        if (
          !row ||
          remote.id !== remoteId ||
          (refund && remote.status !== 'succeeded') ||
          row.provider !== provider.id ||
          !matchesRemote(row, remote)
        ) {
          if (kind === 'refund') rejectRefund(objectId)
          unknownNotification()
          return 'ok'
        }
        if (!(await settle(row, { remote, refund }))) unknownNotification()
        return 'ok'
      } catch (error) {
        if (!(error instanceof PaymentProviderError) || error.kind !== 'not_found') throw error
        if (kind === 'refund') rejectRefund(objectId)
        unknownNotification()
        return 'ok'
      }
    },

    refund,

    /**
     * Круг фоновой проверки: возвраты оплат без доступа доводим до конца, даже если уведомление
     * провайдера не пришло, а ученик закрыл страницу оплаты. Остановка (signal) — между платежами:
     * иначе при молчащем провайдере API ждал бы весь круг. Остальные возьмёт следующий круг
     */
    async checkRefunds(signal?: AbortSignal) {
      const unfinished = await db
        .select()
        .from(learnPayments)
        .where(and(eq(learnPayments.provider, provider.id), unfinishedRefund))
        .orderBy(sql`${learnPayments.lastCheckedAt} asc nulls first`)
        .limit(refundsPerRound)
      for (const payment of unfinished) {
        if (signal?.aborted) return
        await retryClosedSale(payment)
        await reportStuckRefund(payment)
      }
    },
  }
}

export type LearnPaymentsService = ReturnType<typeof learnPaymentsService>
