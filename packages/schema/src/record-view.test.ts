import { describe, expect, it, vi } from 'vitest'
import { recordFields, recordList } from './blocks'
import { PageContent } from './page'
import {
  PORTFOLIO_TYPE_KEY,
  recordFilterAllLabel,
  recordPresetFields,
  SERVICES_TYPE_KEY,
} from './record-presets'
import {
  formatRecordNumber,
  hasFilterOptions,
  optionalCardFields,
  recordCard,
  recordFieldLinks,
  recordFieldViews,
  recordIndex,
  recordListView,
  recordPage,
  recordPages,
  type SiteRecord,
  type SiteRecords,
} from './record-view'
import { type RecordFieldInput, RecordFields } from './records'

const mediaId = '3f1c2a4e-5b6d-4e7f-8a9b-0c1d2e3f4a5b'
const otherId = '00000000-0000-4000-8000-000000000002'
const photo = { mediaId, alt: 'Кухня после ремонта' }
const record = (
  type: string,
  id: string,
  title: string,
  values: Record<string, unknown> = {},
  slug: string | null = `${type}/${id}`,
): SiteRecord => ({ id, type, title, slug, values, publishedAt: '2026-12-01T10:00:00.000Z' })

const template = {
  content: PageContent.parse({
    blocks: [{ id: 'record', type: 'record-hero', props: {} }],
    seo: { noindex: true, title: 'Шаблон' },
  }),
  publishedAt: '2026-12-10T10:00:00.000Z',
  hiddenBlockIds: [],
}
const data: SiteRecords = {
  types: [
    {
      key: 'uslugi',
      title: 'Услуги',
      section: { slug: 'uslugi', title: 'Услуги' },
      fields: recordPresetFields('services', new Set([PORTFOLIO_TYPE_KEY])),
      template,
    },
    {
      key: 'portfolio',
      title: 'Портфолио',
      section: { slug: 'portfolio', title: 'Портфолио' },
      fields: recordPresetFields('portfolio', new Set([SERVICES_TYPE_KEY])),
      template: null,
    },
  ],
  records: [
    record('uslugi', 'remont', 'Ремонт квартир под ключ', {
      photo,
      price: 'от 9 000 ₽/м²',
      short: 'Берём на себя всё:\nот демонтажа до мебели.',
      included: [{ text: 'Замер' }, { text: 'Закупка' }],
      works: ['flat', 'gone', 'studio'],
    }),
    record('uslugi', 'dizayn', 'Дизайн-проект'),
    record('uslugi', 'ofisy', 'Ремонт офисов'),
    record('portfolio', 'flat', 'Квартира, 64 м²', work('remont', '2026'), null),
    record('portfolio', 'studio', 'Студия', work('remont', '2026'), null),
    record('portfolio', 'kitchen', 'Кухня', work('dizayn', '2025'), null),
  ],
}
const index = recordIndex(data)
const of = (id: string) => index.byId.get(id) as SiteRecord
const list = (props: Record<string, unknown>, current?: SiteRecord) =>
  recordListView(recordList.props.parse(props), index, current)

describe('карточка записи', () => {
  it('услуга: фото, название, краткий текст, цена строкой; карточка — ссылка', () => {
    expect(recordCard(of('remont'), index)).toEqual({
      id: 'remont',
      title: 'Ремонт квартир под ключ',
      href: '/uslugi/remont/',
      photo,
      text: 'Берём на себя всё:\nот демонтажа до мебели.',
      highlight: 'от 9 000 ₽/м²',
      meta: '',
      filters: [],
    })
  })

  it('работа: услуга и год через запятую, без своей страницы — не ссылка', () => {
    const card = recordCard(of('flat'), index)
    expect(card).toMatchObject({ meta: 'Ремонт квартир под ключ, 2026', href: undefined, photo })
    expect(recordCard(of('flat'), index, ['service']).meta).toBe('2026')
  })

  it('скрыть можно всё, кроме названия, фото и краткого текста: у услуг — цену', () => {
    const [services, portfolio] = data.types
    expect(optionalCardFields(services?.fields ?? []).map((field) => field.label)).toEqual(['Цена'])
    expect(optionalCardFields(portfolio?.fields ?? []).map((field) => field.label)).toEqual([
      'Услуга',
      'Год',
    ])
    expect(recordCard(of('remont'), index, ['price', 'short'])).toMatchObject({
      highlight: '',
      text: expect.stringContaining('Берём'),
    })
  })

  it('год остаётся годом, а большие числа — с разрядами', () => {
    expect(formatRecordNumber(2026)).toBe('2026')
    expect(formatRecordNumber(180000).replaceAll(/\s/g, ' ')).toBe('180 000')
  })

  it('дробь — со всеми знаками: малое число нулём не становится', () => {
    expect([0.0000004, -0.0000004, 0.1234567, 0].map(formatRecordNumber)).toEqual([
      '0,0000004',
      '-0,0000004',
      '0,1234567',
      '0',
    ])
  })

  it('мельче двадцатого знака — тоже не нуль, а у самого нуля нет минуса', () => {
    expect([1e-21, -1e-21, -0].map(formatRecordNumber)).toEqual([
      '0,000000000000000000001',
      '-0,000000000000000000001',
      '0',
    ])
  })
})

describe('список записей', () => {
  it('по порядку, вручную и не больше заданного; снятая запись пропускается', () => {
    const ids = (view: ReturnType<typeof list>) => view?.cards.map((card) => card.id)
    expect(ids(list({ recordType: 'uslugi', limit: 2 }))).toEqual(['remont', 'dizayn'])
    const uuid = '00000000-0000-4000-8000-000000000001'
    const picked = recordIndex({
      ...data,
      records: [...data.records, { ...of('ofisy'), id: uuid }],
    })
    const props = { recordType: 'uslugi', pick: 'manual', records: [mediaId, uuid] }
    expect(ids(recordListView(recordList.props.parse(props), picked))).toEqual([uuid])
  })

  it('на странице записи её самой в списке нет, и предел считается без неё', () => {
    const ids = (props: Record<string, unknown>) =>
      list({ recordType: 'uslugi', ...props }, of('dizayn'))?.cards.map((card) => card.id)
    expect(ids({ limit: 2 })).toEqual(['remont', 'ofisy'])
    const manual = {
      ...data,
      records: data.records.map((item) => ({
        ...item,
        id: item.id === 'dizayn' ? mediaId : item.id === 'ofisy' ? otherId : item.id,
      })),
    }
    const picked = recordIndex(manual)
    const props = recordList.props.parse({
      recordType: 'uslugi',
      pick: 'manual',
      records: [mediaId, otherId],
      limit: 1,
    })
    expect(recordListView(props, picked, picked.byId.get(mediaId))?.cards).toMatchObject([
      { id: otherId },
    ])
  })

  it('на странице записи — не больше пятидесяти, на обычной — все', () => {
    const many = recordIndex({
      ...data,
      records: Array.from({ length: 80 }, (_, index) => ({ ...of('ofisy'), id: `o${index}` })),
    })
    const count = (props: Record<string, unknown>, current?: SiteRecord) =>
      recordListView(recordList.props.parse({ recordType: 'uslugi', ...props }), many, current)
        ?.cards.length
    expect(count({})).toBe(80)
    expect(count({}, of('remont'))).toBe(50)
    expect(count({ limit: 70 }, of('remont'))).toBe(50)
    expect(count({ limit: 3 }, of('remont'))).toBe(3)
  })

  it('фильтр — по связи, только встретившиеся варианты, в порядке записей', () => {
    expect(list({ recordType: 'portfolio', filter: true })?.filter).toEqual({
      label: 'Услуга',
      all: 'Все работы',
      options: [
        { value: 'remont', label: 'Ремонт квартир под ключ' },
        { value: 'dizayn', label: 'Дизайн-проект' },
      ],
    })
    // Одна услуга на весь список ничего не отбирает
    expect(list({ recordType: 'portfolio', filter: true, limit: 2 })?.filter).toBeNull()
    expect(list({ recordType: 'uslugi', filter: true })?.filter).toBeNull()
  })

  it('есть ли фильтр — известно со второго варианта, а не после обхода всего типа', () => {
    const fields = RecordFields.parse([
      { type: 'relation', name: 'next', label: 'Дальше', recordType: 'uslugi', inCard: true },
    ])
    const many = Array.from({ length: 500 }, (_, i) =>
      record('uslugi', `${i}`, `Услуга ${i}`, { next: [`${(i + 1) % 500}`] }),
    )
    const [type] = data.types
    const index = recordIndex({ types: type ? [{ ...type, fields }] : [], records: many })
    const byId = new Map(index.byId)
    const read = vi.spyOn(byId, 'get')
    const own = index.types.get('uslugi')
    if (!own) throw new Error('Нет типа')
    expect(hasFilterOptions(own, many, { ...index, byId, byType: new Map() })).toBe(true)
    expect(read).toHaveBeenCalledTimes(2)
    // Один вариант на всех ничего не отбирает — так же решает и сам список
    const same = many.slice(0, 3).map((item) => ({ ...item, values: { next: ['7'] } }))
    expect(hasFilterOptions(own, same, index)).toBe(false)
  })

  it('«показать все» — словами готового типа, пока его не переименовали', () => {
    expect(recordFilterAllLabel({ key: 'uslugi', title: 'Услуги' })).toBe('Все услуги')
    expect(recordFilterAllLabel({ key: 'portfolio', title: 'Проекты' })).toBe('Все')
    expect(recordFilterAllLabel({ key: 'team', title: 'Команда' })).toBe('Все')
  })

  it('кнопка ведёт в раздел; без подписи её нет', () => {
    expect(list({ recordType: 'uslugi', button: 'Все услуги' })?.more).toEqual({
      label: 'Все услуги',
      href: '/uslugi/',
      place: 'below',
    })
    expect(list({ recordType: 'uslugi' })?.more).toBeNull()
  })

  it('из поля записи: порядок поля, удалённые пропущены, ссылка у заголовка', () => {
    const props = { source: 'relation', relation: 'works', button: 'Всё портфолио' }
    const view = list(props, of('remont'))
    expect(view?.cards.map((card) => card.id)).toEqual(['flat', 'studio'])
    expect(view?.more).toMatchObject({ href: '/portfolio/', place: 'heading' })
    expect(list(props, of('dizayn'))).toBeNull()
    expect(list({ ...props, relation: 'gone' }, of('remont'))).toBeNull()
  })

  it('на странице записи её самой в списке нет; неизвестный тип — пусто', () => {
    const cards = list({ recordType: 'uslugi' }, of('remont'))?.cards
    expect(cards?.map((card) => card.id)).toEqual(['dizayn', 'ofisy'])
    expect(list({ recordType: 'gone' })).toBeNull()
    expect(list({})).toBeNull()
  })
})

describe('поля записи на её странице', () => {
  const fields: RecordFieldInput[] = [
    { type: 'boolean', name: 'warranty', label: 'Гарантия' },
    { type: 'number', name: 'days', label: 'Дней' },
    { type: 'link', name: 'video', label: 'Видео' },
    { type: 'select', name: 'kind', label: 'Вид', options: [opt('a', 'А'), opt('b', 'Б')] },
    { type: 'group', name: 'size', label: 'Размер', fields: [numberField('w'), numberField('h')] },
    { type: 'repeater', name: 'steps', label: 'Шаги', fields: [textField('t'), textField('d')] },
    { type: 'textarea', name: 'story', label: 'Рассказ' },
  ]
  const values = {
    warranty: true,
    days: 21,
    video: { label: 'Смотреть', href: '/video' },
    kind: 'b',
    size: { w: 3 },
    steps: [{ t: 'Замер', d: 'Бесплатно' }],
    story: '',
  }
  const own = recordIndex({
    types: [
      { key: 'team', title: 'Т', section: null, fields: RecordFields.parse(fields), template },
    ],
    records: [record('team', 'one', 'Один', values)],
  })
  const views = (items: { field: string; title?: string }[], from = own, id = 'one') =>
    recordFieldViews(recordFields.props.parse({ items }), from.byId.get(id) as SiteRecord, from)

  it('каждый вид — своим выводом; пустые и удалённые поля пропущены с заголовком', () => {
    const names = [...fields.map((field) => ({ field: field.name })), { field: 'gone' }]
    expect(views(names).map(({ name, value }) => [name, value])).toEqual([
      ['warranty', { kind: 'text', text: 'Да' }],
      ['days', { kind: 'text', text: '21' }],
      ['video', { kind: 'link', link: { label: 'Смотреть', href: '/video' } }],
      ['kind', { kind: 'text', text: 'Б' }],
      [
        'size',
        {
          kind: 'group',
          fields: [{ name: 'w', title: 'w', value: { kind: 'text', text: '3' } }],
        },
      ],
      [
        'steps',
        {
          kind: 'items',
          items: [
            [
              { name: 't', title: 't', value: { kind: 'text', text: 'Замер' } },
              { name: 'd', title: 'd', value: { kind: 'text', text: 'Бесплатно' } },
            ],
          ],
        },
      ],
    ])
  })

  it('ссылки — и из групп, и из пунктов', () => {
    const link = (href: string) => ({ kind: 'link' as const, link: { label: 'Да', href } })
    const view = (value: Parameters<typeof recordFieldLinks>[0][number]['value']) => ({
      name: 'a',
      title: 'А',
      value,
    })
    const found = recordFieldLinks([
      view(link('/1')),
      view({ kind: 'text', text: '/no' }),
      view({ kind: 'group', fields: [view(link('/2'))] }),
      view({ kind: 'items', items: [[view(link('/3'))], [view(link('/4'))]] }),
    ])
    expect(found.map(({ href }) => href)).toEqual(['/1', '/2', '/3', '/4'])
  })

  it('свой заголовок, список с галочками, фото сеткой и связи ссылками', () => {
    const service = views(
      [{ field: 'included' }, { field: 'photo', title: 'Как выглядит' }, { field: 'works' }],
      index,
      'remont',
    )
    expect(service).toEqual([
      {
        name: 'included',
        title: 'Что входит',
        value: { kind: 'checks', items: ['Замер', 'Закупка'] },
      },
      { name: 'photo', title: 'Как выглядит', value: { kind: 'images', images: [photo] } },
      {
        name: 'works',
        title: 'Работы из портфолио',
        value: {
          kind: 'records',
          items: [
            { title: 'Квартира, 64 м²', href: undefined },
            { title: 'Студия', href: undefined },
          ],
        },
      },
    ])
  })
})

describe('страница записи', () => {
  it('блоки — из шаблона, SEO — из записи; noindex шаблона на неё не переходит', () => {
    const page = recordPage(of('remont'), index)
    expect(page).toMatchObject({
      slug: 'uslugi/remont',
      title: 'Ремонт квартир под ключ',
      publishedAt: template.publishedAt,
      modifiedAt: template.publishedAt,
    })
    expect(page?.content.blocks).toBe(template.content.blocks)
    expect(page?.content.seo).toEqual({
      description: 'Берём на себя всё: от демонтажа до мебели.',
      image: { mediaId },
      imageAlt: photo.alt,
    })
  })

  it('своё SEO записи главнее, длинный краткий текст обрезан по слову', () => {
    const seo = { title: 'Своё', description: 'Своё описание', image: { mediaId } }
    const own = { ...of('remont'), seo }
    expect(recordPage(own, index)?.content.seo).toEqual(seo)
    const long = { ...of('remont'), values: { short: 'слово '.repeat(80) } }
    const description = recordPage(long, index)?.content.seo?.description ?? ''
    expect(description.length).toBeLessThanOrEqual(300)
    expect(description.endsWith('слово…')).toBe(true)
  })

  it('страниц нет у типа без шаблона', () => {
    expect(recordPages(index).map((page) => page.slug)).toEqual([
      'uslugi/remont',
      'uslugi/dizayn',
      'uslugi/ofisy',
    ])
    expect(recordPages(recordIndex(null))).toEqual([])
  })
})

function work(service: string, year: string) {
  return { photos: [{ image: photo }], service: [service], year }
}
function opt(value: string, label: string) {
  return { value, label }
}
function numberField(name: string) {
  return { type: 'number' as const, name, label: name }
}
function textField(name: string) {
  return { type: 'text' as const, name, label: name }
}
