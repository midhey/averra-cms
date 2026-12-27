import { SEARCH_SLOT, type SearchEntry, type SearchIndex } from '@averra/schema'
import { describe, expect, it } from 'vitest'
import { SEARCH_REQUESTS_PER_IP, type SearchFiles, type SearchSource, searchRoutes } from './routes'

const frame = `<!doctype html><html><head><title>Поиск — Рамка</title></head><body><header>Шапка</header><main>${SEARCH_SLOT}</main></body></html>`
const entry = (title: string, fields: Partial<SearchEntry> = {}): SearchEntry => ({
  title,
  href: '/o-nas/',
  place: 'Страница',
  in: 'pages',
  summary: '',
  lines: [],
  ...fields,
})
const service = (title: string, fields: Partial<SearchEntry> = {}) =>
  entry(title, { href: '/uslugi/x/', place: 'Услуги', in: 'uslugi', ...fields })
const indexOf = (entries: SearchEntry[], fields: Partial<SearchIndex> = {}): SearchIndex => ({
  siteName: 'Студия «Дом»',
  homeLabel: 'Главная',
  sections: [{ label: 'Услуги', href: '/uslugi/' }],
  entries,
  ...fields,
})

/** Маршрут поверх файлов в памяти: базы поиску не нужно */
function setup(files: Partial<SearchFiles> | SearchIndex | undefined) {
  const state = {
    version: 'one' as string | undefined,
    files:
      files && 'entries' in files
        ? { index: JSON.stringify(files) }
        : (files as typeof files | undefined),
    reads: 0,
    logs: [] as string[],
  }
  const source: SearchSource = async () => ({
    version: state.version,
    read: async () => {
      state.reads++
      return state.files && { frame, csp: undefined, index: undefined, ...state.files }
    },
  })
  const app = searchRoutes({ source, log: (message) => state.logs.push(message) })
  const get = (params: Record<string, string> = {}) =>
    app.request(`/?${new URLSearchParams(params)}`)
  return { state, app, get, text: async (params = {}) => (await get(params)).text() }
}

const hrefs = (html: string, pattern: RegExp) =>
  [...html.matchAll(pattern)].map((match) => match[1]?.replaceAll('&amp;', '&'))

describe('страница поиска', () => {
  it('без запроса — форма в рамке сайта, без выдачи и ошибки', async () => {
    const { get } = setup(indexOf([entry('О нас')]))
    const response = await get()
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(response.headers.get('x-robots-tag')).toBe('noindex')
    expect(response.headers.get('content-security-policy')).toContain("script-src 'self'")
    const html = await response.text()
    expect(html).toContain('<header>Шапка</header>')
    expect(html).toContain('<title>Поиск — Студия «Дом»</title>')
    expect(html).toContain('<form role="search" action="/search">')
    expect(html).not.toMatch(/нашлось|<ul|data-averra-search/)
    expect(await (await get({ q: '?!' })).text()).not.toMatch(/нашлось|<ul/)
  })

  it('CSP — из той же версии сайта', async () => {
    const { get } = setup({ csp: "default-src 'self' https://mc.yandex.ru", index: '' })
    expect((await get()).headers.get('content-security-policy')).toBe(
      "default-src 'self' https://mc.yandex.ru",
    )
  })

  it('выдача: строка — одна ссылка, слова выделены, фото с пустым alt', async () => {
    const { text } = setup(
      indexOf([
        service('Ремонт ванной', {
          summary: 'Плитка в ванную.',
          photo: { url: '/media/a/480.jpg', webp: '/media/a/480.webp', width: 480, height: 360 },
        }),
      ]),
    )
    const html = await text({ q: 'ванная' })
    expect(html).toContain('<title>ванная — поиск — Студия «Дом»</title>')
    expect(html).toContain('<h2>По запросу «ванная» нашлось 1</h2>')
    expect(html).toContain('Ремонт <mark>ванной</mark>')
    expect(html).toContain('Плитка в <mark>ванную</mark>.')
    expect(html).toContain('<source type="image/webp" srcset="/media/a/480.webp">')
    expect(html).toContain('<img src="/media/a/480.jpg" width="480" height="360" alt=""')
    expect(html.match(/<a href="\/uslugi\/x\/"/g)).toHaveLength(1)
    // Находки одного вида: отбирать нечего
    expect(html).not.toContain('Где искать')
  })

  it('ничего не нашлось — разделы меню, а без меню — только совет', async () => {
    const html = await setup(indexOf([entry('О нас')])).text({ q: 'бассейн' })
    expect(html).toContain('По запросу «бассейн» ничего не нашлось')
    expect(html).toContain('Попробуйте другое слово или откройте раздел:')
    expect(html).toContain('<a class="link" href="/uslugi/">Услуги</a>')
    const bare = await setup(indexOf([], { sections: [] })).text({ q: 'бассейн' })
    expect(bare).toContain('<p>Попробуйте другое слово.</p>')
    expect(bare).not.toContain('aria-label="Разделы"')
  })

  it('фильтр: счётчики — по всему запросу, незнакомый и пустой вид — «Всё»', async () => {
    const { text } = setup(
      indexOf([
        service('Ремонт кухни'),
        service('Ремонт ванной'),
        entry('Замер', { place: 'Работы', in: 'raboty' }),
        entry('Цены на ремонт'),
      ]),
    )
    const html = await text({ q: 'ремонт', in: 'uslugi' })
    const chips = html.slice(html.indexOf('<nav class="chips"'), html.indexOf('<section'))
    expect(chips.replace(/<[^>]+>/g, '').trim()).toBe('Всё 3Услуги 2Страницы 1')
    expect(chips).toMatch(/in=uslugi" aria-current="true">Услуги/)
    expect(html).toContain('нашлось 3')
    expect(html).not.toContain('Цены на')
    for (const kind of ['net', 'raboty', '']) {
      const all = await text({ q: 'ремонт', in: kind })
      expect(all).toMatch(/aria-current="true">Всё/)
      expect(all).toContain('Цены на')
    }
  })

  it('«Показать ещё» — шагами по 20 до 200, с сохранённым фильтром', async () => {
    const { text } = setup(
      indexOf([
        ...Array.from({ length: 250 }, (_, at) => service(`Ремонт ${at}`)),
        entry('Ремонт под ключ'),
      ]),
    )
    const count = (html: string) => html.match(/<li id="result-/g)?.length
    const more = (html: string) => hrefs(html, /data-appearance="outline" href="([^"]+)"/g)
    const first = await text({ q: 'ремонт', in: 'uslugi' })
    expect(count(first)).toBe(20)
    const query = 'q=%D1%80%D0%B5%D0%BC%D0%BE%D0%BD%D1%82'
    expect(more(first)).toEqual([`/search?${query}&in=uslugi&show=40#result-21`])
    expect(count(await text({ q: 'ремонт', show: '40' }))).toBe(40)
    const last = await text({ q: 'ремонт', show: '100000' })
    expect(count(last)).toBe(200)
    expect(more(last)).toEqual([])
    for (const show of ['-5', 'много', '1.5', '']) {
      expect(count(await text({ q: 'ремонт', show }))).toBe(20)
    }
  })

  it('разметка из запроса и указателя остаётся текстом, «$&» ничего не подставляет', async () => {
    const attack = '"><script>alert(1)</script> $& $`'
    const { text } = setup(
      indexOf([entry(`${attack} скрипт`, { summary: attack, place: '<i>', href: '/x/' })], {
        siteName: "<b>$'",
        homeLabel: '<u>',
      }),
    )
    for (const q of [attack, `${attack} нет`]) {
      const html = await text({ q })
      expect(html).not.toMatch(/<script|<i>|<u>|<b>/)
      expect(html).toContain('$&amp; $`')
      expect(html).toContain('&lt;b&gt;$&#39;</title>')
      expect(html.match(/<header>Шапка/g)).toHaveLength(1)
      expect(html).not.toContain('data-averra-search')
    }
  })
})

describe('версия сайта', () => {
  it('нет сборки, рамки или места в ней — 404', async () => {
    expect((await searchRoutes({ source: undefined, log: () => {} }).request('/')).status).toBe(404)
    expect((await setup(undefined).get()).status).toBe(404)
    expect((await setup({ frame: '<html></html>', index: '' }).get()).status).toBe(404)
  })

  it('указатель разбирается один раз на версию, новая версия — новый указатель', async () => {
    const { state, text } = setup(indexOf([entry('Старая')]))
    expect(await text({ q: 'старая' })).toContain('нашлось 1')
    await text({ q: 'старая' })
    expect(state.reads).toBe(1)
    state.files = { index: JSON.stringify(indexOf([entry('Новая')])) }
    state.version = 'two'
    expect(await text({ q: 'новая' })).toContain('нашлось 1')
    expect(await text({ q: 'старая' })).toContain('ничего не нашлось')
    expect(state.reads).toBe(2)
    // Разработка: версии нет, файлы меняются под рукой
    state.version = undefined
    await text()
    await text()
    expect(state.reads).toBe(4)
  })

  it('негодный указатель — пустая выдача и одна строка в журнале, а не 500', async () => {
    for (const index of [undefined, 'не JSON', '{"entries":[{}]}']) {
      const { state, get } = setup({ index })
      const response = await get({ q: 'ремонт' })
      expect(response.status).toBe(200)
      const html = await response.text()
      expect(html).toContain('ничего не нашлось')
      expect(html).toContain('<title>Поиск — Рамка</title>')
      await get({ q: 'ремонт' })
      expect(state.logs).toHaveLength(1)
      expect(state.logs[0]).not.toContain('ремонт')
    }
  })

  it('сбой чтения не запоминается', async () => {
    let broken = true
    const app = searchRoutes({
      source: async () => ({
        version: 'one',
        read: async () => {
          if (broken) throw new Error('диск')
          return { frame, csp: undefined, index: JSON.stringify(indexOf([])) }
        },
      }),
      log: () => {},
    })
    expect((await app.request('/')).status).toBe(500)
    broken = false
    expect((await app.request('/')).status).toBe(200)
  })
})

describe('лимит', () => {
  it('частые запросы — 429 в той же рамке, без выдачи; у другого адреса свой счёт', async () => {
    const { app } = setup(indexOf([entry('Ремонт')]))
    const from = (ip: string) => app.request('/?q=ремонт', { headers: { 'x-forwarded-for': ip } })
    for (let count = 0; count < SEARCH_REQUESTS_PER_IP.max; count++) {
      expect((await from('203.0.113.1')).status).toBe(200)
    }
    const response = await from('203.0.113.1')
    expect(response.status).toBe(429)
    expect(Number(response.headers.get('retry-after'))).toBeGreaterThan(0)
    expect(response.headers.get('content-security-policy')).toBeTruthy()
    const html = await response.text()
    expect(html).toContain('<header>Шапка</header>')
    expect(html).toContain('Слишком много запросов')
    expect(html).toContain('value="ремонт"')
    expect(html).not.toContain('нашлось')
    expect((await from('203.0.113.2')).status).toBe(200)
  })
})
