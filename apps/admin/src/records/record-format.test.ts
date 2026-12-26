import { RecordFields, recordPresetFields, SERVICES_TYPE_KEY } from '@averra/schema'
import { describe, expect, it } from 'vitest'
import {
  filterRecords,
  listFields,
  pageGapsOf,
  recordAddressPrefix,
  recordCellText,
  recordLiveUrl,
  recordPhotoId,
  recordsSummary,
  suggestRecordSlug,
} from './record-format'
import { recordRow, sampleTime, servicesType } from './record-samples'

const portfolio = recordPresetFields('portfolio', new Set([SERVICES_TYPE_KEY]))
const mediaId = '00000000-0000-4000-8000-0000000000aa'

describe('список записей', () => {
  it('сведения: сколько всего, сколько на сайте и где раздел', () => {
    const rows = [{ publishedAt: sampleTime }, { publishedAt: sampleTime }, { publishedAt: null }]
    expect(recordsSummary(servicesType(), rows)).toBe('3 записи, 2 на сайте · раздел /uslugi')
    expect(recordsSummary({ section: null }, [])).toBe('Записей нет · страницы раздела нет')
  })

  it('столбцы — поля карточки без фото и краткого текста', () => {
    expect(listFields(servicesType().fields).map(({ name }) => name)).toEqual(['price'])
    expect(listFields(portfolio).map(({ name }) => name)).toEqual(['service', 'year'])
  })

  it('фото — первое выбранное, недописанный пункт пропускается', () => {
    const photos = { photos: [{}, { image: { mediaId, alt: 'Фото' } }] }
    expect(recordPhotoId(portfolio, photos)).toBe(mediaId)
    expect(recordPhotoId(portfolio, {})).toBeUndefined()
    expect(recordPhotoId(servicesType().fields, { photo: { mediaId, alt: '' } })).toBe(mediaId)
  })

  it('значение столбца — текстом: связь названиями, удалённая связь не видна', () => {
    const [, service, year] = portfolio
    if (!service || !year) throw new Error('нет полей портфолио')
    expect(recordCellText(service, ['a', 'gone', 'b'], { a: 'Ремонт', b: 'Дизайн' })).toBe(
      'Ремонт, Дизайн',
    )
    expect(recordCellText(service, ['gone'], {})).toBeUndefined()
    expect(recordCellText(year, '2026', {})).toBe('2026')
    expect(recordCellText(year, '', {})).toBeUndefined()
    const [agree, kind] = RecordFields.parse([
      { type: 'boolean', name: 'urgent', label: 'Срочно' },
      {
        type: 'select',
        name: 'kind',
        label: 'Вид',
        options: [
          { value: 'new', label: 'Новостройка' },
          { value: 'old', label: 'Вторичка' },
        ],
      },
    ])
    if (!agree || !kind) throw new Error('нет полей')
    expect(recordCellText(agree, false, {})).toBe('Нет')
    expect(recordCellText(kind, 'new', {})).toBe('Новостройка')
  })

  it('поиск — по названию, адресу и столбцам, «е» и «ё» равны', () => {
    const rows = [
      recordRow('priemka', 'Приёмка квартиры'),
      recordRow('remont', 'Ремонт', { values: { price: 'от 9 000 ₽' } }),
    ]
    const found = (query: string) =>
      filterRecords(rows, query, servicesType(), {}).map(({ id }) => id)
    expect(found('приемка')).toEqual(['priemka'])
    expect(found('/remont')).toEqual(['remont'])
    expect(found('9 000')).toEqual(['remont'])
    expect(found('  ')).toEqual(['priemka', 'remont'])
    expect(found('бассейн')).toEqual([])
  })
})

describe('адрес записи', () => {
  it('из названия, свободный среди занятых', () => {
    expect(suggestRecordSlug('Ремонт квартир', [])).toBe('remont-kvartir')
    expect(suggestRecordSlug('Ремонт квартир', ['remont-kvartir', 'remont-kvartir-2'])).toBe(
      'remont-kvartir-3',
    )
    expect(suggestRecordSlug('3 комнаты', [])).toBe('3-komnaty')
    expect(suggestRecordSlug('  ', [])).toBe('')
    expect(suggestRecordSlug('Очень длинное название услуги '.repeat(6), []).length).toBeLessThan(
      64,
    )
  })

  it('начало адреса — раздел, у главной и без раздела — корень', () => {
    expect(recordAddressPrefix({ slug: 'uslugi' })).toBe('/uslugi/')
    expect(recordAddressPrefix({ slug: 'index' })).toBe('/')
    expect(recordAddressPrefix(null)).toBe('/')
  })

  it('ссылка на сайт — только когда страница записи открывается', () => {
    const at = { address: 'uslugi/remont', pageGaps: [] }
    expect(recordLiveUrl('https://remont.example/', at)).toMatch(
      /^https:\/\/remont\.example\/uslugi\/remont/,
    )
    expect(recordLiveUrl(null, at)).toBeNull()
    expect(recordLiveUrl('https://remont.example', { ...at, pageGaps: ['template'] })).toBeNull()
    expect(recordLiveUrl('https://remont.example', { address: null, pageGaps: null })).toBeNull()
    expect(pageGapsOf(['record', 'section'])).toEqual(['section'])
    expect(pageGapsOf(null)).toEqual([])
  })
})
