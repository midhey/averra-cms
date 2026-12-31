import {
  LearnCheckoutInput,
  LearnCourseParams,
  LearnPaymentNotification,
  LearnPaymentParams,
  LearnProductQuery,
} from '@averra/schema'
import { getIP } from 'better-auth/api'
import { type Context, Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { createMiddleware } from 'hono/factory'
import { forbidden, notFound, unauthorized } from '../../auth/middleware'
import { PaymentProviderError } from '../../payments/provider'
import { createRateLimiter } from '../../rate-limit'
import { validate } from '../../validate'
import { publishedTheme } from '../shared/stored-theme'
import { sitesRepo } from '../sites/repo'
import { learnSiteBrand } from './cabinet-theme'
import { paymentLinks, paymentPage, paymentPageState } from './payment-page'
import type { LearnPaymentsService } from './payments'
import { productsRepo, purchaseVersion, salesOfferUrl, salesSettings } from './products-repo'
import type { LearnStudentDeps } from './student-routes'

export const salesNotFound = () => notFound('Продажи курсов недоступны')
export function providerUnavailable() {
  return {
    error: {
      code: 'payment_unavailable',
      message: 'Не удалось подтвердить операцию у платёжного провайдера. Повторите попытку позже',
    },
  }
}

function privateResponse(c: Context) {
  c.header('Cache-Control', 'private, no-store')
  c.header('Vary', 'Cookie')
}

const limitedBody = bodyLimit({
  maxSize: 16 * 1024,
  onError: (c) =>
    c.json({ error: { code: 'too_large', message: 'Тело запроса слишком большое' } }, 413),
})

export function learnPaymentRoutes(
  { db, learnAuth, siteUrl }: LearnStudentDeps,
  service?: LearnPaymentsService,
) {
  const sites = sitesRepo(db)
  const products = productsRepo(db)
  const appUrl = learnAuth && new URL('./', learnAuth.loginUrl).href
  const checkoutLimit = createRateLimiter({ max: 10, windowMs: 60_000 })
  const notifyLimit = createRateLimiter({ max: 120, windowMs: 60_000 })
  const enabled = createMiddleware(async (c, next) =>
    service ? next() : c.json(salesNotFound(), 404),
  )
  return new Hono()
    .use('/courses/:slug/products', enabled)
    .use('/payments', enabled)
    .use('/payments/*', enabled)
    .get(
      '/courses/:slug/products',
      validate('param', LearnCourseParams),
      validate('query', LearnProductQuery),
      async (c) => {
        c.header('Cache-Control', 'no-store')
        if (!service || !learnAuth) return c.json(salesNotFound(), 404)
        const site = await sites.installationSite()
        if (!site) return c.json(salesNotFound(), 404)
        const { slug } = c.req.valid('param')
        const { unit } = c.req.valid('query')
        const rows = await products.forCourse(site.id, slug, unit)
        const offerUrl = salesOfferUrl(site, siteUrl, await salesSettings(db, site.id))
        const test = offerUrl && rows.length ? (await service.shopInfo(site.id)).test : null
        const items = rows.map(({ product, ...titles }) => {
          const { id, title, priceKopecks, durationDays, moduleId } = product
          const version = purchaseVersion(product, test)
          return { id, title, priceKopecks, durationDays, moduleId, ...titles, version }
        })
        return c.json({ items, offerUrl, test }, 200)
      },
    )
    .post('/payments', limitedBody, validate('json', LearnCheckoutInput), async (c) => {
      privateResponse(c)
      if (!service || !learnAuth || !appUrl) return c.json(salesNotFound(), 404)
      if (c.req.header('origin') !== learnAuth.origin)
        return c.json(forbidden('Запрос пришёл не из кабинета ученика'), 403)
      const site = await sites.installationSite()
      const student = site && (await learnAuth.student(c.req.raw, site.id))
      if (!site || !student) return c.json(unauthorized(), 401)
      const rate = checkoutLimit.take(student.id)
      if (!rate.allowed) {
        c.header('Retry-After', String(Math.ceil(rate.retryAfterMs / 1000)))
        return c.json(
          {
            error: {
              code: 'rate_limited',
              message: 'Слишком много попыток оплаты. Повторите позже',
            },
          },
          429,
        )
      }
      try {
        const { productId, ...seen } = c.req.valid('json')
        const result = await service.checkout({
          site,
          studentId: student.id,
          productId,
          seen,
          siteUrl,
          appUrl,
        })
        if (result.kind === 'no_offer') return c.json(salesNotFound(), 404)
        if (result.kind === 'missing') return c.json(notFound('Товар недоступен'), 404)
        if (result.kind === 'terms_changed')
          return c.json(
            {
              error: {
                code: 'payment_terms_changed',
                message: 'Условия покупки изменились. Проверь их и оплати снова',
              },
            },
            409,
          )
        if (result.kind === 'other_pending')
          return c.json(
            {
              error: {
                code: 'payment_pending',
                message: 'Уже идёт оплата на другой срок. Попробуй позже',
              },
            },
            409,
          )
        if (result.kind === 'access_exists')
          return c.json(
            {
              error: {
                code: 'access_exists',
                message: 'Бессрочный доступ к этому материалу уже есть. Обнови страницу',
              },
            },
            409,
          )
        const { id, status, confirmationUrl, returnUrl } = result.payment
        return c.json({ id, status, confirmationUrl, returnUrl }, 200)
      } catch (error) {
        if (error instanceof PaymentProviderError) return c.json(providerUnavailable(), 503)
        throw error
      }
    })
    .get('/payments/:paymentId', validate('param', LearnPaymentParams), async (c) => {
      privateResponse(c)
      if (!service || !learnAuth) return c.json(salesNotFound(), 404)
      const site = await sites.installationSite()
      const student = site && (await learnAuth.student(c.req.raw, site.id))
      if (!site || !student) return c.json(unauthorized(), 401)
      const result = await service.studentPayment(
        site.id,
        student.id,
        c.req.valid('param').paymentId,
      )
      if (!result) return c.json(notFound('Платёж не найден'), 404)
      const { id, title, priceKopecks, status, currency } = result.payment
      return c.json(
        { id, title, priceKopecks, status, currency, access: result.access ?? null },
        200,
      )
    })
    .get('/payments/:paymentId/page', validate('param', LearnPaymentParams), async (c) => {
      privateResponse(c)
      if (!service || !learnAuth || !appUrl) return c.json(salesNotFound(), 404)
      const site = await sites.installationSite()
      if (!site) return c.json(salesNotFound(), 404)
      const id = c.req.valid('param').paymentId
      // Логотип школы в шапке — как в кабинете, а не одно имя текстом
      const { brand } = await learnSiteBrand(db, site)
      const data = { siteName: site.name, theme: publishedTheme(site), home: appUrl, brand }
      const student = await learnAuth.student(c.req.raw, site.id)
      if (!student && c.req.query('back') === undefined) {
        // ЮKassa возвращает ученика со своего домена, а cookie кабинета — SameSite=Strict:
        // при переходе с чужого сайта браузер её не шлёт. Переход со своей же страницы уже
        // «свой», поэтому один раз перезагружаем адрес — и ученик виден
        return c.html(
          paymentPage({
            ...data,
            title: 'Проверяем оплату',
            mark: '…',
            detail: 'Секунду, открываем страницу оплаты.',
            action: { label: 'Открыть', href: `/pay/${id}?back` },
            refreshTo: `/pay/${id}?back`,
          }),
          200,
        )
      }
      if (!student) {
        const url = new URL(learnAuth.loginUrl)
        url.searchParams.set('next', `/pay/${id}`)
        return c.html(
          paymentPage({
            ...data,
            title: 'Войди, чтобы проверить оплату',
            mark: '→',
            detail: 'Используй ту же почту, с которой начал оплату.',
            action: { label: 'Войти в кабинет', href: url.href },
          }),
          401,
        )
      }
      const result = await service.studentPayment(site.id, student.id, id)
      if (!result)
        return c.html(
          paymentPage({
            ...data,
            title: 'Платёж не найден',
            mark: '×',
            detail: 'Проверь, что открыт аккаунт, с которого начиналась оплата.',
          }),
          404,
        )
      const { payment, access } = result
      const links =
        payment.status === 'succeeded' || payment.status === 'canceled'
          ? await paymentLinks(db, payment, appUrl)
          : { start: appUrl, retry: appUrl }
      return c.html(paymentPage({ ...data, ...paymentPageState(payment, access, links) }), 200)
    })
    .post(
      '/payments/notify/:provider',
      limitedBody,
      validate('json', LearnPaymentNotification),
      async (c) => {
        if (!service || service.provider.id !== c.req.param('provider'))
          return c.json(salesNotFound(), 404)
        const rate = notifyLimit.take(getIP(c.req.raw, {}) ?? 'no-trusted-ip')
        if (!rate.allowed)
          return c.json(
            { error: { code: 'rate_limited', message: 'Слишком много уведомлений' } },
            429,
          )
        const site = await sites.installationSite()
        if (!site) return c.json(salesNotFound(), 404)
        const { event, object } = c.req.valid('json')
        try {
          // Неизвестные возвраты проверяются общим лимитом: исчерпан — 429, и провайдер повторит
          // уведомление позже, а не потеряет его
          if ((await service.notification(site.id, event, object.id)) === 'retry')
            return c.json(
              { error: { code: 'rate_limited', message: 'Слишком много уведомлений' } },
              429,
            )
          return c.json({ ok: true }, 200)
        } catch (error) {
          if (error instanceof PaymentProviderError) return c.json(providerUnavailable(), 500)
          throw error
        }
      },
    )
}
