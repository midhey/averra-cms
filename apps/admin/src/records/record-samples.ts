import { PORTFOLIO_TYPE_KEY, recordPresetFields } from '@averra/schema'
import type { RecordRow, RecordTypeView, RecordView } from './record-format'

// Образцы ответов API для тестов: «Услуги» из готового набора и записи к ним

export const sampleTime = '2026-12-23T10:00:00.000Z'

export const servicesType = (over: Partial<RecordTypeView> = {}): RecordTypeView => ({
  key: 'uslugi',
  title: 'Услуги',
  accusative: 'услугу',
  section: { slug: 'uslugi', title: 'Услуги', published: true },
  ownPages: true,
  fields: recordPresetFields('services', new Set([PORTFOLIO_TYPE_KEY])),
  template: { slug: '-uslugi', published: true },
  records: 3,
  publishedRecords: 2,
  pagesLive: true,
  updatedAt: sampleTime,
  ...over,
})

export const recordRow = (id: string, title: string, over: Partial<RecordRow> = {}): RecordRow => ({
  id,
  slug: id,
  title,
  values: {},
  live: true,
  address: `uslugi/${id}`,
  publishedAt: sampleTime,
  updatedAt: sampleTime,
  hasUnpublishedChanges: false,
  ...over,
})

export const recordView = (over: Partial<RecordView> = {}): RecordView => ({
  id: 'remont',
  type: 'uslugi',
  slug: 'remont',
  title: 'Ремонт квартир',
  content: { values: { price: '9 000 ₽' } },
  published: { title: 'Ремонт квартир', content: { values: { price: '9 000 ₽' } } },
  address: 'uslugi/remont',
  publishedAt: sampleTime,
  updatedAt: sampleTime,
  hasUnpublishedChanges: false,
  pageGaps: [],
  ...over,
})
