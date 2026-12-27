import { SEARCH_SLOT, SearchIndex } from '@averra/schema'
import { getIP } from 'better-auth/api'
import { type Context, Hono } from 'hono'
import { z } from 'zod'
import { createRateLimiter } from '../../rate-limit'
import { fillFrame, siteHtmlHeaders } from '../shared/site-frame'
import { findEntries, type PreparedIndex, parseQuery, prepareIndex } from './match'
import { busyPage, SHOW_MAX, SHOW_STEP, searchPage } from './page'

/** Человек столько не ищет, а перебор на открытом адресе упрётся */
export const SEARCH_REQUESTS_PER_IP = { max: 60, windowMs: 60_000 } as const

/** Файлы поиска одной версии сайта */
export type SearchFiles = {
  frame: string
  csp: string | undefined
  /** _averra/search.json как есть. Нет файла — undefined */
  index: string | undefined
}

/** Текущая версия сайта. В ней нет рамки поиска — поиск выключен: read вернёт undefined */
export type SearchSource = () => Promise<
  | {
      /** Что отличает версию. undefined — неизвестно (разработка): каждый раз читать заново */
      version: string | undefined
      read: () => Promise<SearchFiles | undefined>
    }
  | undefined
>

// Адрес набирают и руками: непонятный параметр — значение по умолчанию, а не ошибка
const SearchParams = z.object({
  q: z.string().catch(''),
  in: z.string().catch(''),
  show: z.coerce.number().int().catch(SHOW_STEP),
})

/** Шагами по 20: другие числа из адреса не дают новых выдач */
const shown = (show: number) =>
  Math.min(Math.max(Math.ceil(show / SHOW_STEP) * SHOW_STEP, SHOW_STEP), SHOW_MAX)

type Loaded = Pick<SearchFiles, 'frame' | 'csp'> & { prepared: PreparedIndex }

type SearchDeps = {
  /** Нет сборки сайта на сервере — нет и поиска */
  source: SearchSource | undefined
  log: (message: string) => void
}

/**
 * Поиск по сайту: страница /search домена сайта. Ищет в памяти по указателю текущей версии, базы не
 * касается. Открыт без входа (auth/middleware.ts): в указателе только то, что и так видно на сайте
 */
export function searchRoutes({ source, log }: SearchDeps) {
  const limiter = createRateLimiter(SEARCH_REQUESTS_PER_IP)
  // Разобранный указатель — одной версии: опубликовали новую — прежний заменится
  let cached: { version: string; loaded: Promise<Loaded | undefined> } | undefined

  async function load(read: () => Promise<SearchFiles | undefined>): Promise<Loaded | undefined> {
    const files = await read()
    if (!files?.frame.includes(SEARCH_SLOT)) return undefined
    const { frame, csp } = files
    return { frame, csp, prepared: prepareIndex(readIndex(files.index, log)) }
  }

  async function current() {
    const release = await source?.()
    if (!release) return undefined
    const { version, read } = release
    if (version === undefined) return load(read)
    if (cached?.version !== version) {
      const loaded = load(read)
      cached = { version, loaded }
      // Не прочиталось — не запоминаем: следующий запрос попробует снова
      loaded.catch(() => {
        if (cached?.loaded === loaded) cached = undefined
      })
    }
    return cached.loaded
  }

  return new Hono().get('/', async (c: Context) => {
    const release = await current()
    if (!release) return c.json({ error: { code: 'not_found', message: 'Не найдено' } }, 404)
    const { q, in: kind, show } = SearchParams.parse(c.req.query())
    const query = parseQuery(q)
    const headers = {
      ...siteHtmlHeaders(release.csp),
      'x-content-type-options': 'nosniff',
      'x-robots-tag': 'noindex',
      'cache-control': 'no-store',
    }

    const limit = limiter.take(getIP(c.req.raw, {}) ?? 'no-trusted-ip')
    if (!limit.allowed) {
      const content = await busyPage(query.text)
      return c.html(fillFrame(release.frame, { slot: SEARCH_SLOT, content }), 429, {
        ...headers,
        'retry-after': String(Math.ceil(limit.retryAfterMs / 1000)),
      })
    }

    const { prepared } = release
    const page = await searchPage({
      index: prepared.index,
      query,
      found: findEntries(prepared, query),
      kind,
      show: shown(show),
    })
    return c.html(fillFrame(release.frame, { slot: SEARCH_SLOT, ...page }), 200, headers)
  })
}

const EMPTY: SearchIndex = { siteName: '', homeLabel: '', sections: [], entries: [] }

/** Указатель из файла. Непонятный — пустой: страница откроется и скажет, что ничего не нашлось */
function readIndex(text: string | undefined, log: SearchDeps['log']): SearchIndex {
  try {
    const result = SearchIndex.safeParse(JSON.parse(text ?? ''))
    if (result.success) return result.data
  } catch {
    // Не JSON или файла нет — то же, что не прошёл схему
  }
  log(
    'Поиск по сайту: указатель _averra/search.json не читается, поиск ничего не найдёт. Опубликуйте сайт заново',
  )
  return EMPTY
}
