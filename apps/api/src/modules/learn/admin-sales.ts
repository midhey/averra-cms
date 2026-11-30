import {
  LearnAdminPaymentParams,
  LearnAdminProductParams,
  LearnProductInput,
  LearnReceiptInput,
  LearnSalesQuery,
  LearnSalesSettings,
  LearnSiteParams,
} from '@averra/schema'
import { and, desc, eq, isNotNull } from 'drizzle-orm'
import { Hono } from 'hono'
import { type AuthEnv, forbidden, notFound, requireSite } from '../../auth/middleware'
import { learnPayments, learnSalesSettings } from '../../db/schema'
import {
  type PaymentProvider,
  PaymentProviderError,
  type PaymentProviderInfo,
} from '../../payments/provider'
import { validate, validationError } from '../../validate'
import { sitesRepo } from '../sites/repo'
import { providerUnavailable, salesNotFound } from './payment-routes'
import type { LearnPaymentsService } from './payments'
import { productsRepo, salesSettings } from './products-repo'
import { salesRepo } from './sales-repo'
import type { LearnStudentDeps } from './student-routes'

export function learnAdminSalesRoutes(
  { db, learnAuth }: LearnStudentDeps,
  provider: PaymentProviderInfo,
  service?: LearnPaymentsService,
) {
  const products = productsRepo(db)
  const sales = salesRepo(db)
  const sites = sitesRepo(db)
  let cachedShop: ReturnType<PaymentProvider['shopInfo']> | undefined
  let shopCheckedAt = 0
  async function shopInfo() {
    if (!service) return undefined
    if (!cachedShop || Date.now() - shopCheckedAt > 60_000) {
      cachedShop = service.provider.shopInfo()
      shopCheckedAt = Date.now()
    }
    try {
      return await cachedShop
    } catch (error) {
      if (error instanceof PaymentProviderError) return undefined
      throw error
    }
  }
  return new Hono<AuthEnv>()
    .use('*', requireSite(db, 'learn.sales'))
    .use('*', async (c, next) => {
      c.header('Cache-Control', 'private, no-store')
      const site = await sites.installationSite()
      if (!site || site.id !== c.req.param('siteId')?.toLowerCase())
        return c.json(salesNotFound(), 404)
      // Экран подключения нужен и до появления ключей. Операции продаж выключены целиком.
      if (!service && !(c.req.method === 'GET' && c.req.path.endsWith('/settings')))
        return c.json(salesNotFound(), 404)
      return next()
    })
    .get('/settings', validate('param', LearnSiteParams), async (c) => {
      const { siteId } = c.req.valid('param')
      const settings = await salesSettings(db, siteId)
      const shop = await shopInfo()
      const [last] =
        service && shop?.test === undefined
          ? await db
              .select({ test: learnPayments.test })
              .from(learnPayments)
              .where(
                and(
                  eq(learnPayments.siteId, siteId),
                  eq(learnPayments.provider, provider.id),
                  isNotNull(learnPayments.test),
                ),
              )
              .orderBy(desc(learnPayments.createdAt))
              .limit(1)
          : []
      return c.json(
        {
          ...settings,
          enabled: Boolean(service),
          provider: provider.label,
          providerId: provider.id,
          environmentKeys: provider.environmentKeys ?? [],
          shopId: shop?.shopId ?? null,
          test: shop?.test ?? last?.test ?? null,
          notificationUrl:
            learnAuth &&
            new URL(`/api/learn/app/payments/notify/${provider.id}`, learnAuth.origin).href,
        },
        200,
      )
    })
    .put(
      '/settings',
      validate('param', LearnSiteParams),
      validate('json', LearnSalesSettings),
      async (c) => {
        const { siteId } = c.req.valid('param')
        const input = c.req.valid('json')
        if (input.receiptMode !== 'manual')
          return c.json(
            validationError([
              { path: 'receiptMode', message: 'Доступна ручная регистрация чеков' },
            ]),
            400,
          )
        await db
          .insert(learnSalesSettings)
          .values({ siteId, ...input })
          .onConflictDoUpdate({ target: learnSalesSettings.siteId, set: input })
        return c.json(input, 200)
      },
    )
    .get('/products', validate('param', LearnSiteParams), async (c) => {
      const { siteId } = c.req.valid('param')
      return c.json(
        { items: await products.list(siteId), catalog: await products.catalog(siteId) },
        200,
      )
    })
    .post(
      '/products',
      validate('param', LearnSiteParams),
      validate('json', LearnProductInput),
      async (c) => {
        const row = await products.save(c.req.valid('param').siteId, c.req.valid('json'))
        return row ? c.json(row, 201) : c.json(notFound('Опубликованный материал не найден'), 404)
      },
    )
    .put(
      '/products/:productId',
      validate('param', LearnAdminProductParams),
      validate('json', LearnProductInput),
      async (c) => {
        const { siteId, productId } = c.req.valid('param')
        const row = await products.save(siteId, c.req.valid('json'), productId)
        return row
          ? c.json(row, 200)
          : c.json(notFound('Товар или опубликованный материал не найден'), 404)
      },
    )
    .delete('/products/:productId', validate('param', LearnAdminProductParams), async (c) => {
      const { siteId, productId } = c.req.valid('param')
      return (await products.archive(siteId, productId))
        ? c.json({ ok: true }, 200)
        : c.json(notFound('Товар не найден'), 404)
    })
    .get(
      '/payments',
      validate('param', LearnSiteParams),
      validate('query', LearnSalesQuery),
      async (c) => c.json(await sales.list(c.req.valid('param').siteId, c.req.valid('query')), 200),
    )
    .get('/payments/:paymentId', validate('param', LearnAdminPaymentParams), async (c) => {
      const { siteId, paymentId } = c.req.valid('param')
      const row = await sales.detail(siteId, paymentId)
      return row ? c.json(row, 200) : c.json(notFound('Платёж не найден'), 404)
    })
    .put(
      '/payments/:paymentId/receipt',
      validate('param', LearnAdminPaymentParams),
      validate('json', LearnReceiptInput),
      async (c) => {
        const { actor } = c.var
        if (actor.kind !== 'user') return c.json(forbidden('Чек отмечает участник сайта'), 403)
        const { siteId, paymentId } = c.req.valid('param')
        const row = await sales.markReceipt(
          siteId,
          paymentId,
          actor.user.id,
          c.req.valid('json').url,
        )
        return row
          ? c.json({ ok: true }, 200)
          : c.json(notFound('Подтверждённая оплата не найдена'), 404)
      },
    )
    .post('/payments/:paymentId/refund', validate('param', LearnAdminPaymentParams), async (c) => {
      if (!service) return c.json(salesNotFound(), 404)
      const { siteId, paymentId } = c.req.valid('param')
      try {
        const result = await service.refund(siteId, paymentId)
        if (result.kind === 'missing') return c.json(notFound('Платёж не найден'), 404)
        if (result.kind === 'unavailable')
          return c.json(
            {
              error: {
                code: 'refund_unavailable',
                message: 'Возврат доступен для подтверждённой оплаты',
              },
            },
            409,
          )
        if (result.kind === 'needs_confirmation')
          return c.json(
            {
              error: {
                code: 'refund_pending',
                message: 'Проверьте статус возврата в кабинете платёжного провайдера',
              },
            },
            409,
          )
        const { status, refundStatus } = result.payment
        return c.json({ status, refundStatus }, 200)
      } catch (error) {
        if (error instanceof PaymentProviderError) return c.json(providerUnavailable(), 503)
        throw error
      }
    })
}
