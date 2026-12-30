import { describe, expect, it } from 'vitest'
import { CustomBlockDraft } from './custom-blocks'
import { PageContent } from './page'
import { recordListIssues, recordPlaceIssues } from './record-blocks'
import {
  PORTFOLIO_TYPE_KEY,
  recordPresetDescription,
  recordPresetFields,
  recordSectionContent,
  recordTemplateContent,
  recordTypeWords,
  SERVICES_TYPE_KEY,
} from './record-presets'
import {
  changedFieldKinds,
  knownFields,
  knownRecordValues,
  mergeRecordValues,
  NewRecordType,
  RecordFields,
  readKnownFields,
  recordTemplateKey,
  recordTemplateSlug,
  recordValueIssues,
  recordValuesSchema,
  siteRecordValues,
  typedRecordValues,
  withoutMedia,
} from './records'
import { mainHeadingBlock } from './seo'

const id = '3f1c2a4e-5b6d-4e7f-8a9b-0c1d2e3f4a5b'
const image = { mediaId: id, alt: 'Кухня' }
const issues = (fields: unknown) =>
  (RecordFields.safeParse(fields).error?.issues ?? []).map((issue) => issue.path.join('.'))
const text = { type: 'text', name: 'price', label: 'Цена' } as const

describe('поля типа записей', () => {
  it('связь — только в записях: свой блок её не принимает', () => {
    const relation = { type: 'relation', name: 'works', label: 'Работы', recordType: 'portfolio' }
    expect(RecordFields.parse([relation])[0]).toMatchObject({ max: 50, inCard: false })
    const block = { key: 'tariffs', title: 'Т', description: 'Т', fields: [relation] }
    expect(CustomBlockDraft.safeParse(block).success).toBe(false)
    const flagged = { ...block, fields: [{ ...text, inCard: true }] }
    expect(CustomBlockDraft.safeParse(flagged).success).toBe(false)
    const nested = { type: 'group', name: 'g', label: 'Г', fields: [relation] }
    expect(RecordFields.safeParse([nested]).success).toBe(false)
  })

  it('название записи встроено: ключ title занят, повторы ключей — ошибка', () => {
    expect(issues([{ ...text, name: 'title' }])).toEqual(['0.name'])
    expect(issues([text, text])).toEqual(['1.name'])
  })

  it('в карточке одно фото, один краткий текст, одна выделенная строка', () => {
    const photo = { type: 'image', name: 'a', label: 'А', inCard: true }
    const short = { type: 'textarea', name: 'c', label: 'В', inCard: true }
    expect(issues([photo, { ...photo, name: 'b' }])).toEqual(['1.inCard'])
    expect(issues([short, { ...short, name: 'd' }])).toEqual(['1.inCard'])
    const bold = { ...text, inCard: true, highlight: true }
    expect(issues([bold, { ...bold, name: 'other' }])).toEqual(['1.highlight'])
    expect(issues([{ ...text, highlight: true }])).toEqual(['0.highlight'])
    expect(issues([{ ...photo, highlight: true }])).toEqual(['0.highlight'])
    const group = { type: 'group', name: 'g', label: 'Г', inCard: true, fields: [text] }
    expect(issues([group])).toEqual(['0.inCard'])
  })

  it('смена вида поля с тем же ключом видна на всех уровнях, удаление и подпись — нет', () => {
    const before = RecordFields.parse([
      text,
      { type: 'repeater', name: 'list', label: 'Список', fields: [text] },
      { type: 'relation', name: 'works', label: 'Работы', recordType: 'portfolio' },
    ])
    const after = RecordFields.parse([
      { ...text, type: 'number' },
      { type: 'repeater', name: 'list', label: 'Список', fields: [{ ...text, type: 'boolean' }] },
      { type: 'relation', name: 'works', label: 'Работы', recordType: 'team' },
    ])
    expect(changedFieldKinds(before, after).map((issue) => issue.path.join('.'))).toEqual([
      'fields.0.type',
      'fields.1.fields.0.type',
      'fields.2.recordType',
    ])
    expect(changedFieldKinds(before, RecordFields.parse([{ ...text, label: 'Другая' }]))).toEqual(
      [],
    )
  })
})

describe('ключ удалённого поля', () => {
  const note = { type: 'textarea', name: 'note', label: 'Заметка' } as const
  const group = (...fields: object[]) => ({ type: 'group', name: 'g', label: 'Г', fields })
  const of = (...fields: object[]) => RecordFields.parse(fields)

  it('другому виду не достаётся и после нескольких сохранений, прежнему — возвращается', () => {
    let known = knownFields([], of(note, text))
    known = knownFields(known, of(text))
    known = knownFields(known, of({ ...text, label: 'Стоимость' }))
    const returned = changedFieldKinds(of(text), of(text, { ...note, type: 'text' }), known)
    expect(returned).toMatchObject([
      { path: ['fields', 1, 'name'], message: expect.stringContaining('«Заметка»') },
    ])
    expect(changedFieldKinds(of(text), of(text, note), known)).toEqual([])
  })

  it('внутри группы — так же, даже если убирали и саму группу', () => {
    const inner = { ...text, name: 'inner' }
    let known = knownFields([], of(group(inner, note)))
    known = knownFields(known, of(group(inner)))
    const other = of(group(inner, { ...note, type: 'text' }))
    const refused = [{ path: ['fields', 0, 'fields', 1, 'name'] }]
    expect(changedFieldKinds(of(group(inner)), other, known)).toMatchObject(refused)
    known = knownFields(known, of(text))
    expect(changedFieldKinds(of(text), other, known)).toMatchObject(refused)
    expect(changedFieldKinds(of(text), of(group(inner, note)), known)).toEqual([])
  })

  it('удалённых полей в группе больше, чем в неё помещается, — ключи помнятся и после чтения из базы', () => {
    const full = Array.from({ length: 29 }, (_, index) => ({ ...text, name: `f${index}` }))
    let known = knownFields([], of(group(...full, note)))
    // Каждое сохранение — новый запрос: история проходит через базу
    const next = (...fields: object[]) => {
      known = knownFields(readKnownFields(JSON.parse(JSON.stringify(known))), of(group(...fields)))
    }
    next(...full, { ...text, name: 'other' })
    next(...full)
    const back = (field: object) =>
      changedFieldKinds(of(group(...full)), of(group(...full, field)), known)
    expect(back({ ...note, type: 'text' })).toMatchObject([
      { path: ['fields', 0, 'fields', 29, 'name'] },
    ])
    expect(back(note)).toEqual([])
  })
})

it('пропавшая из медиатеки картинка уходит из значений на любом уровне', () => {
  const kept = { ...image, mediaId: 'other' }
  const values = { photo: image, rows: [{ photo: image, name: 'А' }, { photo: kept }], n: 0 }
  expect(withoutMedia(values, new Set([id]))).toEqual({
    rows: [{ name: 'А' }, { photo: kept }],
    n: 0,
  })
})

describe('значения записи', () => {
  const fields = RecordFields.parse([
    { ...text, required: true, maxLength: 10 },
    { type: 'select', name: 'kind', label: 'Вид', options: options('flat', 'house') },
    {
      type: 'repeater',
      name: 'items',
      label: 'Пункты',
      max: 2,
      fields: [
        { type: 'text', name: 'text', label: 'Пункт', required: true, maxLength: 5 },
        { type: 'number', name: 'n', label: 'Число' },
      ],
    },
    { type: 'relation', name: 'works', label: 'Работы', recordType: 'portfolio' },
  ])

  it('черновик сохраняется наполовину пустым, публикация требует обязательного', () => {
    expect(recordValueIssues(fields, {}, 'draft').issues).toEqual([])
    const empty = [{ path: ['content', 'values', 'price'], message: 'Заполните «Цена»' }]
    expect(recordValueIssues(fields, {}, 'publish').issues).toEqual(empty)
    expect(recordValueIssues(fields, { price: ' ' }, 'publish').issues).toEqual(empty)
    expect(recordValueIssues(fields, { price: 'а'.repeat(11) }, 'draft').issues).toHaveLength(1)
    expect(recordValueIssues(fields, { extra: 1 }, 'draft').issues).toEqual([
      {
        path: ['content', 'values', 'extra'],
        message: 'Поля с ключом «extra» у типа записей нет',
      },
    ])
  })

  it('выбор без ответа остаётся без ответа, а не первым вариантом', () => {
    const parsed = recordValuesSchema(fields, 'publish').parse({ price: '1' })
    expect(parsed).toEqual({ price: '1', items: [], works: [] })
  })

  it('пустые пункты в минимум не идут: такой список пропал бы с сайта целиком', () => {
    const rows = RecordFields.parse([
      {
        type: 'repeater',
        name: 'rows',
        label: 'Пункты',
        min: 2,
        fields: [{ ...text, required: false }],
      },
    ])
    const values = { rows: [{ [text.name]: 'Работа' }, {}] }
    expect(recordValueIssues(rows, values, 'draft').issues).toEqual([])
    expect(recordValueIssues(rows, values, 'publish').issues).toMatchObject([
      { path: ['content', 'values', 'rows'], message: expect.stringContaining('не меньше 2') },
    ])
    values.rows[1] = { [text.name]: 'Ещё' }
    expect(recordValueIssues(rows, values, 'publish').issues).toEqual([])
  })

  it('и внутри группы и повторителя: поле, добавленное позже, ничего не говорит само', () => {
    const years = {
      type: 'select',
      name: 'years',
      label: 'Гарантия',
      options: [
        { value: '5', label: '5 лет' },
        { value: '1', label: '1 год' },
      ],
    }
    const nested = (field: object) => [{ ...text, required: false }, field]
    const own = (field: object) =>
      RecordFields.parse([
        { type: 'group', name: 'specs', label: 'Характеристики', fields: nested(field) },
        { type: 'repeater', name: 'rows', label: 'Пункты', fields: nested(field) },
      ])
    const stored = { specs: { [text.name]: '1' }, rows: [{ [text.name]: '2' }] }
    for (const stage of ['draft', 'publish'] as const) {
      expect(recordValuesSchema(own(years), stage).parse(stored)).toEqual(stored)
    }
    expect(siteRecordValues(own(years), stored)).toEqual(stored)
    // Умолчание, заданное в поле явно, работает как на верхнем уровне
    expect(siteRecordValues(own({ ...years, default: '1' }), stored)).toEqual({
      specs: { [text.name]: '1', years: '1' },
      rows: [{ [text.name]: '2', years: '1' }],
    })
  })

  it('значение удалённого поля хранится, но наружу не выходит, и возвращается вместе с полем', () => {
    const stored = { price: '1', old: 'было', works: [id] }
    expect(knownRecordValues(fields, stored)).toEqual({ price: '1', works: [id] })
    const merged = mergeRecordValues(fields, stored, { price: '2' })
    expect(merged).toEqual({ price: '2', old: 'было' })
    const restored = RecordFields.parse([{ ...text, name: 'old' }])
    expect(knownRecordValues(restored, merged)).toEqual({ old: 'было' })
    // Вернули ключ с другим видом — прежнее значение ему не подходит
    const other = RecordFields.parse([{ type: 'number', name: 'old', label: 'Было' }])
    expect(knownRecordValues(other, merged)).toEqual({})
  })

  it('в форме недописанное остаётся: число ещё текстом, ссылка ещё без адреса', () => {
    const own = RecordFields.parse([
      { type: 'number', name: 'area', label: 'Площадь' },
      { type: 'link', name: 'more', label: 'Подробнее' },
      {
        type: 'group',
        name: 'specs',
        label: 'Характеристики',
        fields: [{ type: 'number', name: 'floors', label: 'Этажей' }],
      },
    ])
    const typed = {
      area: '1 5',
      more: { label: 'Смотреть' },
      specs: { floors: '-', gone: 'убрали' },
      old: 'убрали',
    }
    expect(typedRecordValues(own, typed)).toEqual({
      area: '1 5',
      more: { label: 'Смотреть' },
      specs: { floors: '-' },
    })
    // Сохранённое такого вида наружу по-прежнему не выходит
    expect(knownRecordValues(own, typed)).toEqual({ specs: {} })
  })

  it('в группе удалённое поле тоже хранится', () => {
    const group = RecordFields.parse([{ type: 'group', name: 'g', label: 'Г', fields: [text] }])
    expect(mergeRecordValues(group, { g: { price: '1', gone: 2 } }, { g: { price: '3' } })).toEqual(
      {
        g: { gone: 2, price: '3' },
      },
    )
  })

  describe('повторитель: значения удалённого поля пункта', () => {
    const name = { type: 'text' as const, name: 'name', label: 'Тариф' }
    const cost = { type: 'number' as const, name: 'cost', label: 'Цена' }
    const plans = (...inner: (typeof name | typeof cost)[]) =>
      RecordFields.parse([{ type: 'repeater', name: 'plans', label: 'Тарифы', fields: inner }])
    const stored = {
      plans: [
        { name: 'Базовый', cost: 900 },
        { name: 'Полный', cost: 1500 },
        { name: 'Особый', cost: 3000 },
      ],
    }
    const save = (...names: string[]) =>
      mergeRecordValues(plans(name), stored, { plans: names.map((value) => ({ name: value })) })

    it('пункты не меняли — значения возвращаются вместе с полем', () => {
      const saved = save('Базовый', 'Полный', 'Особый')
      expect(knownRecordValues(plans(name), saved)).toEqual({
        plans: [{ name: 'Базовый' }, { name: 'Полный' }, { name: 'Особый' }],
      })
      expect(knownRecordValues(plans(name, cost), saved)).toEqual(stored)
    })

    it('переставили, удалили, добавили — у каждого пункта своё', () => {
      expect(save('Особый', 'Базовый', 'Полный').plans).toEqual([
        { name: 'Особый', cost: 3000 },
        { name: 'Базовый', cost: 900 },
        { name: 'Полный', cost: 1500 },
      ])
      expect(save('Особый').plans).toEqual([{ name: 'Особый', cost: 3000 }])
      expect(save('Новый', 'Базовый', 'Полный', 'Особый').plans).toEqual([
        { name: 'Новый' },
        ...stored.plans,
      ])
    })

    it('пункт заменили другим — чужого значения он не получит, сколько бы их ни было', () => {
      expect(save('Новый', 'Полный', 'Особый').plans).toEqual([
        { name: 'Новый' },
        { name: 'Полный', cost: 1500 },
        { name: 'Особый', cost: 3000 },
      ])
      expect(save('А', 'Б', 'Особый').plans).toEqual([
        { name: 'А' },
        { name: 'Б' },
        { name: 'Особый', cost: 3000 },
      ])
    })

    it('одинаковые пункты: все на месте — каждому своё, часть убрали — никому', () => {
      const twins = {
        plans: [
          { name: 'Базовый', cost: 900 },
          { name: 'Базовый', cost: 1200 },
        ],
      }
      const merge = (...names: string[]) =>
        mergeRecordValues(plans(name), twins, { plans: names.map((value) => ({ name: value })) })
      expect(merge('Базовый', 'Базовый').plans).toEqual(twins.plans)
      expect(merge('Базовый').plans).toEqual([{ name: 'Базовый' }])
    })
  })

  it('на сайте негодное поле пропускается, остальное остаётся', () => {
    const stored = {
      price: 'слишком длинная цена',
      kind: 'castle',
      items: [{ text: 'Да', n: 'не число' }, { text: 'Длинный пункт' }],
      works: [id],
      secret: 'поле удалили',
    }
    expect(siteRecordValues(fields, stored)).toEqual({ items: [{ text: 'Да' }], works: [id] })
    expect(siteRecordValues(fields, { items: Array(3).fill({ text: 'а' }) })).toEqual({})
    expect(siteRecordValues(fields, null)).toEqual({})
  })
})

describe('предустановки', () => {
  const services = recordPresetFields('services', new Set([PORTFOLIO_TYPE_KEY]))
  const portfolio = recordPresetFields('portfolio', new Set([SERVICES_TYPE_KEY]))

  it('поля услуг и портфолио — как в макете', () => {
    expect(services.map((field) => field.label)).toEqual([
      'Фото',
      'Цена',
      'Коротко',
      'Что входит',
      'Описание',
      'Работы из портфолио',
    ])
    expect(services.filter((field) => field.inCard).map((field) => field.name)).toEqual([
      'photo',
      'price',
      'short',
    ])
    expect(portfolio.map((field) => field.label)).toEqual([
      'Фотографии',
      'Услуга',
      'Год',
      'Рассказ о работе',
    ])
  })

  it('связь ставится, только если второй тип есть', () => {
    const none = new Set<string>()
    for (const preset of ['services', 'portfolio', 'custom'] as const) {
      expect(recordPresetFields(preset, none).some((field) => field.type === 'relation')).toBe(
        false,
      )
    }
    expect(recordPresetFields('custom', none)).toEqual([])
    // И подпись выбора поле, которого не будет, не обещает
    expect(recordPresetDescription('portfolio', none)).not.toContain('услуга')
    expect(recordPresetDescription('portfolio', new Set([SERVICES_TYPE_KEY]))).toContain('услуга')
  })

  it('слова для админки есть у готовых типов, пока их слово не поменяли', () => {
    expect(recordTypeWords({ key: 'uslugi', accusative: 'услугу' })).toEqual({
      one: 'Услуга',
      many: 'услуги',
    })
    const common = { one: 'Название', many: 'записи' }
    expect(recordTypeWords({ key: 'uslugi', accusative: 'программу' })).toEqual(common)
    expect(recordTypeWords({ key: 'team', accusative: 'сотрудника' })).toEqual(common)
  })

  it('шаблон и страница раздела проходят проверку страницы и блоков записей', () => {
    for (const [key, title, fields] of [
      ['uslugi', 'Услуги', services],
      ['portfolio', 'Портфолио', portfolio],
      ['team', 'Команда', []],
    ] as const) {
      const type = { key, title, fields: [...fields] }
      const template = recordTemplateContent(type)
      expect(template.seo?.noindex).toBe(true)
      expect(recordPlaceIssues(template.blocks, 'template')).toEqual([])
      expect(recordListIssues(template.blocks, new Set([key]))).toEqual([])
      const section = recordSectionContent(type)
      expect(recordPlaceIssues(section.blocks, 'page')).toEqual([])
      expect(recordListIssues(section.blocks, new Set([key]))).toEqual([])
      // Страница раздела — один список: его заголовок и есть h1
      expect(section.blocks.map((block) => block.type)).toEqual(['record-list'])
      expect(mainHeadingBlock(section.blocks)?.props).toMatchObject({ title, recordType: key })
    }
  })

  it('свой тип просит ключ и название, у готовых они свои', () => {
    expect(NewRecordType.parse({ preset: 'services' })).toEqual({
      preset: 'services',
      createSection: true,
    })
    expect(NewRecordType.safeParse({ preset: 'custom', title: 'Команда' }).success).toBe(false)
    expect(NewRecordType.safeParse({ preset: 'services', key: 'x' }).success).toBe(false)
  })
})

describe('блоки записей на странице', () => {
  const page = PageContent.parse({
    blocks: [
      { id: 'a', type: 'record-hero', props: {} },
      { id: 'b', type: 'record-fields', props: { items: [{ field: 'price' }] } },
      { id: 'c', type: 'record-list', props: { source: 'relation', relation: 'works' } },
      { id: 'd', type: 'record-list', props: {} },
      { id: 'e', type: 'record-list', props: { recordType: 'gone' } },
      { id: 'f', type: 'record-list', hidden: true, props: {} },
    ],
  })

  it('поля записи ставятся только в шаблон', () => {
    expect(recordPlaceIssues(page.blocks, 'page').map((issue) => issue.path.join('.'))).toEqual([
      'blocks.0.type',
      'blocks.1.type',
      'blocks.2.props.source',
    ])
    expect(recordPlaceIssues(page.blocks, 'template')).toEqual([])
  })

  it('список без типа и с удалённым типом не публикуется; скрытый — не мешает', () => {
    const found = recordListIssues(page.blocks, new Set(['uslugi']))
    expect(found.map((issue) => issue.path.join('.'))).toEqual([
      'blocks.3.props.recordType',
      'blocks.4.props.recordType',
    ])
  })
})

it('адрес шаблона не пройдёт как адрес обычной страницы и читается обратно', () => {
  expect(recordTemplateSlug('uslugi')).toBe('-uslugi')
  expect(recordTemplateKey('-uslugi')).toBe('uslugi')
  expect(recordTemplateKey('uslugi')).toBeUndefined()
  expect(recordTemplateKey('--a')).toBeUndefined()
})

it('картинка записи — та же, что у блоков: без описания не проходит', () => {
  const fields = RecordFields.parse([{ type: 'image', name: 'photo', label: 'Фото' }])
  expect(recordValueIssues(fields, { photo: image }, 'draft').issues).toEqual([])
  expect(
    recordValueIssues(fields, { photo: { ...image, alt: '' } }, 'draft').issues[0]?.path,
  ).toEqual(['content', 'values', 'photo', 'alt'])
})

function options(...values: string[]) {
  return values.map((value) => ({ value, label: value }))
}
