import {
  PORTFOLIO_TYPE_KEY,
  recordFieldViews,
  recordHeroView,
  recordIndex,
  recordPresetFields,
  SERVICES_TYPE_KEY,
  type SiteRecord,
} from '@averra/schema'
import { describe, expect, it } from 'vitest'
import { newRecordBlockProps, recordKeysOnPage, sampleRecord } from './record-preview'

const both = new Set([SERVICES_TYPE_KEY, PORTFOLIO_TYPE_KEY])
const services = {
  key: SERVICES_TYPE_KEY,
  title: 'Услуги',
  section: { slug: 'uslugi', title: 'Услуги', published: true },
  fields: recordPresetFields('services', both),
}
const portfolio = {
  key: PORTFOLIO_TYPE_KEY,
  title: 'Портфолио',
  section: { slug: 'portfolio', title: 'Портфолио', published: true },
  fields: recordPresetFields('portfolio', both),
}
const list = (props: Record<string, unknown>) => ({ type: 'record-list', props })

describe('какие записи нужны странице', () => {
  it('типы списков и самого шаблона, без повторов; обычной странице — ничего', () => {
    expect(recordKeysOnPage([{ type: 'hero', props: {} }])).toEqual([])
    expect(recordKeysOnPage(undefined)).toEqual([])
    expect(
      recordKeysOnPage(
        [
          list({ recordType: 'uslugi' }),
          list({ recordType: 'portfolio' }),
          list({ recordType: 'uslugi' }),
          // Недописанный и кривой ключ не роняют запрос остальных
          list({}),
          list({ recordType: 'Не ключ' }),
          list({ source: 'relation', relation: 'works', recordType: 'blog' }),
        ],
        'komanda',
      ),
    ).toEqual(['komanda', 'portfolio', 'uslugi'])
  })
})

describe('пример записи', () => {
  const work: SiteRecord = {
    id: 'work-1',
    type: 'portfolio',
    title: 'Квартира',
    slug: 'portfolio/kvartira',
    values: {},
    publishedAt: null,
  }
  const siteType = (type: typeof services) => ({ ...type, template: null })

  it('заполнены все поля, связь — из настоящих записей', () => {
    const sample = sampleRecord(services, [work], 'image-1')
    const index = recordIndex({
      types: [siteType(services), siteType(portfolio)],
      records: [work],
    })
    expect(sample.slug).toBe('uslugi/primer')
    expect(recordHeroView(sample, index)).toMatchObject({
      title: 'Название записи',
      highlight: 'Цена',
      photo: { mediaId: 'image-1' },
    })
    const views = recordFieldViews(
      { items: services.fields.map(({ name }) => ({ field: name })) },
      sample,
      index,
    )
    expect(views.map(({ name }) => name)).toEqual(services.fields.map(({ name }) => name))
  })

  it('медиатека пустая — фото нет, остальное на месте; раздела нет — нет и адреса', () => {
    const sample = sampleRecord({ ...portfolio, section: null }, [], undefined)
    expect(sample.slug).toBeNull()
    expect(sample.values).not.toHaveProperty('photos')
    expect(sample.values).toHaveProperty('year', 'Год')
  })
})

describe('с чего начинается блок записей', () => {
  const types = [services, portfolio]
  const page = { types, slug: 'index', templateKey: undefined, blocks: [] }

  it('на обычной странице — первый тип, на странице раздела — свой', () => {
    expect(newRecordBlockProps('record-list', page)).toEqual({
      title: 'Услуги',
      recordType: 'uslugi',
    })
    expect(newRecordBlockProps('record-list', { ...page, slug: 'portfolio' })).toEqual({
      title: 'Портфолио',
      recordType: 'portfolio',
    })
    expect(newRecordBlockProps('record-list', { ...page, types: [] })).toBeUndefined()
    expect(newRecordBlockProps('hero', page)).toBeUndefined()
  })

  it('в шаблоне — связь, которой ещё нет, и поля, которых ещё нет', () => {
    const template = { ...page, slug: '-uslugi', templateKey: 'uslugi' }
    const works = { title: 'Работы из портфолио', source: 'relation', relation: 'works' }
    expect(newRecordBlockProps('record-list', template)).toEqual(works)
    expect(
      newRecordBlockProps('record-list', { ...template, blocks: [list(works)] }),
    ).toHaveProperty('recordType', 'uslugi')
    expect(newRecordBlockProps('record-fields', template)).toEqual({
      items: [{ field: 'included' }, { field: 'description' }],
    })
    const shown = { type: 'record-fields', props: { items: [{ field: 'included' }] } }
    expect(newRecordBlockProps('record-fields', { ...template, blocks: [shown] })).toEqual({
      items: [{ field: 'description' }],
    })
  })
})
