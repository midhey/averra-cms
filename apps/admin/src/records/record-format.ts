import {
  formatRecordNumber,
  isPhotoField,
  MAIN_PAGE_SLUG,
  photoField,
  type RecordField,
  recordImages,
} from '@averra/schema'
import type { InferResponseType } from 'hono/client'
import type { api } from '../api'
import { suggestKey } from '../custom-blocks/custom-block-format'
import { countRu } from '../format/plural'
import { pagePath } from '../pages-format'

type SiteApi = (typeof api.sites)[':siteId']
/** Тип записей, как его отдаёт API */
export type RecordTypeView = InferResponseType<SiteApi['record-types'][':key']['$get'], 200>
/** Записи типа с названиями связанных */
export type RecordListView = InferResponseType<
  SiteApi['record-types'][':key']['records']['$get'],
  200
>
export type RecordRow = RecordListView['records'][number]
/** Запись с черновиком и тем, что на сайте */
export type RecordView = InferResponseType<SiteApi['records'][':id']['$get'], 200>

const recordForms = ['запись', 'записи', 'записей'] as const

/** «5 записей» */
export const recordsCount = (count: number) => countRu(count, recordForms)

/** Сведения под заголовком списка: «5 записей, 4 на сайте · раздел /uslugi» */
export function recordsSummary(
  { section }: Pick<RecordTypeView, 'section'>,
  records: readonly { publishedAt: string | null }[],
) {
  const live = records.filter((record) => record.publishedAt !== null).length
  const count =
    records.length === 0 ? 'Записей нет' : `${recordsCount(records.length)}, ${live} на сайте`
  return `${count} · ${section ? `раздел ${pagePath(section.slug)}` : 'страницы раздела нет'}`
}

/** Название по-человечески в вопросе и ошибке: пустое не бывает, но черновик мог прийти и таким */
export const recordName = (title: string) => title.trim() || 'Без названия'

/**
 * Поля столбцами списка: те, что «в карточке», кроме фото (оно у названия) и краткого текста — он
 * растянул бы строку
 */
export const listFields = (fields: readonly RecordField[]) =>
  fields.filter((field) => field.inCard && !isPhotoField(field) && field.type !== 'textarea')

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** Картинка записи для списка: первое фото из полей «в карточке» */
export function recordPhotoId(
  fields: readonly RecordField[],
  values: Readonly<Record<string, unknown>>,
): string | undefined {
  const field = photoField(fields)
  if (!field?.inCard) return undefined
  // Черновик мог остаться недописанным: пункт без выбранной картинки
  return recordImages(field, values[field.name] ?? undefined).find((image) => image?.mediaId)
    ?.mediaId
}

/** Значение поля текстом для столбца. Пустое — undefined: в таблице тогда прочерк */
export function recordCellText(
  field: RecordField,
  value: unknown,
  related: Readonly<Record<string, string>>,
): string | undefined {
  if (value === undefined || value === null || value === '') return undefined
  switch (field.type) {
    case 'boolean':
      return value === true ? 'Да' : 'Нет'
    case 'select':
      return field.options.find((option) => option.value === value)?.label ?? String(value)
    case 'link':
      return isObject(value) && typeof value.label === 'string' ? value.label : undefined
    case 'relation': {
      // Связанную запись могли удалить: её названия нет, и в столбце ей делать нечего
      const titles = Array.isArray(value) ? value.flatMap((id) => related[String(id)] ?? []) : []
      return titles.length > 0 ? titles.join(', ') : undefined
    }
    case 'number':
      return typeof value === 'number' ? formatRecordNumber(value) : undefined
    default:
      return String(value)
  }
}

const normalize = (text: string) => text.toLocaleLowerCase('ru').replaceAll('ё', 'е').trim()

/** Поиск по списку: по названию, адресу и тому, что видно в столбцах */
export function filterRecords(
  records: readonly RecordRow[],
  query: string,
  type: Pick<RecordTypeView, 'fields'>,
  related: Readonly<Record<string, string>>,
) {
  const needle = normalize(query)
  if (needle === '') return [...records]
  const fields = listFields(type.fields)
  return records.filter((record) =>
    [
      record.title,
      record.address ?? record.slug,
      ...fields.map((field) => recordCellText(field, record.values[field.name], related) ?? ''),
    ].some((text) => normalize(text).includes(needle)),
  )
}

/** Адрес записи из названия, свободный среди записей типа. API всё равно проверит */
export function suggestRecordSlug(title: string, taken: readonly string[]) {
  if (title.trim() === '') return ''
  // Адрес бывает длиннее ключа и начинается с цифры («3-komnatnaya»), поэтому берём по словам
  const base = [...title.matchAll(/[\p{L}\d]+/gu)]
    .map(([word]) => (/^\d+$/.test(word) ? word : suggestKey(word, '')))
    .filter((word) => word !== '')
    .reduce((slug, word) => (slug.length + word.length < 60 ? `${slug}-${word}` : slug), '')
    .replace(/^-/, '')
  if (base === '') return ''
  const used = new Set(taken)
  if (!used.has(base)) return base
  let n = 2
  while (used.has(`${base}-${n}`)) n += 1
  return `${base}-${n}`
}

type PageGap = NonNullable<RecordView['pageGaps']>[number]

/** Чего не хватает странице записи, чтобы открыться на сайте. Сама запись — не отсюда: о ней плашка */
export const pageGapsOf = (gaps: RecordView['pageGaps']): Exclude<PageGap, 'record'>[] =>
  (gaps ?? []).filter((gap) => gap !== 'record')

/** Полный адрес страницы записи на сайте или null: она ещё не открывается */
export function recordLiveUrl(
  siteUrl: string | null,
  { address, pageGaps }: Pick<RecordView, 'address' | 'pageGaps'>,
) {
  if (siteUrl === null || address === null || pageGaps === null || pageGaps.length > 0) return null
  return `${siteUrl.replace(/\/+$/, '')}${pagePath(address)}`
}

/** Страницы записей лежат внутри раздела: начало адреса для поля */
export const recordAddressPrefix = (section: { slug: string } | null) =>
  section && section.slug !== MAIN_PAGE_SLUG ? `${pagePath(section.slug)}/` : '/'
