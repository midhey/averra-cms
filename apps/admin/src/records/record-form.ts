import {
  type CustomField,
  isEmptyRecordValue,
  isPhotoField,
  type PageSeo,
  photoField,
  type RecordField,
  recordValueIssues,
  recordValuesSchema,
  shortTextField,
  stableJson,
  typedRecordValues,
} from '@averra/schema'
import { z } from 'zod'
import type { FieldErrors } from '../forms/field-errors'
import type { JsonSchema } from '../forms/json-schema'
import { pageState } from '../pages-format'
import type { StatusTone } from '../ui/StatusPill'
import type { RecordView } from './record-format'

/** Что правят на экране записи. Адрес — отдельно: он меняется сразу, без публикации */
export type RecordForm = {
  title: string
  values: Record<string, unknown>
  seo: PageSeo
}

export const recordFormOf = ({
  title,
  content,
}: Pick<RecordView, 'title' | 'content'>): RecordForm => ({
  title,
  values: content.values,
  seo: (content.seo ?? {}) as PageSeo,
})

/** Тело сохранения: пустое SEO не уходит — на сайте его берут из записи */
export function recordBody({ title, values, seo }: RecordForm) {
  const own = Object.fromEntries(
    Object.entries(seo).filter(([, value]) => value !== undefined && value !== ''),
  ) as PageSeo
  return { title, content: { values, ...(Object.keys(own).length > 0 && { seo: own }) } }
}

export const sameRecordForm = (a: RecordForm, b: RecordForm) =>
  stableJson(recordBody(a)) === stableJson(recordBody(b))

export type RecordFormParts = {
  /** Главное фото — крупно, слева от названия */
  photo: RecordField | undefined
  /** Рядом с названием: короткие поля карточки */
  head: RecordField[]
  /** Под ними, во всю ширину */
  rest: RecordField[]
}

/**
 * Где стоят поля. Поля карточки — вверху, рядом с фото: это то, что посетитель видит в списке. Без
 * одиночного фото верх формы — просто столбик, поэтому туда уходит только то, что и так первое
 */
export function recordFormParts(fields: readonly RecordField[]): RecordFormParts {
  const photo = fields.find((field) => field.type === 'image' && field.inCard)
  if (!photo) return { photo: undefined, head: [], rest: [...fields] }
  const head = fields.filter(
    (field) => field.inCard && !isPhotoField(field) && field.type !== 'relation',
  )
  return {
    photo,
    head,
    rest: fields.filter((field) => field !== photo && !head.includes(field)),
  }
}

/**
 * Поля записи для формы. Показываем по строгой схеме — из неё пометки «обязательно», а черновик
 * проверяем мягкой: недописанное сохраняется
 */
export function recordFormSchema(fields: readonly RecordField[]): JsonSchema {
  return z.toJSONSchema(recordValuesSchema(fields, 'publish'), { io: 'input' }) as JsonSchema
}

/** Часть схемы: только эти поля, по их порядку */
export function pickSchemaFields(schema: JsonSchema, fields: readonly RecordField[]): JsonSchema {
  const names = fields.map((field) => field.name)
  const properties = Object.fromEntries(
    names.flatMap((name) => {
      const property = schema.properties?.[name]
      return property ? [[name, property] as const] : []
    }),
  )
  return {
    ...schema,
    properties,
    required: schema.required?.filter((name) => names.includes(name)),
  }
}

const VALUES = 'content.values.'
const SEO = 'content.seo.'

/** Ошибки по местам формы: значения полей, SEO и название */
export type RecordErrors = { title?: string; values: FieldErrors; seo: FieldErrors }

/** Замечания API — по полям экрана. Пути полей — от записи: content.values.price */
export function recordErrors(
  issues: readonly { path: string | readonly (string | number)[]; message: string }[],
): RecordErrors {
  const values: Record<string, string> = {}
  const seo: Record<string, string> = {}
  let title: string | undefined
  for (const { path, message } of issues) {
    const key = typeof path === 'string' ? path : path.join('.')
    if (key === 'title') title ??= message
    else if (key.startsWith(VALUES)) values[key.slice(VALUES.length)] ??= message
    else if (key.startsWith(SEO)) seo[key.slice(SEO.length)] ??= message
  }
  return { ...(title !== undefined && { title }), values, seo }
}

/** Ошибки без тех, что стоят у поля и внутри него: человек их уже правит. Остальные остаются */
const withoutFields = (errors: FieldErrors, names: ReadonlySet<string>): FieldErrors =>
  Object.fromEntries(
    Object.entries(errors).filter(([key]) => !names.has(key.split('.', 1)[0] ?? key)),
  )

const changedKeys = (before: object, after: object) => {
  const old = new Map(Object.entries(before))
  const next = new Map(Object.entries(after))
  return new Set([...old.keys(), ...next.keys()].filter((key) => old.get(key) !== next.get(key)))
}

/** Ошибки после правки формы: пропадают только у изменённых полей */
export const errorsAfterEdit = (
  { title, values, seo }: RecordErrors,
  before: RecordForm,
  after: RecordForm,
): RecordErrors => ({
  ...(title !== undefined && before.title === after.title && { title }),
  values: withoutFields(values, changedKeys(before.values, after.values)),
  seo: withoutFields(seo, changedKeys(before.seo, after.seo)),
})

type Fields = readonly (RecordField | CustomField)[]
type Values = Record<string, unknown>

const isValues = (value: unknown): value is Values =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * Форма без полей, которых у типа уже нет: их убрали, пока запись была открыта. API такие значения
 * не принимает, а поправить их на экране негде. Недописанное в нынешних полях остаётся как есть
 */
export const formWithin = (fields: readonly RecordField[], form: RecordForm): RecordForm => ({
  ...form,
  values: typedRecordValues(fields, form.values),
})

/**
 * Значения вместе с прежними значениями убранных полей — на всех уровнях: поле могли убрать и из
 * группы, и из пунктов списка. В базу эти значения не уходят: по ним видно, что правка пропадёт
 */
function withRemoved(fields: Fields, before: unknown, next: Values): Values {
  if (!isValues(before)) return next
  const known = new Map(fields.map((field) => [field.name, field]))
  const removed = Object.entries(before).filter(([name]) => !known.has(name))
  const kept = Object.entries(next).map(([name, value]) => {
    const field = known.get(name)
    if (field?.type === 'group' && isValues(value)) {
      return [name, withRemoved(field.fields, before[name], value)]
    }
    if (field?.type === 'repeater' && Array.isArray(value)) {
      return [name, itemsWithRemoved(field.fields, before[name], value)]
    }
    return [name, value]
  })
  return Object.fromEntries([...removed, ...kept])
}

/**
 * Пункты списка с убранными полями прежних. Своего id у пункта нет: прежний узнаётся по тому, что в
 * нём осталось (соседний могли удалить или передвинуть), а изменённый — по месту
 */
function previousItems(fields: Fields, before: unknown, next: readonly unknown[]): unknown[] {
  const was = Array.isArray(before) ? before : []
  const content = (item: unknown) => stableJson(typedRecordValues(fields, item))
  const keys = was.map(content)
  const free = new Set(was.keys())
  const same = next.map((item, index) => {
    const key = content(item)
    const at =
      free.has(index) && keys[index] === key ? index : [...free].find((i) => keys[i] === key)
    if (at !== undefined) free.delete(at)
    return at
  })
  return next.map((_, index) => {
    const at = same[index] ?? (free.has(index) ? index : undefined)
    return at === undefined ? undefined : was[at]
  })
}

function itemsWithRemoved(fields: Fields, before: unknown, next: readonly unknown[]): unknown[] {
  const previous = previousItems(fields, before, next)
  return next.map((item, index) => {
    return isValues(item) ? withRemoved(fields, previous[index], item) : item
  })
}

/** Новая форма вместе со значениями убранных полей из прежней: на экране они уже не правятся */
export function keepRemoved(
  fields: readonly RecordField[],
  before: RecordForm,
  next: RecordForm,
): RecordForm {
  return { ...next, values: withRemoved(fields, before.values, next.values) }
}

/**
 * Отправленные правки, которых нет в ответе. Поле убрали в другом окне, а этот экран ещё не знает:
 * прежняя версия API могла пропустить значение и ответить успехом
 */
export function droppedEdits(
  sent: RecordForm,
  before: RecordForm,
  answer: RecordForm,
): RecordForm['values'] {
  return Object.fromEntries(
    // Отсутствие ключа после очистки отмечаем отдельно: в ответе его тоже нет.
    Object.keys({ ...before.values, ...sent.values })
      .map((name): [string, unknown] => [name, sent.values[name] ?? null])
      .filter(
        ([name, value]) =>
          !Object.hasOwn(answer.values, name) &&
          (!isEmptyRecordValue(value) || !isEmptyRecordValue(before.values[name])) &&
          stableJson(value) !== stableJson(before.values[name]),
      ),
  )
}

type LostEdit = { label: string; text: string | undefined }

const plainText = (value: unknown) =>
  typeof value === 'string' || typeof value === 'number' ? String(value) : undefined

/**
 * typed и saved — значения одного уровня: сама запись, группа или все пункты списка разом. У пунктов
 * нет id. При очистке ищем прежний пункт по оставшимся полям: в соседнем уже могло быть пусто
 */
function lostIn(
  opened: Fields,
  fields: Fields,
  typed: readonly unknown[],
  saved: readonly unknown[],
  path: readonly string[],
  listed: boolean,
): LostEdit[] {
  const now = new Map(fields.map((field) => [field.name, field]))
  const previous = listed ? previousItems(fields, saved, typed) : saved
  const cells = (rows: readonly unknown[], name: string) =>
    rows.map((row) => (isValues(row) ? row[name] : undefined))
  return opened.flatMap((field): LostEdit[] => {
    const inner = [...path, field.label]
    const typedCells = cells(typed, field.name)
    const savedCells = cells(saved, field.name)
    const current = now.get(field.name)
    if (!current) {
      const had = new Set(savedCells.map((cell) => stableJson(cell)))
      const before = cells(previous, field.name)
      const edited = typedCells.filter((cell, index) =>
        listed && isEmptyRecordValue(cell)
          ? !isEmptyRecordValue(before[index])
          : !had.has(stableJson(cell)),
      )
      if (edited.length === 0) return []
      const texts = edited.flatMap((cell) => plainText(cell) ?? []).filter((text) => text !== '')
      return [{ label: inner.join(' → '), text: texts.join('; ') || undefined }]
    }
    if (field.type === 'group' && current.type === 'group') {
      return lostIn(field.fields, current.fields, typedCells, savedCells, inner, listed)
    }
    if (field.type === 'repeater' && current.type === 'repeater') {
      const items = (all: readonly unknown[]) =>
        all.flatMap((cell) => (Array.isArray(cell) ? cell : []))
      return lostIn(field.fields, current.fields, items(typedCells), items(savedCells), inner, true)
    }
    return []
  })
}

/**
 * Правки в полях, которых у типа больше нет, — на всех уровнях: сохранить их некуда, но скопировать
 * дать надо. Поле внутри группы или списка зовётся по пути: «Условия → Цена»
 */
export function lostEdits(
  opened: readonly RecordField[],
  fields: readonly RecordField[],
  form: RecordForm,
  saved: RecordForm,
): LostEdit[] {
  return lostIn(opened, fields, [form.values], [saved.values], [], false)
}

/** Мешает ли что-то сохранить черновик: пределы длины и вид значений, а не пустые поля */
export const draftIssues = (fields: readonly RecordField[], form: RecordForm) =>
  recordValueIssues(fields, form.values, 'draft').issues

/** Плашка записи: что идёт сейчас, потом — несохранённое, потом состояние на сайте */
export function recordStatus(
  draft: { saving: boolean; publishing: boolean; unsaved: boolean },
  record: Pick<RecordView, 'publishedAt' | 'hasUnpublishedChanges'>,
): { label: string; tone: StatusTone } {
  if (draft.saving) return { label: 'Сохраняю…', tone: 'info' }
  if (draft.publishing) return { label: 'Публикую…', tone: 'info' }
  if (draft.unsaved) return { label: 'Не сохранено', tone: 'warning' }
  return pageState(record)
}

/** «23 декабря», у прошлых лет — с годом */
export function publishedDay(iso: string, now = new Date(), timeZone?: string) {
  const date = new Date(iso)
  const year = (value: Date) => value.toLocaleDateString('ru', { year: 'numeric', timeZone })
  return date.toLocaleDateString('ru', {
    day: 'numeric',
    month: 'long',
    ...(year(date) !== year(now) && { year: 'numeric' }),
    timeZone,
  })
}

/** Что сейчас видят посетители */
export function liveText(
  record: Pick<RecordView, 'publishedAt' | 'hasUnpublishedChanges'>,
  unsaved: boolean,
) {
  if (record.publishedAt === null) return 'На сайте записи пока нет.'
  const day = publishedDay(record.publishedAt)
  return unsaved || record.hasUnpublishedChanges
    ? `На сайте прежняя версия от ${day}.`
    : `На сайте с ${day}.`
}

/** Откуда поиск и соцсети берут данные, пока своих нет */
export function seoSourceText(fields: readonly RecordField[]) {
  const text = shortTextField(fields)
  const photo = photoField(fields)
  if (text && photo) return 'Берётся из названия, краткого текста и фото.'
  if (text) return 'Берётся из названия и краткого текста.'
  return photo ? 'Берётся из названия и фото.' : 'Берётся из названия.'
}
