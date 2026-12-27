import { RecordFields, recordPresetFields, SERVICES_TYPE_KEY } from '@averra/schema'
import { describe, expect, it } from 'vitest'
import { emptyValue } from '../forms/json-schema'
import {
  errorsAfterEdit,
  liveText,
  pickSchemaFields,
  publishedDay,
  recordBody,
  recordErrors,
  recordFormOf,
  recordFormParts,
  recordFormSchema,
  recordStatus,
  sameRecordForm,
  seoSourceText,
} from './record-form'
import { recordView, sampleTime, servicesType } from './record-samples'

const portfolio = recordPresetFields('portfolio', new Set([SERVICES_TYPE_KEY]))
const names = (fields: readonly { name: string }[]) => fields.map(({ name }) => name)

describe('форма записи', () => {
  it('поля карточки — рядом с фото, остальные — ниже; без одиночного фото — просто столбик', () => {
    const services = recordFormParts(servicesType().fields)
    expect(services.photo?.name).toBe('photo')
    expect(names(services.head)).toEqual(['price', 'short'])
    expect(names(services.rest)).toEqual(['included', 'description', 'works'])
    const works = recordFormParts(portfolio)
    expect(works.photo).toBeUndefined()
    expect(works.head).toEqual([])
    expect(names(works.rest)).toEqual(['photos', 'service', 'year', 'story'])
  })

  it('пустое своё SEO не уходит и правкой не считается', () => {
    const form = recordFormOf(recordView())
    const cleared = { ...form, seo: { title: '', description: undefined } }
    expect(recordBody(cleared)).toEqual({
      title: 'Ремонт квартир',
      content: { values: { price: '9 000 ₽' } },
    })
    expect(sameRecordForm(form, cleared)).toBe(true)
    expect(sameRecordForm(form, { ...form, seo: { title: 'Своё' } })).toBe(false)
  })

  it('правка поля снимает ошибку только с него и с того, что внутри', () => {
    const form = recordFormOf(recordView())
    const errors = {
      title: 'Введите название',
      values: { price: 'Заполните', short: 'Заполните', 'included.0.text': 'Заполните' },
      seo: { title: 'Длинно', canonical: 'Не адрес' },
    }
    const edited = { ...form, values: { ...form.values, price: '1' } }
    expect(errorsAfterEdit(errors, form, edited)).toEqual({
      ...errors,
      values: { short: 'Заполните', 'included.0.text': 'Заполните' },
    })
    const list = { ...form, values: { ...form.values, included: [{ text: 'Замер' }] } }
    expect(errorsAfterEdit(errors, form, list).values).toEqual({
      price: 'Заполните',
      short: 'Заполните',
    })
    const rest = errorsAfterEdit(errors, form, { ...form, title: 'Р', seo: { title: 'Своё' } })
    expect(rest).toEqual({ values: errors.values, seo: { canonical: 'Не адрес' } })
  })

  it('часть схемы несёт только свои поля, связь узнаётся по типу записей', () => {
    const fields = RecordFields.parse([
      { type: 'text', name: 'a', label: 'А', required: true },
      { type: 'text', name: 'b', label: 'Б', required: true },
      { type: 'relation', name: 'works', label: 'Работы', recordType: 'portfolio' },
    ])
    const schema = recordFormSchema(fields)
    const part = pickSchemaFields(
      schema,
      fields.filter(({ name }) => name !== 'b'),
    )
    expect(Object.keys(part.properties ?? {})).toEqual(['a', 'works'])
    expect(part.required).toContain('a')
    expect(part.required).not.toContain('b')
    expect(part.properties?.works?.['x-record-type']).toBe('portfolio')
  })

  it('замечания API расходятся по полям, SEO и названию', () => {
    expect(
      recordErrors([
        { path: 'content.values.included.0.text', message: 'Введите текст' },
        { path: ['content', 'seo', 'title'], message: 'Короче' },
        { path: 'title', message: 'Введите название' },
        { path: 'slug', message: 'Адрес занят' },
      ]),
    ).toEqual({
      title: 'Введите название',
      values: { 'included.0.text': 'Введите текст' },
      seo: { title: 'Короче' },
    })
  })
})

describe('состояние записи', () => {
  const idle = { saving: false, publishing: false, unsaved: false }

  it('плашка: сначала то, что идёт сейчас, потом несохранённое, потом сайт', () => {
    const live = recordView()
    expect(recordStatus({ ...idle, saving: true, unsaved: true }, live).label).toBe('Сохраняю…')
    expect(recordStatus({ ...idle, unsaved: true }, live).label).toBe('Не сохранено')
    expect(recordStatus(idle, live).label).toBe('На сайте')
    expect(recordStatus(idle, { ...live, hasUnpublishedChanges: true }).label).toBe('Есть правки')
    expect(recordStatus(idle, { ...live, publishedAt: null }).label).toBe('Черновик')
  })

  it('что видят посетители — с датой, у прошлого года — с годом', () => {
    expect(publishedDay(sampleTime, new Date('2026-12-26T00:00:00Z'), 'UTC')).toBe('23 декабря')
    expect(publishedDay(sampleTime, new Date('2027-01-02T00:00:00Z'), 'UTC')).toMatch(
      /^23 декабря 2026/,
    )
    expect(liveText(recordView({ publishedAt: null }), false)).toBe('На сайте записи пока нет.')
    expect(liveText(recordView(), false)).toMatch(/^На сайте с /)
    expect(liveText(recordView(), true)).toMatch(/^На сайте прежняя версия от /)
  })

  it('откуда берётся SEO — по полям типа', () => {
    expect(seoSourceText(servicesType().fields)).toBe(
      'Берётся из названия, краткого текста и фото.',
    )
    expect(seoSourceText(portfolio)).toBe('Берётся из названия и фото.')
    expect(seoSourceText([])).toBe('Берётся из названия.')
  })
})

it('обязательный выбор внутри группы ждёт ответа: форма не ставит первый вариант сама', () => {
  const options = [
    { value: 'pro', label: 'Про' },
    { value: 'free', label: 'Бесплатно' },
  ]
  const plan = { type: 'select', name: 'plan', label: 'Тариф', required: true, options }
  const fields = RecordFields.parse([{ type: 'group', name: 'g', label: 'Г', fields: [plan] }])
  const group = recordFormSchema(fields).properties?.g
  expect(emptyValue(group ?? {})).toEqual({})
  const withDefault = RecordFields.parse([
    { type: 'group', name: 'g', label: 'Г', fields: [{ ...plan, default: 'free' }] },
  ])
  expect(recordFormSchema(withDefault).properties?.g?.properties?.plan?.default).toBe('free')
})
