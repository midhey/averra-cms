import { formatLearnPrice, type LearnCabinetTheme, type Theme } from '@averra/schema'
import { themeToCss } from '@averra/tokens'
import { eq } from 'drizzle-orm'
import { html, raw } from 'hono/html'
import type { Db } from '../../db/client'
import { learnCourses, learnUnits } from '../../db/schema'
import type { Payment } from './payment-access'
import { paymentPageCss } from './payment-page-css'
import { learnRepo } from './repo'

export async function paymentLinks(db: Db, payment: Payment, appUrl: string) {
  const [row] = await db
    .select({ slug: learnCourses.slug })
    .from(learnCourses)
    .where(eq(learnCourses.id, payment.courseId))
  const [unit] = payment.unitId
    ? await db
        .select({ key: learnUnits.key })
        .from(learnUnits)
        .where(eq(learnUnits.id, payment.unitId))
    : []
  if (!row) return { start: appUrl, retry: appUrl }
  const { slug } = row
  const url = new URL(`courses/${slug}`, appUrl)
  if (payment.moduleId) url.hash = payment.moduleId
  const course = await learnRepo(db).publishedCourse(
    payment.siteId,
    slug,
    payment.studentId ?? undefined,
  )
  const lessons =
    course?.units
      .filter(({ id, moduleId }) =>
        payment.unitId ? id === unit?.key : !payment.moduleId || payment.moduleId === moduleId,
      )
      .flatMap((unit) => unit.lessons) ?? []
  const open =
    lessons.find(({ access, granted }) => access === 'locked' && granted) ??
    lessons.find(({ access }) => access === 'free')
  const locked = lessons.find(({ access, granted }) => access === 'locked' && !granted)
  const lessonLink = (id: string | undefined) =>
    id ? new URL(`courses/${slug}/lessons/${id}`, appUrl).href : url.href
  return { start: lessonLink(open?.id), retry: lessonLink(locked?.id) }
}

type PaymentBrand = NonNullable<LearnCabinetTheme['brand']>

/**
 * Логотип школы — как в шапке кабинета и справочника: картинка из бренда или имя текстом.
 * Текстовый логотип с росчерком здесь остаётся текстом: CSS LogoText на эту страницу не идёт
 */
function paymentBrand(brand: PaymentBrand | undefined, siteName: string, home: string) {
  const text = brand?.text ?? siteName
  if (brand?.imageOnly && brand.logoUrl)
    return html`<a class="brand" href="${home}"><img src="${brand.logoUrl}" alt="${text}" data-image-only /></a>`
  return html`<a class="brand" href="${home}">
    ${brand?.logoUrl && !brand.imageOnly ? html`<img src="${brand.logoUrl}" alt="" />` : ''}
    <span>${text}</span>
  </a>`
}

export function paymentPage(data: {
  siteName: string
  theme: Theme
  /** Бренд школы (learnSiteBrand): логотип в шапке страницы */
  brand?: PaymentBrand | undefined
  home: string
  title: string
  mark: string
  detail: string
  product?: string
  action?: { label: string; href: string }
  waiting?: boolean
  /** Сразу перейти по адресу этого же сайта (переход без JavaScript) */
  refreshTo?: string
}) {
  return html`<!doctype html>
    <html lang="ru">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="robots" content="noindex, nofollow" />
        <meta name="referrer" content="no-referrer" />
        ${data.waiting ? html`<meta http-equiv="refresh" content="5" />` : ''}
        ${data.refreshTo ? html`<meta http-equiv="refresh" content="0;url=${data.refreshTo}" />` : ''}
        <title>${data.title} · ${data.siteName}</title>
        <style>${raw(themeToCss(data.theme) + paymentPageCss)}</style>
      </head>
      <body>
        <header>${paymentBrand(data.brand, data.siteName, data.home)}</header>
        <main>
          <section aria-labelledby="payment-title">
            <span class="mark" aria-hidden="true">${data.mark}</span>
            <h1 id="payment-title">${data.title}</h1>
            ${data.product ? html`<strong>${data.product}</strong>` : ''}
            <p>${data.detail}</p>
            ${data.action ? html`<a class="primary" href="${data.action.href}">${data.action.label}</a>` : ''}
            <a href="${data.home}">К курсам</a>
          </section>
        </main>
      </body>
    </html>`
}

export function paymentPageState(
  payment: Payment,
  access: { expiresAt: Date | null } | undefined,
  links: Awaited<ReturnType<typeof paymentLinks>>,
) {
  const product = `${payment.title} · ${formatLearnPrice(payment.priceKopecks)}`
  if (payment.status === 'pending')
    return {
      product,
      title: 'Ждём подтверждения оплаты',
      mark: '…',
      waiting: true,
      detail:
        'Страница обновится сама. Когда банк подтвердит платёж, откроется доступ и мы пришлём письмо.',
      action: { label: 'Обновить статус', href: `/pay/${payment.id}` },
    }
  if (payment.status === 'canceled')
    return {
      product,
      title: 'Платёж отменён',
      mark: '×',
      detail: 'Попробуй оплатить ещё раз или выбери другой способ.',
      action: { label: 'Попробовать снова', href: links.retry },
    }
  if (payment.status === 'refunded')
    return {
      product,
      title: 'Возврат подтверждён',
      mark: '↶',
      detail: 'Срок доступа пересчитан с учётом возврата.',
    }
  if (!access && payment.refundStatus === 'pending')
    return {
      product,
      title: 'Оформляем возврат',
      mark: '↶',
      detail:
        'Материал сняли с продажи, пока шла оплата, или он уже куплен. Деньги вернутся тем же способом, мы пришлём письмо.',
    }
  // Оплата прошла, доступа нет: автоматический возврат не удался, его не было у продаж прежней
  // версии или выдачу забрали вручную. Причину ученику не называем — она бывает разной, а
  // «Оплата подтверждена» здесь ввела бы его в заблуждение
  if (!access)
    return {
      product,
      title: 'Доступ не открыт',
      mark: '!',
      detail:
        'Оплата прошла, но доступ по ней не открыт. Преподаватель свяжется с тобой, чтобы открыть доступ или вернуть оплату.',
    }
  if (access.expiresAt && access.expiresAt.getTime() <= Date.now())
    return {
      product,
      title: 'Срок доступа истёк',
      mark: '✓',
      detail: 'Оплата подтверждена. Можно выбрать новый срок доступа.',
      action: { label: 'Выбрать доступ', href: links.retry },
    }
  const term = access.expiresAt
    ? `Доступ до ${new Intl.DateTimeFormat('ru-RU', { dateStyle: 'long', timeZone: 'UTC' }).format(access.expiresAt)}`.replace(
        /\.?$/,
        '.',
      ) // «2027 г.» уже с точкой
    : 'Доступ открыт бессрочно.'
  return {
    product,
    title: 'Доступ открыт',
    mark: '✓',
    detail: `${term} Чек пришлёт преподаватель на почту.`,
    action: { label: 'Начать', href: links.start },
  }
}
