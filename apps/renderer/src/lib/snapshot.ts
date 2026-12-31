import { CMS_API_URL, CMS_LINKS, CMS_SITE_ID } from 'astro:env/server'
import type { AppType } from '@averra/api'
import type { CustomBlockMap } from '@averra/blocks'
import {
  ACCOUNT_SLUG,
  customH1Types,
  defaultNotFoundContent,
  learnLandingBlockAvailable,
  type MediaMap,
  NOT_FOUND_PAGE_SLUG,
  NOT_FOUND_PAGE_TITLE,
  pageSlugParam,
  SEARCH_SLUG,
  type SiteRecords,
} from '@averra/schema'
import { hc } from 'hono/client'
import { formActionPath } from './form-action'
import { ICON_FILES } from './icon-files'
import { leadAttributionNeeded } from './lead-attribution'
import { oncePerBuild } from './once-per-build'
import { type SitePage, sitePages } from './site-pages'

const api = hc<AppType>(CMS_API_URL).api

/**
 * Опубликованный сайт из API: тема и страницы. Какой сайт — CMS_SITE_ID (его ставит API сборщику
 * публикации), а без него — сайт установки: одна установка — один сайт, и id искать не нужно.
 * Без запущенного API сборка падает с понятной ошибкой. При сборке снимок один на все маршруты
 * (once-per-build.ts): страницы и файлы карточек /og/*.png из одной версии сайта
 */
export const loadSnapshot = oncePerBuild(fetchSnapshot, import.meta.env.DEV)

async function fetchSnapshot() {
  const res = await request(() =>
    CMS_SITE_ID
      ? api.sites[':siteId'].snapshot.$get({ param: { siteId: CMS_SITE_ID } })
      : api.site.snapshot.$get(),
  )
  if (res.status === 404) {
    throw new Error(
      CMS_SITE_ID
        ? `В API нет сайта ${CMS_SITE_ID} (CMS_SITE_ID)`
        : 'В API ещё нет сайта: его создаёт API при первом запуске (pnpm dev)',
    )
  }
  if (res.status !== 200) throw new Error(`API ответил ${res.status} на снимок сайта`)
  const snapshot = await res.json()
  // Страницы записей — такие же страницы сайта: их блоки даёт опубликованный шаблон типа
  const customBlocks = snapshot.customBlocks as CustomBlockMap
  const site = sitePages(
    snapshot.pages,
    snapshot.records as SiteRecords | undefined,
    (block) => learnLandingBlockAvailable(block, snapshot.learn),
    customH1Types(Object.values(customBlocks)),
  )
  const media = withSiteUrls(snapshot.media)
  return {
    ...snapshot,
    // Страницы и свои блоки — ровно то, что API проверил своими схемами. Тип клиента Hono видит
    // в них JSON и не узнаёт поля своих блоков (объект неизвестной формы)
    // Скрытые блоки не участвуют ни в HTML, ни в меню, разметке поисковиков и скриптах.
    // В API опубликованное содержимое остаётся целиком — для истории и возврата блока.
    ...site,
    customBlocks,
    media,
    // fetchSnapshot вызывается один раз на сборку: решение общее для всех страниц и 404.
    hasLeadForms: leadAttributionNeeded({
      site: snapshot.site,
      pages: site.samples,
      media,
      customBlocks,
    }),
  }
}

/** Путь файла картинки в API: /api/media/<id картинки>/<файл> */
const API_MEDIA_PREFIX = '/api/media/'

/**
 * Адрес файла картинки на сайте. API отдаёт адреса от своего корня (/api/media/…), а страницу
 * открывают с другого адреса. В режиме api ссылка ведёт на сам API. В режиме relative (публикация
 * на сервере) — на /media/<id>/<файл> от корня сайта: эти файлы публикация кладёт в папку релиза
 * (apps/api/src/publish), и сайт целиком — статика без API
 */
function siteMediaUrl(apiUrl: string, links: 'api' | 'relative' = CMS_LINKS) {
  if (links === 'api') return new URL(apiUrl, CMS_API_URL).href
  if (!apiUrl.startsWith(API_MEDIA_PREFIX)) {
    throw new Error(`Неожиданный адрес файла картинки: ${apiUrl}`)
  }
  return `/media/${apiUrl.slice(API_MEDIA_PREFIX.length)}`
}

function withSiteUrls(media: MediaMap): MediaMap {
  return Object.fromEntries(
    Object.entries(media).map(([id, file]) => [
      id,
      {
        ...file,
        variants: file.variants.map((variant) => ({ ...variant, url: siteMediaUrl(variant.url) })),
      },
    ]),
  )
}

/**
 * Куда формы страницы шлют заявки: открытый адрес приёма в API. Форма — обычная HTML-форма
 * method="post", JS на сайте для неё не нужен. В режиме api — на CMS_API_URL (тот же, откуда сайт
 * берёт картинки). В режиме relative — путь от корня сайта: Caddy домена сайта передаёт его в API,
 * и форма уходит на свой же источник.
 * publishedAt — когда опубликована версия страницы, которую видит посетитель (?v=): по ней API
 * записывает в заявку согласие из этой версии, а не из той, что опубликовали, пока вкладка была
 * открыта. record — id записи, чья это страница (?r=): шаблон у записей типа общий
 */
export const formActionFor =
  (
    siteId: string,
    slug: string,
    {
      publishedAt,
      record,
      page,
      links = CMS_LINKS,
    }: {
      publishedAt?: string | null | undefined
      record?: string | undefined
      page?: string | undefined
      links?: 'api' | 'relative'
    } = {},
  ) =>
  (blockId: string) => {
    const path = formActionPath(siteId, slug, blockId, publishedAt, record, page)
    return links === 'relative' ? path : new URL(path, CMS_API_URL).href
  }

/**
 * Источник API, если картинки и формы сайта ведут на него (режим api): его разрешает CSP сайта.
 * В режиме relative всё от корня сайта — null
 */
export const apiOrigin = (links: 'api' | 'relative' = CMS_LINKS) =>
  links === 'api' ? new URL(CMS_API_URL).origin : null

async function request<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call()
  } catch (cause) {
    throw new Error(`API не отвечает на ${CMS_API_URL}. Запусти его: pnpm dev`, { cause })
  }
}

/**
 * Страница 404 сайта: своя (обычная страница с адресом 404) или стандартная — первый экран
 * «Страница не найдена» в теме сайта. Сборка пишет её в 404.html
 */
export function notFoundPage(pages: readonly SitePage[]): SitePage {
  return (
    pages.find((page) => page.slug === NOT_FOUND_PAGE_SLUG) ?? {
      slug: NOT_FOUND_PAGE_SLUG,
      title: NOT_FOUND_PAGE_TITLE,
      content: defaultNotFoundContent(),
      hiddenBlockIds: [],
      publishedAt: null,
    }
  )
}

/** Путь рамки личного кабинета в сборке: _averra/account/index.html (publish/installation-link.ts) */
export const ACCOUNT_FRAME_PATH = '_averra/account'

/** Место содержимого кабинета. Тот же текст ищет API (modules/cabinet/pages.ts) */
export const ACCOUNT_SLOT = '<div data-averra-account=""></div>'

/** Страница-рамка кабинета: без блоков и вне поиска. Адрес — /account: по нему шапка знает, где мы */
export const accountPage = (): SitePage => ({
  slug: ACCOUNT_SLUG,
  title: 'Личный кабинет',
  content: { blocks: [], seo: { noindex: true } },
  hiddenBlockIds: [],
  publishedAt: null,
  frame: true,
})

/** Страница-рамка поиска: содержимое подставляет API на /search (modules/search) */
export const searchPage = (): SitePage => ({
  slug: SEARCH_SLUG,
  title: 'Поиск',
  content: { blocks: [], seo: { noindex: true } },
  hiddenBlockIds: [],
  publishedAt: null,
  frame: true,
})

export { ICON_FILES }

/**
 * Карточка опубликованной страницы для соцсетей из API (/api/sites/:siteId/og/:slug). Эндпоинт
 * рендерера отдаёт её как есть: в dev — вживую, при сборке Astro кладёт её в /og/<адрес>.png
 */
export async function ogCardFile(siteId: string, slug: string) {
  const res = await request(() =>
    api.sites[':siteId'].og[':slug'].$get({ param: { siteId, slug: pageSlugParam(slug) } }),
  )
  if (res.status !== 200) throw new Error(`API ответил ${res.status} на карточку страницы ${slug}`)
  return new Response(await res.arrayBuffer(), { headers: { 'content-type': 'image/png' } })
}

/**
 * Файл иконки сайта из API (/api/sites/:siteId/icons/:file). Эндпоинты рендерера отдают его как
 * есть: в dev — вживую, при сборке Astro кладёт его в корень сайта
 */
export async function iconFile(
  siteId: string,
  file: 'favicon.ico' | `${(typeof ICON_FILES)[number]}.png`,
) {
  const res = await request(() =>
    api.sites[':siteId'].icons[':file'].$get({ param: { siteId, file } }),
  )
  if (res.status !== 200) throw new Error(`API ответил ${res.status} на иконку ${file}`)
  return new Response(await res.arrayBuffer(), {
    headers: { 'content-type': res.headers.get('content-type') ?? 'image/png' },
  })
}
