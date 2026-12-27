import type { CustomField, PageBlock } from './custom-blocks'
import {
  filterField,
  highlightField,
  listedRecords,
  listFilter,
  optionalCardFields,
  photoField,
  type RecordFieldsProps,
  type RecordIndex,
  type RecordListProps,
  recordCard,
  recordSeo,
  type SiteRecord,
  shortTextField,
} from './record-view'
import { isPhotoField, type RecordField } from './records'

// Какие поля записи видит посетитель. Одно правило на весь продукт: по нему API решает, что отдать в
// открытом снимке, а сборка — что положить в указатель поиска. Считается по записям, а не по типу:
// список бывает из выбранных вручную или из первых трёх, и цены остальных на сайте нет

/** Страница сайта глазами этого правила: видимые блоки и запись, если это её страница */
export type RecordsPage = { blocks: readonly PageBlock[]; record?: SiteRecord | undefined }

export type ShownRecordFields = {
  /** В карточке какого-то списка или в начале страницы записи: значение без подписи */
  card: ReadonlySet<string>
  /** В блоке «Поля записи»: с подписью и целиком */
  page: ReadonlySet<string>
  /** Само не показано, но по нему отбирает фильтр, который на странице есть */
  filter: ReadonlySet<string>
  /** Связь, из которой взят список на странице записи: какие именно записи в нём видны */
  listed: ReadonlyMap<string, ReadonlySet<string>>
}

type Shown = {
  card: Set<string>
  page: Set<string>
  filter: Set<string>
  listed: Map<string, Set<string>>
}

const namesOf = (fields: readonly (RecordField | undefined)[]) =>
  fields.flatMap((field) => (field ? [field.name] : []))

/** Поля карточки списка. Краткий текст и фото скрыть в нём нельзя */
const cardFields = (fields: readonly RecordField[], hidden: readonly string[]) => [
  ...namesOf([shortTextField(fields), photoField(fields)]),
  ...namesOf(optionalCardFields(fields)).filter((name) => !hidden.includes(name)),
]

/** Поля по id записи. Записи, которой на сайте не видно, здесь нет */
export function shownRecordFields(
  pages: Iterable<RecordsPage>,
  index: RecordIndex,
): ReadonlyMap<string, ShownRecordFields> {
  const shown = new Map<string, Shown>()
  const of = (id: string) => {
    const known = shown.get(id) ?? {
      card: new Set(),
      page: new Set(),
      filter: new Set(),
      listed: new Map(),
    }
    shown.set(id, known)
    return known
  }
  const addAll = (names: Set<string>, added: readonly string[]) => {
    for (const name of added) names.add(name)
  }
  for (const { blocks, record } of pages) {
    const own = record ? (index.types.get(record.type)?.fields ?? []) : []
    for (const block of blocks) {
      if (block.type === 'record-hero' && record) {
        const roles = [shortTextField(own), photoField(own), highlightField(own)]
        addAll(of(record.id).card, namesOf(roles))
      }
      if (block.type === 'record-fields' && record) {
        const { items } = block.props as RecordFieldsProps
        addAll(
          of(record.id).page,
          items.map(({ field }) => field),
        )
      }
      if (block.type !== 'record-list') continue
      const props = block.props as RecordListProps
      const list = listedRecords(props, index, record)
      if (!list) continue
      if (record && list.relation) {
        const { listed } = of(record.id)
        const ids = listed.get(list.relation.name) ?? new Set()
        for (const item of list.records) ids.add(item.id)
        listed.set(list.relation.name, ids)
      }
      const names = cardFields(list.type.fields, props.hiddenFields)
      const cards = () => list.records.map((item) => recordCard(item, index))
      const filter =
        props.filter && listFilter(list.type, cards(), index)
          ? namesOf([filterField(list.type.fields)])
          : []
      for (const item of list.records) {
        const known = of(item.id)
        addAll(known.card, names)
        addAll(known.filter, filter)
      }
    }
  }
  return shown
}

/**
 * Запись без того, чего посетитель не видит. Описание и картинка SEO, которые сайт берёт из полей,
 * становятся своими: само поле, если его нигде не показали, наружу не нужно
 */
export function shownRecord(
  record: SiteRecord,
  index: RecordIndex,
  shown: ShownRecordFields | undefined,
): SiteRecord {
  const type = index.types.get(record.type)
  const hasPage = type?.template != null && record.slug !== null
  const cover = photoField(type?.fields ?? [])?.name
  const fields = new Map(type?.fields.map((field) => [field.name, field]))
  const visible = (name: string, value: unknown) => {
    if (shown?.page.has(name)) return value
    if (shown?.card.has(name)) return cardValue(value, fields.get(name), name === cover)
    if (shown?.filter.has(name)) return value
    // Фото без своего места на странице всё же стоит в её карточке для соцсетей (recordSeo)
    if (name === cover && hasPage && !record.seo?.image) {
      return cardValue(value, fields.get(name), true)
    }
    const listed = shown?.listed.get(name)
    return listed && Array.isArray(value) ? value.filter((id) => listed.has(id)) : undefined
  }
  return {
    ...record,
    ...(hasPage && { seo: recordSeo(record, index) }),
    values: Object.fromEntries(
      Object.entries(record.values).flatMap(([name, value]) => {
        const kept = visible(name, value)
        return kept === undefined ? [] : [[name, kept]]
      }),
    ),
  }
}

/** Из галереи карточка берёт первое фото, из ссылки — подпись: адреса посетитель не видит */
function cardValue(value: unknown, field: RecordField | undefined, isCover: boolean) {
  if (isCover && Array.isArray(value)) return value.slice(0, 1)
  return field?.type === 'link' ? { label: (value as { label: string }).label } : value
}

/**
 * Поля типа без тех, что нигде не показаны: их названия — тоже внутреннее. Поля «в карточке» и фото
 * остаются всегда: по ним выбираются роли (record-view.ts), и без одного роль досталась бы другому, —
 * но у непоказанных без подписи и вариантов. Подсказки и умолчания пишут для редактора
 */
export function shownTypeFields(
  fields: readonly RecordField[],
  shown: Iterable<ShownRecordFields>,
): RecordField[] {
  const used = new Set<string>()
  for (const { card, page, filter, listed } of shown) {
    for (const name of [...card, ...page, ...filter, ...listed.keys()]) used.add(name)
  }
  return fields.flatMap((field) => {
    if (used.has(field.name)) return [withoutNotes(field)]
    if (!field.inCard && !isPhotoField(field)) return []
    const role = { ...withoutNotes(field), label: '' }
    return [role.type === 'select' ? { ...role, options: [] } : role]
  })
}

/** Определение поля без того, что видит только редактор, — на всех уровнях */
function withoutNotes<Field extends RecordField | CustomField>(field: Field): Field {
  const { hint: _hint, ...shown } = field
  // У флажка умолчание есть всегда, и это лишь «да» или «нет»
  if ('default' in shown && field.type !== 'boolean') delete shown.default
  if ('fields' in field) return { ...shown, fields: field.fields.map(withoutNotes) } as Field
  return shown as Field
}
