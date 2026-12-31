import type { z } from 'zod'
import { RECORD_PICK_MAX, type recordList } from './blocks/record-list'
import type { recordFields as recordFieldsBlock } from './blocks/record-page'
import type { Button } from './common'
import type { CustomField } from './custom-blocks'
import type { Image } from './media'
import type { PageContent, PageSeo } from './page'
import { SEO_DESCRIPTION_MAX } from './page'
import { recordFilterAllLabel } from './record-presets'
import { isEmptyRecordValue, isPhotoField, type RecordField } from './records'
import { canonicalPath } from './seo'

// Записи на сайте: что приходит в снимке и как из этого получаются карточка, список, страница.
// Чистые функции: их зовут рендерер, предпросмотр и блоки, поэтому карточка везде одна

/** Тип записей в снимке сайта. Только типы, которые сайту нужны, и только их поля */
export type SiteRecordType = {
  key: string
  title: string
  /** Страница раздела — если она на сайте (в предпросмотре — если есть) */
  section: { slug: string; title: string } | null
  /** Поля типа. Пусто у типа, который нужен только названиями связанных записей */
  fields: RecordField[]
  /**
   * Шаблон страницы записи. null — страниц у записей нет: выключены, раздел или шаблон не
   * опубликован
   */
  template: { content: PageContent; publishedAt: string | null; hiddenBlockIds: string[] } | null
}

/** Запись в снимке сайта */
export type SiteRecord = {
  id: string
  /** Ключ типа */
  type: string
  title: string
  /** Полный адрес своей страницы (uslugi/remont); null — своей страницы на сайте нет */
  slug: string | null
  /** Значения полей типа, уже без пустых и не прошедших правила */
  values: Record<string, unknown>
  seo?: PageSeo | undefined
  publishedAt: string | null
}

/** Записи в снимке: типы — в порядке меню, записи — по типам в порядке списка */
export type SiteRecords = { types: SiteRecordType[]; records: SiteRecord[] }

/**
 * Указатель записей: по id и по типу. Строится один раз на сборку, а не на страницу — иначе сборка
 * с сотнями записей росла бы квадратично
 */
export type RecordIndex = {
  types: ReadonlyMap<string, SiteRecordType>
  byId: ReadonlyMap<string, SiteRecord>
  byType: ReadonlyMap<string, readonly SiteRecord[]>
  bySlug: ReadonlyMap<string, SiteRecord>
}

export function recordIndex(data: SiteRecords | null | undefined): RecordIndex {
  const byType = new Map<string, SiteRecord[]>()
  for (const record of data?.records ?? []) {
    const list = byType.get(record.type)
    if (list) list.push(record)
    else byType.set(record.type, [record])
  }
  return {
    types: new Map(data?.types.map((type) => [type.key, type])),
    byId: new Map(data?.records.map((record) => [record.id, record])),
    byType,
    bySlug: new Map(
      data?.records.flatMap((record) => (record.slug === null ? [] : [[record.slug, record]])),
    ),
  }
}

type ButtonLink = z.infer<typeof Button>

// ── Роли полей ──────────────────────────────────────────────────────────────────────────────

/** Фото записи: поле «в карточке» с картинкой, а нет такого — первое поле с картинкой */
export const photoField = (fields: readonly RecordField[]) =>
  fields.find((field) => field.inCard && isPhotoField(field)) ?? fields.find(isPhotoField)

/** Краткий текст: многострочное поле «в карточке» */
export const shortTextField = (fields: readonly RecordField[]) =>
  fields.find((field) => field.inCard && field.type === 'textarea')

/** Выделенное поле: цена */
export const highlightField = (fields: readonly RecordField[]) =>
  fields.find((field) => field.inCard && field.highlight)

/**
 * Поля карточки, которые можно скрыть в блоке «Список записей», — все «в карточке», кроме фото и
 * краткого текста (названия среди полей нет). У услуг это ровно «Цена»
 */
export const optionalCardFields = (fields: readonly RecordField[]) =>
  fields.filter((field) => field.inCard && !isPhotoField(field) && field !== shortTextField(fields))

/** По какому полю фильтр над списком: первая связь или список «в карточке» */
export const filterField = (fields: readonly RecordField[]) =>
  fields.find((field) => field.inCard && (field.type === 'relation' || field.type === 'select'))

/**
 * Число по-русски, со всеми введёнными знаками: допуск 0,0000004 нулём стать не должен. Разряды
 * отделяются от пяти цифр, поэтому год остаётся годом
 */
export const formatRecordNumber = (value: number) => {
  const options = { useGrouping: Math.abs(value) >= 10_000 }
  // value || 0: у -0 минуса на сайте нет
  const text = new Intl.NumberFormat('ru-RU', { ...options, maximumFractionDigits: 20 }).format(
    value || 0,
  )
  // Мельче двадцатого знака после запятой вышел бы нуль: такое число — по значащим цифрам
  if (value === 0 || !/^-?0$/.test(text)) return text
  return new Intl.NumberFormat('ru-RU', { ...options, maximumSignificantDigits: 15 }).format(value)
}

/** Картинки поля-фото: у повторителя их несколько */
export function recordImages(field: RecordField | CustomField | undefined, value: unknown) {
  if (!field || value === undefined) return []
  if (field.type === 'image') return [value as Image]
  if (field.type !== 'repeater') return []
  const name = field.fields[0]?.name ?? ''
  return (value as Record<string, unknown>[]).flatMap((item) =>
    item[name] === undefined ? [] : [item[name] as Image],
  )
}

/**
 * Записи, на которые ведёт связь и которые есть на сайте. Удалённые и снятые пропускаются, и записи
 * другого типа тоже: поле могли удалить и вернуть с тем же ключом, но со связью на другой тип
 */
export const relatedRecords = (value: unknown, recordType: string, index: RecordIndex) =>
  (Array.isArray(value) ? value : []).flatMap((id) => {
    const record = index.byId.get(String(id))
    return record?.type === recordType ? [record] : []
  })

/** Значение поля одной строкой: для карточки и столбца. Пусто — показывать нечего */
export function recordFieldText(
  field: RecordField | CustomField,
  value: unknown,
  index: RecordIndex,
): string {
  if (field.type !== 'relation' && isEmptyRecordValue(value)) return ''
  switch (field.type) {
    case 'text':
    case 'textarea':
      return String(value).trim()
    case 'number':
      return formatRecordNumber(Number(value))
    case 'boolean':
      // В карточке «Да» без подписи ничего не значит: показываем само свойство
      return field.label
    case 'select':
      return field.options.find((option) => option.value === value)?.label ?? ''
    case 'link':
      return (value as ButtonLink).label
    case 'relation':
      return relatedRecords(value, field.recordType, index)
        .map((record) => record.title)
        .join(', ')
    default:
      return ''
  }
}

// ── Карточка и список ───────────────────────────────────────────────────────────────────────

export type RecordCard = {
  id: string
  title: string
  /** Страница записи; нет — карточка не ссылка */
  href: string | undefined
  photo: Image | undefined
  text: string
  /** Выделенная строка: «от 9 000 ₽/м²» */
  highlight: string
  /** Остальные поля через запятую: «Ремонт квартир под ключ, 2026» */
  meta: string
  /** Значения фильтра, под которые карточка подходит (RecordListView.filter) */
  filters: string[]
}

const hrefOf = (record: SiteRecord) =>
  record.slug === null ? undefined : canonicalPath(record.slug)

/** Карточка записи. hidden — поля, которые в этом списке не показывают */
export function recordCard(
  record: SiteRecord,
  index: RecordIndex,
  hidden: readonly string[] = [],
): RecordCard {
  const fields = index.types.get(record.type)?.fields ?? []
  const short = shortTextField(fields)
  const highlight = highlightField(fields)
  const text = (field: RecordField | undefined) =>
    field && !hidden.includes(field.name)
      ? recordFieldText(field, record.values[field.name], index)
      : ''
  const photo = photoField(fields)
  return {
    id: record.id,
    title: record.title,
    href: hrefOf(record),
    photo: recordImages(photo, photo && record.values[photo.name])[0],
    // Краткий текст скрыть нельзя: у него нет флажка
    text: short ? recordFieldText(short, record.values[short.name], index) : '',
    highlight: text(highlight),
    meta: optionalCardFields(fields)
      .filter((field) => field !== highlight)
      .map(text)
      .filter(Boolean)
      .join(', '),
    filters: filterValues(filterField(fields), record, index),
  }
}

/** Под какие варианты фильтра подходит запись */
function filterValues(field: RecordField | undefined, record: SiteRecord, index: RecordIndex) {
  const chosen = field && record.values[field.name]
  if (field?.type === 'relation') {
    return relatedRecords(chosen, field.recordType, index).map(({ id }) => id)
  }
  if (field?.type !== 'select') return []
  return field.options.filter(({ value }) => value === chosen).map(({ value }) => value)
}

/**
 * Есть ли из чего отбирать: хотя бы два варианта (один ничего не отбирает). Дальше второго не идём и
 * тип связи целиком не обходим: список с фильтром стоит в шаблоне каждой из 500 страниц
 */
export function hasFilterOptions(
  type: SiteRecordType,
  records: readonly SiteRecord[],
  index: RecordIndex,
) {
  const field = filterField(type.fields)
  const used = new Set<string>()
  return records.some((record) => {
    for (const value of filterValues(field, record, index)) used.add(value)
    return used.size > 1
  })
}

export type RecordListProps = z.infer<typeof recordList.props>

export type RecordListView = {
  title: string
  view: 'cards' | 'rows'
  cards: RecordCard[]
  /** Фильтр: только встретившиеся варианты. null — выключен или отбирать не по чему */
  filter: { label: string; all: string; options: { value: string; label: string }[] } | null
  /** Ссылка на раздел: под списком, а у списка «из поля записи» — справа от заголовка */
  more: { label: string; href: string; place: 'below' | 'heading' } | null
}

/**
 * Какие записи покажет блок «Список записей» — одним правилом для страницы и для поиска: он не
 * должен знать о карточках больше, чем посетитель. current — запись, чья страница открыта: из неё
 * берётся поле-связь, и сама себя в списке она не показывает
 */
export function listedRecords(
  props: RecordListProps,
  index: RecordIndex,
  current?: SiteRecord,
): {
  type: SiteRecordType
  records: SiteRecord[]
  /** Поле-связь, из которого взяты записи */
  relation: RecordField | undefined
} | null {
  const relation =
    props.source === 'relation' && current
      ? index.types
          .get(current.type)
          ?.fields.find((field) => field.type === 'relation' && field.name === props.relation)
      : undefined
  const typeKey =
    props.source === 'type'
      ? props.recordType
      : relation?.type === 'relation'
        ? relation.recordType
        : undefined
  const type = typeKey === undefined ? undefined : index.types.get(typeKey)
  if (!type) return null
  const found = relation
    ? relatedRecords(current?.values[relation.name], type.key, index)
    : props.pick === 'manual'
      ? relatedRecords(props.records, type.key, index)
      : (index.byType.get(type.key) ?? [])
  return {
    type,
    records: firstExcept(found, current?.id, limitOf(props, current)),
    relation,
  }
}

/**
 * На странице записи — не больше, чем можно выбрать вручную: список всех остальных на каждой из 500
 * страниц — четверть миллиона карточек, такой сайт не собрать
 */
const limitOf = ({ limit = Infinity }: RecordListProps, current: SiteRecord | undefined) =>
  current ? Math.min(limit, RECORD_PICK_MAX) : limit

/**
 * Первые limit записей без той, чья страница открыта. Дальше нужного не идём: «Другие услуги» стоят на
 * каждой из 500 страниц, и полный обход на каждой был бы квадратом
 */
function firstExcept(found: readonly SiteRecord[], id: string | undefined, limit: number) {
  const kept: SiteRecord[] = []
  for (const record of found) {
    if (kept.length >= limit) break
    if (record.id !== id) kept.push(record)
  }
  return kept
}

/**
 * Страница и текст поиска собираются в строку целиком. До вывода HTML считаем текст карточек
 * (включая раскрытые связи) с запасом на разметку каждой, оставляя место для экранирования.
 */
export function recordListSizeIssue(
  blocks: PageContent['blocks'],
  index: RecordIndex,
  current?: SiteRecord,
) {
  let remaining = 16 * 1024 * 1024
  for (const [position, block] of blocks.entries()) {
    if (block.hidden || block.type !== 'record-list') continue
    const props = block.props as RecordListProps
    const list = listedRecords(props, index, current)
    for (const record of list?.records ?? []) {
      const card = recordCard(record, index, props.hiddenFields)
      remaining -=
        1024 +
        card.title.length +
        card.text.length +
        card.highlight.length +
        card.meta.length +
        (card.photo?.alt.length ?? 0)
      if (remaining < 0)
        return {
          path: ['blocks', position, 'props', 'limit'],
          message:
            'На странице слишком много данных в списках записей. Уменьшите «Сколько» или скройте часть полей карточек',
        }
    }
  }
  return undefined
}

/** Что показать в блоке «Список записей» (listedRecords). null — показывать нечего, блока нет */
export function recordListView(
  props: RecordListProps,
  index: RecordIndex,
  current?: SiteRecord,
): RecordListView | null {
  const listed = listedRecords(props, index, current)
  if (!listed || listed.records.length === 0) return null
  const { type, records } = listed
  const cards = records.map((record) => recordCard(record, index, props.hiddenFields))
  const label = props.button?.trim()
  return {
    title: props.title?.trim() ?? '',
    view: props.view,
    cards,
    filter: props.filter ? listFilter(type, cards, index) : null,
    more:
      label && type.section
        ? {
            label,
            href: canonicalPath(type.section.slug),
            place: props.source === 'relation' ? 'heading' : 'below',
          }
        : null,
  }
}

/** Варианты фильтра над этими карточками. null — отбирать не из чего, и фильтра на странице нет */
function listFilter(type: SiteRecordType, cards: readonly RecordCard[], index: RecordIndex) {
  const field = filterField(type.fields)
  if (!field) return null
  const used = new Set(cards.flatMap((card) => card.filters))
  // Порядок вариантов — как у самих записей и вариантов списка, а не как встретились в карточках
  const options =
    field.type === 'relation'
      ? (index.byType.get(field.recordType) ?? [])
          .filter((record) => used.has(record.id))
          .map((record) => ({ value: record.id, label: record.title }))
      : field.type === 'select'
        ? field.options.filter((option) => used.has(option.value))
        : []
  // То же правило — в hasFilterOptions
  return options.length < 2
    ? null
    : { label: field.label, all: recordFilterAllLabel(type), options }
}

// ── Страница записи ─────────────────────────────────────────────────────────────────────────

/** Начало страницы записи (блок record-hero) */
export function recordHeroView(record: SiteRecord, index: RecordIndex) {
  const { title, text, highlight, photo } = recordCard(record, index)
  return { title, text, highlight, photo }
}

/** Значение поля на странице записи: вид говорит блоку, чем его вывести */
export type RecordFieldValue =
  | { kind: 'text'; text: string }
  /** Многострочный текст: абзацы — splitParagraphs или parseTextBody */
  | { kind: 'paragraphs'; text: string }
  /** Повторитель с одним текстом: список с галочками */
  | { kind: 'checks'; items: string[] }
  | { kind: 'images'; images: Image[] }
  | { kind: 'link'; link: ButtonLink }
  /** Связь: названия записей, со ссылкой — если у записи есть страница */
  | { kind: 'records'; items: { title: string; href: string | undefined }[] }
  | { kind: 'group'; fields: RecordFieldView[] }
  | { kind: 'items'; items: RecordFieldView[][] }
export type RecordFieldView = { name: string; title: string; value: RecordFieldValue }

export type RecordFieldsProps = z.infer<typeof recordFieldsBlock.props>

/** Поля записи для блока record-fields. Пустые и удалённые пропущены вместе с заголовком */
export function recordFieldViews(
  props: RecordFieldsProps,
  record: SiteRecord,
  index: RecordIndex,
  heroShown = false,
  shown: (image: Image) => boolean = () => true,
): RecordFieldView[] {
  const own = index.types.get(record.type)?.fields ?? []
  const cover = heroShown ? photoField(own)?.name : undefined
  const fields = new Map(own.map((field) => [field.name, field]))
  return props.items.flatMap(({ field: name, title }) => {
    const field = fields.get(name)
    const value = field && fieldValue(field, record.values[name], index)
    // Единственное фото уже стоит в начале страницы: вместе с повтором уходит заголовок.
    if (value?.kind === 'images' && value.images.filter(shown).length <= (name === cover ? 1 : 0))
      return []
    return field && value ? [{ name, title: title?.trim() || field.label, value }] : []
  })
}

/** Все ссылки из значений полей, в том числе внутри групп и пунктов */
export const recordFieldLinks = (views: readonly RecordFieldView[]): ButtonLink[] =>
  views.flatMap(({ value }) => {
    if (value.kind === 'link') return [value.link]
    if (value.kind === 'group') return recordFieldLinks(value.fields)
    return value.kind === 'items' ? recordFieldLinks(value.items.flat()) : []
  })

/** Повторитель с одним текстом: на странице это список с галочками, без подписи у пункта */
export const isCheckList = (field: RecordField | CustomField) =>
  field.type === 'repeater' &&
  field.fields.length === 1 &&
  (field.fields[0]?.type === 'text' || field.fields[0]?.type === 'textarea')

const nestedViews = (
  fields: readonly CustomField[],
  values: Record<string, unknown>,
  index: RecordIndex,
): RecordFieldView[] =>
  fields.flatMap((field) => {
    const value = fieldValue(field, values[field.name], index)
    return value ? [{ name: field.name, title: field.label, value }] : []
  })

function fieldValue(
  field: RecordField | CustomField,
  value: unknown,
  index: RecordIndex,
): RecordFieldValue | undefined {
  if (isEmptyRecordValue(value)) return undefined
  if (isPhotoField(field)) {
    const images = recordImages(field, value)
    return images.length > 0 ? { kind: 'images', images } : undefined
  }
  switch (field.type) {
    case 'boolean':
      return { kind: 'text', text: 'Да' }
    case 'textarea':
      return { kind: 'paragraphs', text: String(value) }
    case 'link':
      return { kind: 'link', link: value as ButtonLink }
    case 'relation': {
      const items = relatedRecords(value, field.recordType, index).map((record) => ({
        title: record.title,
        href: hrefOf(record),
      }))
      return items.length > 0 ? { kind: 'records', items } : undefined
    }
    case 'group': {
      const fields = nestedViews(field.fields, value as Record<string, unknown>, index)
      return fields.length > 0 ? { kind: 'group', fields } : undefined
    }
    case 'repeater': {
      const rows = value as Record<string, unknown>[]
      if (isCheckList(field)) {
        const name = field.fields[0]?.name ?? ''
        const items = rows.map((row) => String(row[name] ?? '').trim()).filter(Boolean)
        return items.length > 0 ? { kind: 'checks', items } : undefined
      }
      const items = rows
        .map((row) => nestedViews(field.fields, row, index))
        .filter((row) => row.length > 0)
      return items.length > 0 ? { kind: 'items', items } : undefined
    }
    default: {
      const text = recordFieldText(field, value, index)
      return text ? { kind: 'text', text } : undefined
    }
  }
}

/** Краткий текст для описания и для выдачи поиска: одной строкой и не длиннее, чем принимает SEO */
export function descriptionOf(text: string) {
  const line = text.replace(/\s+/g, ' ').trim()
  if (line.length <= SEO_DESCRIPTION_MAX) return line
  const cut = line.slice(0, SEO_DESCRIPTION_MAX - 1)
  const space = cut.lastIndexOf(' ')
  return `${(space > 0 ? cut.slice(0, space) : cut).trimEnd()}…`
}

/** SEO страницы записи: своё, а чего нет — из краткого текста и фото. SEO шаблона не участвует */
export function recordSeo(record: SiteRecord, index: RecordIndex): PageSeo {
  const { text, photo } = recordCard(record, index)
  const { seo = {} } = record
  const image = seo.image ?? (photo && { mediaId: photo.mediaId })
  const description = seo.description?.trim() || descriptionOf(text)
  const imageAlt = seo.imageAlt?.trim() || (seo.image ? '' : (photo?.alt ?? ''))
  return {
    ...seo,
    ...(description && { description }),
    ...(image && { image }),
    ...(imageAlt && { imageAlt }),
  }
}

/** Страница записи в том же виде, что обычная страница снимка */
export type SiteRecordPage = {
  slug: string
  title: string
  content: PageContent
  hiddenBlockIds: string[]
  /** Версия формы и согласия: их даёт шаблон */
  publishedAt: string | null
  /** Когда страница менялась на самом деле: запись или шаблон — что позже */
  modifiedAt: string | null
  record: SiteRecord
}

/** Страница записи из шаблона её типа; undefined — своей страницы на сайте нет */
export function recordPage(record: SiteRecord, index: RecordIndex): SiteRecordPage | undefined {
  const template = index.types.get(record.type)?.template
  if (!template || record.slug === null) return undefined
  // Окном страница записи не бывает: у окна нет ни крошек, ни места в поиске
  const { window: _window, ...content } = template.content
  const dates = [record.publishedAt, template.publishedAt].filter((date) => date !== null)
  return {
    slug: record.slug,
    title: record.title,
    content: { ...content, seo: recordSeo(record, index) },
    hiddenBlockIds: template.hiddenBlockIds,
    publishedAt: template.publishedAt,
    modifiedAt: dates.sort().at(-1) ?? null,
    record,
  }
}

/** Все страницы записей сайта: для сборки, карты сайта, ссылок меню */
export const recordPages = (index: RecordIndex): SiteRecordPage[] =>
  [...index.byId.values()].flatMap((record) => recordPage(record, index) ?? [])
