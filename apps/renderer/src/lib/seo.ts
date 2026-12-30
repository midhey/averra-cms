import {
  BusinessDay,
  canonicalElsewhere,
  canonicalPath,
  type Header,
  isPlaceholderText,
  isServicePageSlug,
  MAIN_PAGE_SLUG,
  type MediaFile,
  type MediaMap,
  mapUrl,
  NOT_FOUND_PAGE_SLUG,
  ogCardOf,
  ogCardVersion,
  type PageContent,
  pageCanonicalUrl,
  pageDocumentTitle,
  pageNoindex,
  pageTrail,
  SEARCH_SLUG,
  type StoredSiteSettings,
  siteLanguages,
  siteRobotsTxt,
  splitParagraphs,
  type Theme,
} from '@averra/schema'

// Всё, что сайт говорит поисковикам, соцсетям и аналитике: <head> страницы, robots.txt,
// sitemap.xml, манифест и JSON-LD. Чистые функции без astro:* — их проверяют тесты
// рендерера, а page.astro и эндпоинты только подставляют результат. Строки из настроек
// экранируются здесь: в HTML они попадают через set:html

export type SeoSite = {
  name: string
  /** Адрес сайта (https://домен) или null — тогда нет canonical, og:url, og:image и sitemap */
  url: string | null
  theme: Theme
  settings: Omit<StoredSiteSettings, 'learnReferenceSeo'>
  /** Опубликованная шапка: в ней включают поиск, и он занимает адрес /search */
  header: Pick<Header, 'search'> | null
}

export type SeoPage = {
  slug: string
  title: string
  content: PageContent
  /** Когда опубликована: lastmod в sitemap.xml */
  publishedAt?: string | null
  /** lastmod вместо publishedAt (SitePage). null — даты изменения не знаем, и её не пишем */
  modifiedAt?: string | null
  /** Рамка под содержимое API (кабинет, поиск), а не страница сайта */
  frame?: boolean
}

/** Текст и значения атрибутов в HTML */
export function escapeHtml(text: string) {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

export { canonicalPath }

/**
 * Заголовок во вкладке: SEO-заголовок целиком или заголовок по шаблону сайта (у главной — как есть)
 */
export const documentTitle = (site: SeoSite, page: SeoPage) =>
  pageDocumentTitle({ ...page, seo: page.content.seo }, site.settings.titleTemplate)

/**
 * Попадает ли страница в индекс: сайт не скрыт, у страницы нет noindex (страница-окно скрыта по
 * умолчанию — pageNoindex), это не страница 404 (её
 * показывают на чужих адресах, в поиске ей не место) и не страница со служебным адресом из старой
 * базы (/api/ закрыт в robots.txt, /500/ на сервере не открывается — RESERVED_PAGE_SLUGS)
 */
export const isIndexable = (site: SeoSite, page: SeoPage) =>
  !site.settings.hideFromSearch && isOpenPage(site, page)

const isOpenPage = (site: Pick<SeoSite, 'header'>, page: SeoPage) =>
  !pageNoindex(page.content) &&
  page.slug !== NOT_FOUND_PAGE_SLUG &&
  !isTakenByService(site, page.slug)

/**
 * Открывает ли сервер по этому адресу служебную часть вместо страницы. Поиск занимает только сам
 * /search и только включённый: иначе старые страницы /search и /search/… открываются как раньше, и
 * обновление не должно убирать их из поисковиков
 */
const isTakenByService = (site: Pick<SeoSite, 'header'>, slug: string) =>
  slug.split('/', 1)[0] === SEARCH_SLUG
    ? slug === SEARCH_SLUG && site.header?.search === true
    : isServicePageSlug(slug)

/**
 * Страница из тех, что перечисляют посетителям: карта сайта и поиск по сайту. Только канонические
 * адреса: страница, чей canonical указывает на другой, — не в списке. Общий запрет «Скрыть сайт от
 * поисковиков» сюда не входит: поиск по сайту работает и на сайте, который ещё готовят
 */
export const isListedPage = (site: Pick<SeoSite, 'url' | 'header'>, page: SeoPage) =>
  isOpenPage(site, page) &&
  !canonicalElsewhere({ slug: page.slug, seo: page.content.seo }, site.url)

/** Описание страницы: своё или сайта по умолчанию */
export const pageDescription = (site: SeoSite, page: SeoPage) =>
  page.content.seo?.description || site.settings.description

/** Ширина картинки для соцсетей: столько и больше просят VK, Telegram и Facebook */
const SOCIAL_WIDTH = 1200

/**
 * Вариант картинки для соцсетей: JPEG или PNG (их понимают все), иначе WebP. Самый узкий из тех,
 * что не уже 1200 px, а если таких нет — самый широкий
 */
export function socialImage(file: MediaFile) {
  const universal = file.variants.filter(
    (variant) => variant.format === 'jpeg' || variant.format === 'png',
  )
  const candidates = (
    universal.length > 0 ? universal : file.variants.filter((v) => v.format === 'webp')
  ).toSorted((a, b) => a.width - b.width)
  return candidates.find((variant) => variant.width >= SOCIAL_WIDTH) ?? candidates.at(-1)
}

const absolute = (site: SeoSite, path: string) =>
  site.url ? new URL(path, site.url).href : undefined

/** Размер карточки из заголовка: его рисует API (src/og) */
export const OG_CARD_SIZE = { width: 1200, height: 630 } as const

/** Файл карточки страницы в корне сайта: /og/<адрес>.png (главная — /og/index.png) */
export const ogCardPath = (slug: string) => `/og/${slug}.png`

/**
 * Нужна ли странице карточка из заголовка: своей картинки нет, картинки сайта нет, есть адрес
 * сайта (og:image — только абсолютный адрес), и это не страница 404 и не рамка кабинета
 * или поиска. Сборка кладёт такие
 * карточки в /og/, а <head> ссылается на них
 */
export function needsOgCard(site: SeoSite, page: SeoPage) {
  return (
    site.url !== null &&
    page.slug !== NOT_FOUND_PAGE_SLUG &&
    !page.frame &&
    !page.content.seo?.image &&
    !site.settings.ogImage
  )
}

/** Что нарисовано на карточке страницы: заголовок страницы, название и домен сайта, цвета темы */
export const pageOgCard = (site: SeoSite, page: SeoPage) =>
  ogCardOf({ title: page.title, siteName: site.name, siteUrl: site.url, theme: site.theme })

/**
 * Картинка страницы для соцсетей: своя, иначе сайта (вариант JPEG/PNG от 1200 px), иначе карточка
 * из заголовка. У карточки в адресе версия (?v=): заголовок поменяли — адрес другой, и соцсеть не
 * покажет закешированную старую
 */
function socialImageOf(site: SeoSite, page: SeoPage, media: MediaMap) {
  const mediaId = page.content.seo?.image?.mediaId ?? site.settings.ogImage
  const file = mediaId ? media[mediaId] : undefined
  const variant = file && socialImage(file)
  // Что на картинке (og:image:alt): своё описание из SEO страницы; у карточки из заголовка — сам
  // заголовок (он на ней и написан); у картинки без описания — ничего, а не имя файла
  const alt = page.content.seo?.imageAlt?.trim() ?? ''
  if (variant) {
    const url = absolute(site, variant.url)
    return url ? { url, width: variant.width, height: variant.height, alt } : undefined
  }
  if (!needsOgCard(site, page)) return undefined
  const path = `${ogCardPath(page.slug)}?v=${ogCardVersion(pageOgCard(site, page))}`
  const url = absolute(site, path)
  return url ? { url, ...OG_CARD_SIZE, alt: alt || page.title } : undefined
}

/** Роль темы для строки браузера на телефоне (theme-color): своя из темы, иначе фон */
export const browserColorOf = (theme: SeoSite['theme']) =>
  theme.colors[theme.browserColor ?? 'background']

const meta = (attribute: 'name' | 'property', key: string, content: string) =>
  `<meta ${attribute}="${key}" content="${escapeHtml(content)}">`

/** Иконки сайта (файлы в корне сайта, их кладёт сборка) — если иконка выбрана в «SEO» */
export const ICON_LINKS = [
  '<link rel="icon" href="/favicon.ico" sizes="16x16 32x32 48x48">',
  '<link rel="icon" type="image/png" sizes="192x192" href="/icon-192.png">',
  '<link rel="apple-touch-icon" href="/apple-touch-icon.png">',
  '<link rel="manifest" href="/manifest.webmanifest">',
]

/**
 * Без иконки — пустая иконка в самой странице. Иначе браузер на каждом заходе просит /favicon.ico,
 * которого в релизе нет, и каждый такой запрос идёт мимо статики в API (fallback) за 404
 */
export const NO_ICON_LINK = '<link rel="icon" href="data:,">'

/**
 * Теги <head> страницы после charset и viewport: title, описание, robots, canonical, Open Graph,
 * коды проверки прав, иконки. Пустое не выводится
 */
export function headTags({
  site,
  page,
  media,
}: {
  site: SeoSite
  page: SeoPage
  media: MediaMap
}): string[] {
  const { settings } = site
  const title = documentTitle(site, page)
  const description = pageDescription(site, page)
  const indexable = isIndexable(site, page)
  // Свой адрес или заданный в SEO страницы (путь — на домене сайта)
  const canonical = pageCanonicalUrl({ slug: page.slug, seo: page.content.seo }, site.url)
  const image = socialImageOf(site, page, media)

  const tags = [`<title>${escapeHtml(title)}</title>`]
  if (description) tags.push(meta('name', 'description', description))
  if (!indexable) {
    // Скрытый сайт — ни индексировать, ни ходить по ссылкам. Страница с noindex и 404 — только
    // не индексировать: ссылки с неё на остальной сайт поисковик пусть видит
    tags.push(meta('name', 'robots', settings.hideFromSearch ? 'noindex, nofollow' : 'noindex'))
  }
  // Canonical — у страниц, которые индексируются: у 404 адреса своего нет
  if (canonical && indexable) tags.push(`<link rel="canonical" href="${escapeHtml(canonical)}">`)

  // Превью ссылки в соцсетях: свои заголовок и описание для соцсетей, иначе SEO-заголовок (без
  // него — заголовок страницы: название сайта и так в og:site_name) и описание
  const seo = page.content.seo
  const shareTitle = seo?.shareTitle?.trim() || seo?.title?.trim() || page.title
  const shareDescription = seo?.shareDescription?.trim() || description
  tags.push(
    meta('property', 'og:type', 'website'),
    meta('property', 'og:site_name', site.name),
    meta('property', 'og:title', shareTitle),
    meta('property', 'og:locale', siteLanguages[settings.language].locale),
  )
  if (shareDescription) tags.push(meta('property', 'og:description', shareDescription))
  if (canonical && indexable) tags.push(meta('property', 'og:url', canonical))
  if (image) {
    tags.push(
      meta('property', 'og:image', image.url),
      meta('property', 'og:image:width', String(image.width)),
      meta('property', 'og:image:height', String(image.height)),
    )
    if (image.alt) tags.push(meta('property', 'og:image:alt', image.alt))
  }
  tags.push(meta('name', 'twitter:card', image ? 'summary_large_image' : 'summary'))

  if (settings.verification.yandex) {
    tags.push(meta('name', 'yandex-verification', settings.verification.yandex))
  }
  if (settings.verification.google) {
    tags.push(meta('name', 'google-site-verification', settings.verification.google))
  }
  tags.push(...(settings.icon ? ICON_LINKS : [NO_ICON_LINK]))
  tags.push(meta('name', 'theme-color', browserColorOf(site.theme)))
  return tags
}

/**
 * JSON внутри <script>: «<» и разделители строк — escape-последовательностями, без выхода из тега
 */
const scriptJson = (value: unknown) =>
  JSON.stringify(value)
    .replaceAll('<', '\\u003c')
    .replaceAll('>', '\\u003e')
    .replaceAll('&', '\\u0026')
    .replaceAll(' ', '\\u2028')
    .replaceAll(' ', '\\u2029')

const jsonLdTag = (data: unknown) =>
  `<script type="application/ld+json">${scriptJson(data)}</script>`

const organizationId = (site: SeoSite) => absolute(site, '/#organization')

/** Поисковое название относится ко всему домену и указывается на главной. */
export function websiteJsonLd(site: SeoSite, page: SeoPage) {
  const url = absolute(site, '/')
  if (!url || page.slug !== MAIN_PAGE_SLUG || !isIndexable(site, page)) return undefined
  const { searchMarkup, language, organization } = site.settings
  return jsonLdTag({
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: searchMarkup.siteName || site.name,
    ...(searchMarkup.alternateNames.length > 0 && { alternateName: searchMarkup.alternateNames }),
    url,
    inLanguage: language,
    ...(organization.name && { publisher: { '@id': organizationId(site) } }),
  })
}

/**
 * Путь от главной до страницы для выдачи (BreadcrumbList). sections — опубликованные страницы: из
 * них берутся названия разделов над вложенной страницей, неопубликованный раздел в пути пропущен.
 * У копии с canonical на другой адрес в выдаче будет путь канонической страницы
 */
export function breadcrumbJsonLd(
  site: SeoSite,
  page: SeoPage,
  sections: readonly Pick<SeoPage, 'slug' | 'title'>[] = [],
) {
  const { searchMarkup } = site.settings
  if (
    !site.url ||
    !searchMarkup.breadcrumbs ||
    page.slug === MAIN_PAGE_SLUG ||
    !isIndexable(site, page) ||
    canonicalElsewhere({ slug: page.slug, seo: page.content.seo }, site.url)
  )
    return undefined

  const items = pageTrail(page, sections, searchMarkup.homeLabel).map(({ label, href }) => ({
    name: label,
    item: absolute(site, href),
  }))
  return jsonLdTag({
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      ...item,
    })),
  })
}

/**
 * Убирает пустые строки, пустые списки и вложенные объекты, где нет ничего, кроме @type:
 * в разметке только то, что заполнено
 */
function compact(value: Record<string, unknown>): Record<string, unknown> {
  const empty = (item: unknown) =>
    item === '' ||
    item === undefined ||
    (Array.isArray(item)
      ? item.length === 0
      : typeof item === 'object' &&
        item !== null &&
        Object.keys(item).every((key) => key === '@type'))
  return Object.fromEntries(Object.entries(value).filter(([, item]) => !empty(item)))
}

/**
 * Блок «Контакты» страницы, который просит разметку для поисковиков: первый такой на странице в
 * индексе. Страница вне индекса разметку от блока не получает — поисковику её некуда показать
 */
function contactsForMarkup(site: SeoSite, page: SeoPage) {
  if (!isIndexable(site, page)) return undefined
  for (const block of page.content.blocks) {
    if (block.type === 'contacts' && block.props.markup) return block.props
  }
  return undefined
}

/**
 * Разметка организации (schema.org): <script type="application/ld+json"> — данные, а не JS. На
 * главной — всегда, на других страницах — если на них «Контакты» с разметкой. Организация одна:
 * тип, название, логотип и реквизиты — из «SEO → Организация», а телефон, почту и адрес блок
 * «Контакты» добавляет, только если их там нет — на главной и на странице контактов поисковик не
 * увидит двух разных телефонов. @id один на сайт: разметки разных страниц — одна организация.
 * Нет названия — разметки нет
 */
export function organizationJsonLd(site: SeoSite, page: SeoPage, media: MediaMap) {
  const { organization: org, localBusiness } = site.settings
  if (!org.name) return undefined
  const contacts = contactsForMarkup(site, page)
  if (page.slug !== MAIN_PAGE_SLUG && !contacts) return undefined
  const logoFile = org.logo ? media[org.logo] : undefined
  // SVG-логотип — как есть: формат логотипа Google берёт любой из тех, что понимает Google Картинки
  const logoVariant =
    logoFile &&
    (logoFile.variants.find((variant) => variant.format === 'svg') ?? socialImage(logoFile))
  const ownAddress = Object.values(org.address).some((line) => line !== '')
  const map =
    contacts &&
    mapUrl({
      service: contacts.mapService,
      coordinates: contacts.coordinates,
      address: contacts.address,
    })
  // Заглушка из примера блока («[Город, улица…]») — не адрес: поисковику её не отдаём
  const typedAddress = contacts?.address?.trim() ?? ''
  const blockAddress = isPlaceholderText(typedAddress) ? '' : typedAddress
  const data = compact({
    '@context': 'https://schema.org',
    '@type': org.type,
    '@id': organizationId(site),
    name: org.name,
    url: site.url ?? '',
    logo: (logoVariant && absolute(site, logoVariant.url)) ?? '',
    telephone: org.phone || (contacts?.phone ?? ''),
    email: org.email || (contacts?.email ?? ''),
    address: ownAddress
      ? compact({
          '@type': 'PostalAddress',
          streetAddress: org.address.street,
          addressLocality: org.address.city,
          addressRegion: org.address.region,
          postalCode: org.address.postalCode,
        })
      : compact({ '@type': 'PostalAddress', streetAddress: blockAddress }),
    ...(org.type === 'LocalBusiness' && {
      hasMap: map,
      priceRange: localBusiness.priceRange,
      areaServed: localBusiness.areaServed,
      openingHoursSpecification: BusinessDay.options.flatMap((day) => {
        const hours = localBusiness.openingHours[day]
        return hours
          ? [
              {
                '@type': 'OpeningHoursSpecification',
                dayOfWeek: `https://schema.org/${day}`,
                ...hours,
              },
            ]
          : []
      }),
    }),
    sameAs: org.socials,
    taxID: org.inn,
    identifier: org.ogrn ? { '@type': 'PropertyValue', propertyID: 'ОГРН', value: org.ogrn } : '',
  })
  return jsonLdTag(data)
}

/**
 * Вопросы и ответы страницы для поисковиков (schema.org FAQPage). Разметка на странице одна —
 * так требует Google, — поэтому в ней вопросы всех блоков «Вопросы и ответы» по порядку. Страница
 * вне индекса (noindex, скрытый сайт, 404) разметки не получает: поисковику её некуда показать
 */
export function faqJsonLd(site: SeoSite, page: SeoPage) {
  if (!isIndexable(site, page)) return undefined
  const questions = page.content.blocks.flatMap((block) =>
    block.type === 'faq' ? block.props.items : [],
  )
  if (questions.length === 0) return undefined
  const data = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: questions.map((item) => ({
      '@type': 'Question',
      name: item.question,
      acceptedAnswer: { '@type': 'Answer', text: splitParagraphs(item.answer).join('\n\n') },
    })),
  }
  return jsonLdTag(data)
}

/**
 * robots.txt. Скрытый сайт закрыт целиком. Иначе закрыт /api/ и действуют правила сайта, а Яндексу
 * сказано не различать адреса по параметру sent (адрес «спасибо» после формы)
 */
export function robotsTxt(site: SeoSite) {
  return siteRobotsTxt({
    sitemap: absolute(site, '/sitemap.xml'),
    hideFromSearch: site.settings.hideFromSearch,
    rules: site.settings.robotsRules,
  })
}

/**
 * sitemap.xml: индексируемые опубликованные страницы со своим каноническим адресом и датой
 * публикации. Скрытый сайт или сайт без адреса — пустой список (абсолютных адресов без домена нет)
 */
export function sitemapXml(site: SeoSite, pages: readonly SeoPage[]) {
  const entries =
    site.url && !site.settings.hideFromSearch
      ? pages
          .filter((page) => isListedPage(site, page))
          .toSorted((a, b) => (a.slug === MAIN_PAGE_SLUG ? -1 : b.slug === MAIN_PAGE_SLUG ? 1 : 0))
          .map((page) => {
            const loc = `<loc>${escapeHtml(absolute(site, canonicalPath(page.slug)) ?? '')}</loc>`
            const changed = page.modifiedAt === undefined ? page.publishedAt : page.modifiedAt
            const lastmod = changed
              ? `<lastmod>${new Date(changed).toISOString().slice(0, 10)}</lastmod>`
              : ''
            return `  <url>${loc}${lastmod}</url>`
          })
      : []
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...entries,
    '</urlset>',
    '',
  ].join('\n')
}

/** Манифест сайта: название, цвета темы и PNG-иконки (их делает API из иконки сайта) */
export function webManifest(site: SeoSite) {
  return `${JSON.stringify(
    {
      name: site.name,
      short_name: site.name.length > 12 ? site.name.slice(0, 12).trim() : site.name,
      lang: site.settings.language,
      start_url: '/',
      display: 'browser',
      background_color: site.theme.colors.background,
      theme_color: site.theme.colors.background,
      icons: [
        { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
        { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
      ],
    },
    null,
    2,
  )}\n`
}
