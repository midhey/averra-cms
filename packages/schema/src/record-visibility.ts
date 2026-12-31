import type { CustomField, PageBlock } from './custom-blocks'
import type { Image } from './media'
import {
  filterField,
  hasFilterOptions,
  highlightField,
  isCheckList,
  listedRecords,
  optionalCardFields,
  photoField,
  type RecordFieldsProps,
  type RecordIndex,
  type RecordListProps,
  recordFieldViews,
  recordImages,
  recordSeo,
  type SiteRecord,
  shortTextField,
} from './record-view'
import { isEmptyRecordValue, isPhotoField, type RecordField } from './records'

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
  /** На странице стоит и подпись поля. Карточка выводит одно значение, и подпись осталась бы лишней */
  labelled: ReadonlySet<string>
}

type Shown = {
  card: Set<string>
  page: Set<string>
  filter: Set<string>
  listed: Map<string, Set<string>>
  labelled: Set<string>
}

const namesOf = (fields: readonly (RecordField | undefined)[]) =>
  fields.flatMap((field) => (field ? [field.name] : []))

/** Поля карточки списка. Краткий текст и фото скрыть в нём нельзя */
const cardFields = (fields: readonly RecordField[], hidden: readonly string[]) => [
  ...namesOf([shortTextField(fields), photoField(fields)]),
  ...namesOf(optionalCardFields(fields)).filter((name) => !hidden.includes(name)),
]

/** Поля, у которых и в карточке видна подпись: отметка «Да» показана самим названием свойства */
const labelledInCard = (fields: readonly RecordField[], names: readonly string[]) =>
  namesOf(fields.filter(({ type, name }) => type === 'boolean' && names.includes(name)))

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
      labelled: new Set(),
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
        const roles = namesOf([shortTextField(own), photoField(own), highlightField(own)])
        const known = of(record.id)
        addAll(known.card, roles)
        addAll(known.labelled, labelledInCard(own, roles))
      }
      if (block.type === 'record-fields' && record) {
        const props = block.props as RecordFieldsProps
        const hero = blocks.some(({ type }) => type === 'record-hero')
        const visible = new Set(
          recordFieldViews(props, record, index, hero).map(({ name }) => name),
        )
        const items = props.items.filter(({ field }) => visible.has(field))
        const known = of(record.id)
        addAll(
          known.page,
          items.map(({ field }) => field),
        )
        // Со своим заголовком в блоке подпись поля на страницу не попадает
        addAll(
          known.labelled,
          items.filter(({ title }) => !title?.trim()).map(({ field }) => field),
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
      const filter =
        props.filter && hasFilterOptions(list.type, list.records, index)
          ? namesOf([filterField(list.type.fields)])
          : []
      const labelled = [...labelledInCard(list.type.fields, names), ...filter]
      for (const item of list.records) {
        const known = of(item.id)
        addAll(known.card, names)
        addAll(known.filter, filter)
        addAll(known.labelled, labelled)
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
  const seo = type?.template && record.slug !== null ? recordSeo(record, index) : undefined
  const cover = photoField(type?.fields ?? [])?.name
  const fields = new Map(type?.fields.map((field) => [field.name, field]))
  const visible = (name: string, value: unknown) => {
    if (shown?.page.has(name)) return value
    if (shown?.card.has(name)) return cardValue(value, fields.get(name), name === cover)
    if (shown?.filter.has(name)) return value
    // Фото без своего места на странице всё же стоит в её карточке для соцсетей. Описание к нему
    // там своё (seo.imageAlt), а это, из поля, посетитель не видит
    if (name === cover && seo?.image) return socialPhoto(value, fields.get(name), seo.image.mediaId)
    const listed = shown?.listed.get(name)
    return listed && Array.isArray(value) ? value.filter((id) => listed.has(id)) : undefined
  }
  return {
    ...record,
    ...(seo && { seo }),
    values: Object.fromEntries(
      Object.entries(record.values).flatMap(([name, value]) => {
        const kept = visible(name, value)
        return kept === undefined ? [] : [[name, withoutDecorativeAlt(kept)]]
      }),
    ),
  }
}

// Описание для соцсетей уже вычислено. Декоративное фото может лежать и внутри группы.
function withoutDecorativeAlt(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutDecorativeAlt)
  if (!value || typeof value !== 'object') return value
  if ('mediaId' in value && 'decorative' in value && value.decorative === true) {
    return { ...value, alt: '' }
  }
  return Object.fromEntries(
    Object.entries(value).map(([name, item]) => [name, withoutDecorativeAlt(item)]),
  )
}

/** Из галереи карточка берёт первое фото, из ссылки — подпись: адреса посетитель не видит */
function cardValue(value: unknown, field: RecordField | undefined, isCover: boolean) {
  if (isCover && Array.isArray(value)) return value.slice(0, 1)
  return field?.type === 'link' ? { label: (value as { label: string }).label } : value
}

/** Фото поля, если для соцсетей взято оно же, — в виде значения поля, но без описания */
function socialPhoto(value: unknown, field: RecordField | undefined, mediaId: string) {
  const [photo] = recordImages(field, value)
  if (photo?.mediaId !== mediaId) return undefined
  const bare: Image = { mediaId, alt: '' }
  return field?.type === 'repeater' ? [{ [field.fields[0]?.name ?? '']: bare }] : bare
}

/**
 * Поля типа без тех, что нигде не показаны: их названия — тоже внутреннее. records — записи типа, как
 * их отдаёт shownRecord: поле, пустое у всех, посетитель не видит, даже если оно стоит в шаблоне.
 * Поля «в карточке» и фото остаются всегда: по ним выбираются роли (record-view.ts), и без одного
 * роль досталась бы другому, — но у непоказанных без вариантов. Подпись остаётся только там, где она
 * сама стоит на странице
 */
export function shownTypeFields(
  fields: readonly RecordField[],
  records: readonly SiteRecord[],
  shown: ReadonlyMap<string, ShownRecordFields>,
): RecordField[] {
  // Фото, взятое только для соцсетей, в записи есть, а само поле посетитель не видит
  const isShown = (id: string, name: string) => {
    const known = shown.get(id)
    return known && [known.card, known.page, known.filter, known.listed].some((of) => of.has(name))
  }
  return fields.flatMap((field) => {
    const values = filled(
      records.flatMap(({ id, values }) => (isShown(id, field.name) ? [values[field.name]] : [])),
    )
    if (values.length === 0 && !field.inCard && !isPhotoField(field)) return []
    const labelled = records.some(
      ({ id, values }) =>
        shown.get(id)?.labelled.has(field.name) && !isEmptyRecordValue(values[field.name]),
    )
    return [{ ...shownField(field, values), ...(!labelled && { label: '' }) }]
  })
}

const filled = (values: readonly unknown[]) => values.filter((value) => !isEmptyRecordValue(value))

/**
 * Определение поля без того, что видит только редактор, — на всех уровнях: без подсказок и умолчаний,
 * без вариантов, которых никто не выбрал, а у поля без значений — и без подписи. Само вложенное поле
 * остаётся: по их числу страница решает, список это с галочками или пункты с подписями
 */
function shownField<Field extends RecordField | CustomField>(
  field: Field,
  values: readonly unknown[],
): Field {
  const { hint: _hint, ...shown } = field
  if ('default' in shown) delete (shown as { default?: unknown }).default
  if (values.length === 0) shown.label = ''
  if (field.type === 'select') {
    const options = field.options.filter(({ value }) => values.includes(value))
    return { ...shown, options } as Field
  }
  if (!('fields' in field)) return shown as Field
  const items = (field.type === 'repeater' ? values.flat() : values) as Record<string, unknown>[]
  // У галереи и списка с галочками подпись единственного вложенного поля на страницу не выводится
  const unlabelled = isPhotoField(field) || isCheckList(field)
  const fields = field.fields.map((nested) => ({
    ...shownField(nested, filled(items.map((item) => item[nested.name]))),
    ...(unlabelled && { label: '' }),
  }))
  return { ...shown, fields } as Field
}
