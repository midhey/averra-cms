import {
  type CustomField,
  isPhotoField,
  isRecordTemplateBlock,
  type RecordField,
  RecordTypeKey,
  recordTemplateContent,
  type SiteRecord,
  type SiteRecords,
} from '@averra/schema'
import type { RecordTypeView } from './record-format'

// Записи в предпросмотре страниц: какие типы нужны странице и чем показать шаблон, пока записей нет

type BlockLike = { type: string; props: unknown }

/** Блок, который показывает записи: список или поля записи в шаблоне */
export const isRecordBlock = (type: string) => type === 'record-list' || isRecordTemplateBlock(type)

const recordTypeOf = ({ type, props }: BlockLike) => {
  if (type !== 'record-list' || typeof props !== 'object' || props === null) return undefined
  const { source, recordType } = props as Record<string, unknown>
  // «Из поля записи» отдельного запроса не просит: связанные типы приходят вместе с типом шаблона
  return source === 'relation' ? undefined : RecordTypeKey.safeParse(recordType).data
}

/**
 * Типы, записи которых нужны странице: из её списков и тип самого шаблона. По порядку алфавита — от
 * перестановки блоков запрос не меняется. Пусто — записей на странице нет, и запроса тоже
 */
export const recordKeysOnPage = (
  blocks: readonly BlockLike[] | undefined,
  templateKey?: string | undefined,
) =>
  [
    ...new Set([
      ...(templateKey === undefined ? [] : [templateKey]),
      ...(blocks ?? []).flatMap((block) => recordTypeOf(block) ?? []),
    ]),
  ].toSorted()

/** Id примера: у настоящей записи — uuid, поэтому с ней он не совпадёт */
export const SAMPLE_RECORD_ID = 'sample'

const SAMPLE_TEXT =
  'Так встанет текст этого поля. Обычно в нём несколько предложений, поэтому и в примере их больше одного.'

/**
 * Пример записи, в которой заполнено всё: по нему видно, где встанет каждое поле, пока записей нет или
 * у настоящей часть полей пустая. imageId — любая картинка медиатеки; нет её — и фото в примере нет
 */
export function sampleRecord(
  type: { key: string; section: { slug: string } | null; fields: readonly RecordField[] },
  records: SiteRecords['records'],
  imageId: string | undefined,
): SiteRecord {
  const image = imageId ? { mediaId: imageId, alt: '', decorative: true } : undefined
  const sampleValue = (field: RecordField | CustomField): unknown => {
    switch (field.type) {
      case 'text':
        return field.label
      case 'textarea':
        return SAMPLE_TEXT.slice(0, field.maxLength)
      case 'number':
        return field.min ?? 1
      case 'boolean':
        return true
      case 'select':
        return field.options[0]?.value
      case 'link':
        return { label: field.label, href: '#' }
      case 'image':
        return image
      case 'relation':
        return records
          .filter((record) => record.type === field.recordType)
          .slice(0, 2)
          .map(({ id }) => id)
      case 'group':
        return sampleValues(field.fields)
      case 'repeater':
        return isPhotoField(field) && !image
          ? undefined
          : Array.from({ length: 3 }, () => sampleValues(field.fields))
      default:
        return undefined
    }
  }
  const sampleValues = (fields: readonly (RecordField | CustomField)[]) =>
    Object.fromEntries(
      fields.flatMap((field) => {
        const value = sampleValue(field)
        return value === undefined ? [] : [[field.name, value]]
      }),
    )
  return {
    id: SAMPLE_RECORD_ID,
    type: type.key,
    title: 'Название записи',
    slug: type.section ? `${type.section.slug}/primer` : null,
    values: sampleValues(type.fields),
    publishedAt: null,
  }
}

/**
 * С чего начинается блок записей, когда его ставят на страницу. На странице раздела список сразу
 * своего типа, в шаблоне — из поля-связи, которого на нём ещё нет. undefined — оставить пример блока
 */
export function newRecordBlockProps(
  blockType: string,
  {
    types,
    slug,
    templateKey,
    blocks,
  }: {
    types: readonly Pick<RecordTypeView, 'key' | 'title' | 'section' | 'fields'>[]
    slug: string
    templateKey: string | undefined
    blocks: readonly BlockLike[]
  },
): Record<string, unknown> | undefined {
  const template = types.find(({ key }) => key === templateKey)
  const usedBy = (type: string, pick: (props: Record<string, unknown>) => unknown[]) =>
    new Set(
      blocks.flatMap((block) =>
        block.type === type ? pick((block.props ?? {}) as Record<string, unknown>) : [],
      ),
    )
  if (blockType === 'record-list') {
    const shown = usedBy('record-list', ({ relation }) => [relation])
    const relation = template?.fields.find(
      (field) => field.type === 'relation' && !shown.has(field.name),
    )
    if (relation) return { title: relation.label, source: 'relation', relation: relation.name }
    const type = types.find(({ section }) => section?.slug === slug) ?? types[0]
    return type && { title: type.title, recordType: type.key }
  }
  if (blockType === 'record-fields' && template) {
    const shown = usedBy('record-fields', ({ items }) =>
      Array.isArray(items) ? items.map((item) => (item as { field?: unknown }).field) : [],
    )
    // Тот же выбор, что у нового шаблона: без полей из начала страницы и связей — они списком карточек
    const items = recordTemplateContent(template)
      .blocks.flatMap((block) => (block.type === 'record-fields' ? block.props.items : []))
      .filter(({ field }) => !shown.has(field))
    return { items }
  }
  return undefined
}
