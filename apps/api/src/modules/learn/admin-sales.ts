import {
  LearnAdminPaymentParams,
  LearnAdminProductParams,
  LearnProductInput,
  LearnReceiptInput,
  LearnSalesQuery,
  LearnSalesSettings,
  LearnSiteParams,
} from '@averra/schema'
import { eq } from 'drizzle-orm'
import { type Context, Hono } from 'hono'
import { type AuthEnv, forbidden, notFound, requireSite } from '../../auth/middleware'
import { learnSalesSettings, sites as siteRows } from '../../db/schema'
import { conflict } from '../../errors'
import { PaymentProviderError, type PaymentProviderInfo } from '../../payments/provider'
import { settingsChanged, settingsDiffer } from '../../settings-version'
import { draftVersionQuery, validate, validationError } from '../../validate'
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
  async function refundReply(
    c: Context<AuthEnv>,
    { siteId, paymentId }: { siteId: string; paymentId: string },
    mode: 'request' | 'check',
  ) {
    if (!service) return c.json(salesNotFound(), 404)
    try {
      const result = await service.refund(siteId, paymentId, mode)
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
      if (result.kind === 'test_shop')
        return c.json(
          {
            error: {
              code: 'refund_test_shop',
              message:
                'Платёж создан в тестовом магазине, а сейчас подключён боевой: вернуть его с текущими ключами нельзя. Деньги по тестовому платежу не списывались',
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
  }

  return (
    new Hono<AuthEnv>()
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
        const shop = await service?.shopInfo(siteId)
        return c.json(
          {
            ...settings,
            enabled: Boolean(service),
            provider: provider.label,
            providerId: provider.id,
            environmentKeys: provider.environmentKeys ?? [],
            shopId: shop?.shopId ?? null,
            test: shop?.test ?? null,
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
        draftVersionQuery,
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
          const { version } = c.req.valid('query')
          const changed = await db.transaction(async (tx) => {
            // Строки настроек может ещё не быть: два сохранения разводит строка сайта
            await tx
              .select({ id: siteRows.id })
              .from(siteRows)
              .where(eq(siteRows.id, siteId))
              .for('update')
            if (settingsDiffer(version, await salesSettings(tx, siteId), input)) return true
            await tx
              .insert(learnSalesSettings)
              .values({ siteId, ...input })
              .onConflictDoUpdate({ target: learnSalesSettings.siteId, set: input })
            return false
          })
          return changed ? c.json(settingsChanged(), 409) : c.json(input, 200)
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
        async (c) =>
          c.json(await sales.list(c.req.valid('param').siteId, c.req.valid('query')), 200),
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
          if (!row && c.req.valid('json').url) {
            const payment = await sales.detail(siteId, paymentId)
            if (payment?.status === 'succeeded' && !payment.student)
              return c.json(conflict('Ученик удалён. Отметьте чек без ссылки'), 409)
          }
          return row
            ? c.json({ ok: true }, 200)
            : c.json(notFound('Подтверждённая оплата не найдена'), 404)
        },
      )
      // Сверка ожидающего платежа у провайдера, если уведомление не дошло
      .post('/payments/:paymentId/check', validate('param', LearnAdminPaymentParams), async (c) => {
        if (!service) return c.json(salesNotFound(), 404)
        const { siteId, paymentId } = c.req.valid('param')
        try {
          const result = await service.checkPayment(siteId, paymentId)
          if (result.kind === 'missing') return c.json(notFound('Платёж не найден'), 404)
          if (result.kind === 'not_found')
            return c.json(
              {
                error: {
                  code: 'payment_not_found',
                  message:
                    'Провайдер не нашёл этот платёж. Возможно, он создан в другом магазине: проверьте его в кабинете провайдера',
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
      .post('/payments/:paymentId/refund', validate('param', LearnAdminPaymentParams), (c) =>
        refundReply(c, c.req.valid('param'), 'request'),
      )
      // Только уточняет начатый возврат: устаревшая вкладка не создаст новый после отказа провайдера.
      .post('/payments/:paymentId/refund/check', validate('param', LearnAdminPaymentParams), (c) =>
        refundReply(c, c.req.valid('param'), 'check'),
      )
  )
}
