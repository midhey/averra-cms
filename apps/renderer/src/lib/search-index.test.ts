import {
  defaultTheme,
  Header,
  type MediaMap,
  PageContent,
  type PageContentInput,
  RecordFields,
  readSiteSettings,
  SEARCH_TEXT_MAX,
  SearchIndex,
  type SiteRecord,
  type SiteRecords,
} from '@averra/schema'
import { describe, expect, it } from 'vitest'
import { searchIndex } from './search-index'
import { sitePages } from './site-pages'

const PHOTO = '11111111-1111-4111-8111-111111111111'
const media: MediaMap = {
  [PHOTO]: {
    width: 1200,
    height: 900,
    variants: (['jpeg', 'webp'] as const).flatMap((format) =>
      [960, 480].map((width) => ({
        format,
        width,
        height: width * 0.75,
        url: `/media/${PHOTO}/${width}.${format === 'jpeg' ? 'jpg' : format}`,
      })),
    ),
  },
}

const text = (id: string, body: string, hidden = false) => ({
  id,
  type: 'text',
  props: { body },
  ...(hidden && { hidden }),
})
const page = (slug: string, title: string, content: unknown) => ({
  slug,
  title,
  content: PageContent.parse(content as PageContentInput),
  publishedAt: null,
})
const record = (type: string, id: string, title: string, values: object = {}): SiteRecord => ({
  id,
  type,
  title,
  slug: `${type}/${id}`,
  values: { ...values },
  publishedAt: null,
})

const services = {
  key: 'uslugi',
  title: 'Услуги',
  section: { slug: 'uslugi', title: 'Услуги' },
  fields: RecordFields.parse([
    { type: 'textarea', name: 'short', label: 'Кратко', inCard: true },
    { type: 'text', name: 'price', label: 'Цена', inCard: true, highlight: true },
    { type: 'text', name: 'term', label: 'Срок' },
    { type: 'text', name: 'margin', label: 'Наценка' },
    { type: 'image', name: 'photo', label: 'Фото', inCard: true },
  ]),
  template: {
    content: PageContent.parse({
      blocks: [
        { id: 'record', type: 'record-hero', props: {} },
        { id: 'fields', type: 'record-fields', props: { items: [{ field: 'term' }] } },
      ],
      seo: { noindex: true },
    }),
    publishedAt: null,
    hiddenBlockIds: [],
  },
}
const works = {
  ...services,
  key: 'portfolio',
  title: 'Портфолио',
  section: { slug: 'portfolio', title: 'Портфолио' },
  fields: RecordFields.parse([
    { type: 'relation', name: 'service', label: 'Услуга', recordType: 'uslugi' },
  ]),
  template: {
    ...services.template,
    content: PageContent.parse({
      blocks: [{ id: 'fields', type: 'record-fields', props: { items: [{ field: 'service' }] } }],
      seo: { noindex: true },
    }),
  },
}
const records: SiteRecords = {
  types: [services, works],
  records: [
    record('uslugi', 'vannaya', 'Ремонт ванной комнаты', {
      short: 'Плитка и сантехника за три недели',
      price: 'от 180 000 ₽',
      term: 'три недели',
      margin: 'секрет',
      photo: { mediaId: PHOTO, alt: 'Ванная' },
    }),
    record('portfolio', 'sanuzel', 'Санузел в новостройке', { service: ['vannaya'] }),
    { ...record('uslugi', 'zamer', 'Замер'), slug: null },
  ],
}

type Options = {
  pages?: ReturnType<typeof page>[]
  data?: SiteRecords
  header?: Parameters<typeof Header.parse>[0]
  settings?: object
  url?: null
}
const build = ({ pages = [], data, header = {}, settings = {}, url }: Options) =>
  searchIndex({
    site: {
      name: 'Студия',
      url: url === null ? null : 'https://remont.example',
      theme: defaultTheme,
      settings: readSiteSettings(settings),
      header: Header.parse({ search: true, ...(header as object) }),
    },
    pages: sitePages(pages, data, () => true),
    media,
    customBlocks: {},
    learn: null,
  })

describe('указатель поиска', () => {
  it('страница: описание — из SEO или первый абзац, текст — по строкам, скрытых блоков нет', () => {
    const { entries } = build({
      pages: [
        page('o-studii', 'О студии', {
          blocks: [
            text('a', '## Кто мы\n\nУ каждой бригады своя работа.\n\n- плитка\n- электрика'),
            text('b', 'Черновик акции', true),
          ],
        }),
        page('ceny', 'Цены', { blocks: [], seo: { description: 'Прайс на ремонт' } }),
      ],
    })
    expect(entries).toEqual([
      {
        title: 'О студии',
        href: '/o-studii/',
        place: 'Страница',
        in: 'pages',
        summary: 'У каждой бригады своя работа.',
        lines: ['Кто мы', 'плитка', 'электрика'],
      },
      {
        title: 'Цены',
        href: '/ceny/',
        place: 'Страница',
        in: 'pages',
        summary: 'Прайс на ремонт',
        lines: [],
      },
    ])
  })

  it('как в карте сайта: без noindex, 404, окон и чужих canonical; скрытый сайт поиску не мешает', () => {
    const { entries } = build({
      settings: { hideFromSearch: true },
      pages: [
        page('index', 'Главная', { blocks: [] }),
        page('404', 'Нет страницы', { blocks: [] }),
        page('spasibo', 'Спасибо', { blocks: [], seo: { noindex: true } }),
        page('zayavka', 'Заявка', { blocks: [], window: {} }),
        page('okno', 'Окно в списке', { blocks: [], window: {}, seo: { noindex: false } }),
        page('kopiya', 'Копия', { blocks: [], seo: { canonical: '/ceny/' } }),
        page('search', 'Старая страница поиска', { blocks: [] }),
        page('search/arhiv', 'Страница внутри неё', { blocks: [] }),
      ],
    })
    expect(entries.map(({ href }) => href)).toEqual(['/', '/okno/', '/search/arhiv/'])
  })

  it('записи — раньше страниц: карточка, фото, поля строками; без своей страницы — нет', () => {
    const { entries } = build({
      data: records,
      pages: [page('index', 'Главная', { blocks: [] })],
    })
    expect(entries.map(({ href }) => href)).toEqual([
      '/uslugi/vannaya/',
      '/portfolio/sanuzel/',
      '/',
    ])
    expect(entries[0]).toMatchObject({
      place: 'Услуги',
      in: 'uslugi',
      summary: 'Плитка и сантехника за три недели. От 180 000 ₽.',
      photo: {
        url: `/media/${PHOTO}/480.jpg`,
        webp: `/media/${PHOTO}/480.webp`,
        width: 480,
        height: 360,
      },
    })
    // Подпись и значение — одной строкой, а не ещё и порознь из HTML
    expect(entries[0]?.lines).toEqual(['Срок: три недели.'])
    expect(entries[1]).toMatchObject({ summary: '', lines: ['Услуга: Ремонт ванной комнаты.'] })
    expect(entries[1]).not.toHaveProperty('photo')
  })

  it('типы — в порядке меню сайта, а записи внутри типа — в своём порядке', () => {
    const data = { ...records, records: records.records.toReversed() }
    const order = (menu: string[]) =>
      build({
        data,
        pages: menu.map((slug) => page(slug, slug, { blocks: [] })),
        header: { menu: menu.map((slug) => ({ label: slug, mobileLabel: '', page: slug })) },
      })
        .entries.filter((entry) => entry.in !== 'pages')
        .map((entry) => entry.in)
    expect(order([])).toEqual(['uslugi', 'portfolio'])
    expect(order(['portfolio'])).toEqual(['portfolio', 'uslugi'])
    expect(order(['portfolio', 'uslugi'])).toEqual(['portfolio', 'uslugi'])
  })

  it('поле, которого на сайте не видно, в указатель не попадает', () => {
    expect(JSON.stringify(build({ data: records }))).not.toMatch(/секрет|Наценка/)
  })

  it('цена, скрытая и в списке, и на странице записи, не попадает и в описание', () => {
    const template = {
      ...services.template,
      content: { ...services.template.content, blocks: services.template.content.blocks.slice(1) },
    }
    const entryOf = (hiddenFields: string[]) =>
      build({
        data: { ...records, types: [{ ...services, template }] },
        pages: [
          page('uslugi', 'Услуги', {
            blocks: [
              { id: 'list', type: 'record-list', props: { recordType: 'uslugi', hiddenFields } },
            ],
          }),
        ],
      }).entries[0]
    expect(entryOf([])?.summary).toBe('Плитка и сантехника за три недели. От 180 000 ₽.')
    expect(entryOf(['price'])?.summary).toBe('Плитка и сантехника за три недели.')
    expect(JSON.stringify(entryOf(['price']))).not.toContain('180 000')
  })

  describe('карточка в списке открывает поля только своей записи', () => {
    const fields = RecordFields.parse([
      { type: 'textarea', name: 'short', label: 'Кратко', inCard: true },
      { type: 'text', name: 'price', label: 'Цена', inCard: true, highlight: true },
      { type: 'relation', name: 'similar', label: 'Похожие', recordType: 'uslugi', max: 5 },
    ])
    const type = (blocks: unknown[] = []) => ({
      ...services,
      fields,
      template: { ...services.template, content: PageContent.parse({ blocks }) },
    })
    const A = '22222222-2222-4222-8222-222222222222'
    const B = '33333333-3333-4333-8333-333333333333'
    const C = '44444444-4444-4444-8444-444444444444'
    const items = (similar: string[] = []) => [
      { ...record('uslugi', A, 'Первая', { price: 'цена-А', similar }), slug: 'uslugi/a' },
      { ...record('uslugi', B, 'Вторая', { price: 'цена-Б' }), slug: 'uslugi/b' },
      { ...record('uslugi', C, 'Третья', { price: 'цена-В' }), slug: 'uslugi/c' },
    ]
    /** Чьи цены попали в указатель */
    const prices = (
      list: object | null,
      template: unknown[] = [],
      data: SiteRecord[] = items(),
    ) => {
      const index = build({
        data: { types: [type(template)], records: data },
        pages: list
          ? [
              page('uslugi', 'Услуги', {
                blocks: [
                  { id: 'list', type: 'record-list', props: { recordType: 'uslugi', ...list } },
                ],
              }),
            ]
          : [],
      })
      return [
        ...new Set(
          JSON.stringify(index)
            .toLowerCase()
            .match(/цена-[абв]/g),
        ),
      ].toSorted()
    }

    it('весь список, выбранные вручную, первые несколько', () => {
      expect(prices({})).toEqual(['цена-а', 'цена-б', 'цена-в'])
      expect(prices({ pick: 'manual', records: [B] })).toEqual(['цена-б'])
      expect(prices({ limit: 1 })).toEqual(['цена-а'])
      expect(prices({ pick: 'manual', records: [C, A], limit: 1 })).toEqual(['цена-в'])
      expect(prices({ hiddenFields: ['price'] })).toEqual([])
    })

    it('список на странице записи: по связи — только связанные, «другие» — без неё самой', () => {
      const bySimilar = { source: 'relation', relation: 'similar' }
      const list = (props: object) => [{ id: 'more', type: 'record-list', props }]
      expect(prices(null, list(bySimilar), items([C]))).toEqual(['цена-в'])
      expect(prices(null, list({ ...bySimilar, limit: 1 }), items([C, B]))).toEqual(['цена-в'])
      // На странице первой записи видна вторая, на остальных — первая; третья — нигде
      expect(prices(null, list({ recordType: 'uslugi', limit: 1 }))).toEqual(['цена-а', 'цена-б'])
    })

    it('из связи — названия показанных карточек, а не всё поле', () => {
      const { entries } = build({
        data: {
          types: [
            type([
              {
                id: 'more',
                type: 'record-list',
                props: {
                  source: 'relation',
                  relation: 'similar',
                  limit: 1,
                  title: 'Смотрите также',
                },
              },
            ]),
          ],
          records: items([C, B]),
        },
      })
      const lines = entries.find(({ href }) => href === '/uslugi/a/')?.lines
      expect(lines).toEqual(['Смотрите также: Третья.'])
    })

    it('краткий текст и фото, которых нет ни на сайте, ни в описании страницы, поиск не берёт', () => {
      const [first] = items()
      const values = { short: 'Заметка для себя', photo: { mediaId: PHOTO, alt: 'Ванная' } }
      const own = { description: 'Своё описание', image: { mediaId: A } }
      const entryOf = (seo?: object, url?: null) =>
        build({
          ...(url === null && { url }),
          data: {
            types: [
              {
                ...type(),
                fields: [
                  ...fields,
                  ...RecordFields.parse([{ type: 'image', name: 'photo', label: 'Фото' }]),
                ],
              },
            ],
            records: [{ ...(first as SiteRecord), values, ...(seo && { seo }) }],
          },
        }).entries[0]
      // Без своего SEO они и так стоят в описании страницы
      expect(entryOf()).toMatchObject({ summary: 'Заметка для себя.', photo: { width: 480 } })
      expect(entryOf(own)).toMatchObject({ summary: 'Своё описание.' })
      expect(entryOf(own)).not.toHaveProperty('photo')
      // Без адреса сайта картинки для соцсетей на странице нет
      expect(entryOf(undefined, null)).not.toHaveProperty('photo')
    })
  })

  it('подписи — те, что на сайте: название поля в типе бывает внутренним', () => {
    const blocks = [
      { id: 'f', type: 'record-fields', props: { items: [{ field: 'margin', title: 'Скидка' }] } },
    ]
    const { entries } = build({
      data: {
        ...records,
        types: [
          {
            ...services,
            template: { ...services.template, content: PageContent.parse({ blocks }) },
          },
        ],
      },
    })
    expect(entries[0]?.lines).toContain('Скидка: секрет.')
    expect(JSON.stringify(entries)).not.toContain('Наценка')
  })

  it('видно только в карточке списка — всё равно находится: и конец длинного текста, и ссылка', () => {
    const short = `${'Плитка и сантехника под ключ, '.repeat(12)}в конце гидроизоляция`
    const type = {
      ...services,
      fields: RecordFields.parse([
        { type: 'textarea', name: 'short', label: 'Кратко', inCard: true },
        { type: 'link', name: 'doc', label: 'Для менеджера', inCard: true },
      ]),
      template: {
        ...services.template,
        content: PageContent.parse({ blocks: [text('a', 'Общий текст')] }),
      },
    }
    const doc = { label: 'Сертификат', href: 'https://example.com/doc' }
    const { entries } = build({
      data: { types: [type], records: [record('uslugi', 'odna', 'Ванная', { short, doc })] },
      pages: [
        page('uslugi', 'Услуги', {
          blocks: [{ id: 'list', type: 'record-list', props: { recordType: 'uslugi' } }],
        }),
      ],
    })
    expect(entries[0]?.lines).toEqual(['Сертификат', short, 'Общий текст'])
  })

  it('конец длинной цены из карточки находится: описание её обрезает', () => {
    const price = `${'по согласованию, '.repeat(22)}с сертификатом`
    // На самой странице записи цены нет: иначе её конец нашёлся бы и так, в тексте страницы
    const type = {
      ...services,
      fields: RecordFields.parse([
        {
          type: 'text',
          name: 'price',
          label: 'Цена',
          inCard: true,
          highlight: true,
          maxLength: 500,
        },
      ]),
      template: {
        ...services.template,
        content: PageContent.parse({ blocks: [text('a', 'Общий текст')] }),
      },
    }
    const { entries } = build({
      data: { types: [type], records: [record('uslugi', 'odna', 'Ванная', { price })] },
      pages: [
        page('uslugi', 'Услуги', {
          blocks: [{ id: 'list', type: 'record-list', props: { recordType: 'uslugi' } }],
        }),
      ],
    })
    expect(entries[0]?.lines).toContain(price)
  })

  it('заголовок списка — как на странице: первым, без пустых списков и не обрезан', () => {
    const long = (id: string) => text(id, `${id} ${'слово '.repeat(1900)}`)
    const list = (id: string, title: string, props: object = {}) => ({
      id,
      type: 'record-list',
      props: { recordType: 'uslugi', title, ...props },
    })
    const { entries } = build({
      data: records,
      pages: [
        page('uslugi', 'Услуги', {
          blocks: [
            list('a', 'Монтаж'),
            list('b', 'Архивные проекты', { pick: 'manual' }),
            long('c'),
            long('d'),
          ],
        }),
      ],
    })
    const lines = entries.find(({ href }) => href === '/uslugi/')?.lines
    expect(lines?.[0]).toBe('Монтаж')
    expect(lines).not.toContain('Архивные проекты')
  })

  it('главная называется так, как её видит посетитель, — заголовком вкладки', () => {
    const { entries } = build({
      pages: [
        page('index', 'Вариант франчайзи', {
          blocks: [{ id: 'hero', type: 'hero', props: { title: 'Вариант франчайзи' } }],
          seo: { title: 'Столярная мастерская' },
        }),
        page('ceny', 'Цены', { blocks: [], seo: { title: 'Цены на мебель в Перми' } }),
      ],
    })
    expect(entries.map(({ title }) => title)).toEqual(['Столярная мастерская', 'Цены'])
    // Название страницы стоит на первом экране, а в заголовке выдачи его нет — находим по тексту
    expect(entries[0]?.lines).toContain('Вариант франчайзи')
  })

  it('длинный краткий текст: в описании — начало, а целиком — строкой', () => {
    const short = `${'Плитка и сантехника под ключ, '.repeat(12)}в конце гидроизоляция`
    const { entries } = build({
      data: { types: [services], records: [record('uslugi', 'dlinnaya', 'Ванная', { short })] },
    })
    expect(entries[0]?.summary).not.toContain('гидроизоляция')
    expect(entries[0]?.lines).toEqual([short])
  })

  it('список записей со своими страницами в текст раздела не входит, без страниц — входит', () => {
    const list = page('uslugi', 'Услуги', {
      blocks: [
        { id: 'list', type: 'record-list', props: { recordType: 'uslugi', title: 'Чем поможем' } },
        text('a', 'Работаем по договору'),
      ],
    })
    const linesOf = (data: SiteRecords) =>
      build({ data, pages: [list] }).entries.find(({ href }) => href === '/uslugi/')?.lines
    expect(linesOf(records)).not.toContain('Ремонт ванной комнаты')
    // Заголовок самого списка остаётся: он бывает и главным на странице
    expect(linesOf(records)).toContain('Чем поможем')
    const without = {
      types: [{ ...services, template: null }],
      records: records.records.map((item) => ({ ...item, slug: null })),
    }
    expect(linesOf(without)).toContain('Ремонт ванной комнаты')
  })

  it('разделы — пункты меню на страницы сайта: без внешних, окон и пропавших страниц', () => {
    const item = (label: string, target: object) => ({ label, mobileLabel: '', ...target })
    const { sections, homeLabel, siteName } = build({
      pages: [page('uslugi', 'Услуги', { blocks: [text('ceny', 'Цены')] })],
      header: {
        menu: [
          item('Услуги', { page: 'uslugi' }),
          item('Цены', { page: 'uslugi', block: 'ceny' }),
          item('Telegram', { url: 'https://t.me/x' }),
          item('Заявка', { page: 'uslugi', window: true }),
          item('Нет', { page: 'net' }),
        ],
      },
      settings: { searchMarkup: { homeLabel: 'Начало' } },
    })
    expect(sections).toEqual([
      { label: 'Услуги', href: '/uslugi/' },
      { label: 'Цены', href: '/uslugi/#ceny' },
    ])
    expect({ homeLabel, siteName }).toEqual({ homeLabel: 'Начало', siteName: 'Студия' })
  })

  it('тип с ключом pages не смешивается со страницами, результат проходит схему', () => {
    const type = { ...services, key: 'pages' }
    const index = build({
      data: { types: [type], records: [record('pages', 'one', 'Одна')] },
      pages: [page('index', 'Главная', { blocks: [] })],
    })
    expect(index.entries.map((entry) => entry.in)).toEqual(['-pages', 'pages'])
    expect(SearchIndex.parse(JSON.parse(JSON.stringify(index)))).toEqual(index)
  })

  it('текст страницы не длиннее предела', () => {
    const body = Array.from({ length: 500 }, (_, index) => `Строка ${index} про плитку и ремонт`)
    const { entries } = build({
      pages: [
        page('dlinnaya', 'Длинная', {
          blocks: [
            text('a', body.join('\n\n')),
            text('b', body.map((line) => `${line}!`).join('\n\n')),
          ],
        }),
      ],
    })
    const size = entries[0]?.lines.join('').length ?? 0
    expect(size).toBeGreaterThan(SEARCH_TEXT_MAX - 100)
    expect(size).toBeLessThanOrEqual(SEARCH_TEXT_MAX)
  })
})
