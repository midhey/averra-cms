import {
  collectMediaRefs,
  isRecordTemplateBlock,
  joinPageSlug,
  type PageBlock,
  type PageContent,
  type RecordContent,
  type RecordField,
  recordIndex,
  recordPages,
  recordRelations,
  relatedRecords,
  type SiteRecord,
  type SiteRecords,
  type SiteRecordType,
  shownRecord,
  shownRecordFields,
  shownTypeFields,
  siteRecordValues,
  visibleBlocks,
} from '@averra/schema'
import { and, asc, inArray, isNotNull } from 'drizzle-orm'
import type { Db } from '../../db/client'
import { pages, records } from '../../db/schema'
import type { Tx } from '../../mail/outbox'

import { pagesLive, recordTypesOf, type StoredRecordType } from './stored-records'

// Записи для показа: что уходит в открытый снимок сайта и что видят предпросмотр и редактор

type Blocks = readonly PageBlock[]

/** Ключи типов в блоках «Список записей» и поля-связи, из которых список берёт шаблон */
function listsIn(blocks: Blocks) {
  const keys: string[] = []
  const relations: string[] = []
  for (const block of visibleBlocks(blocks)) {
    if (block.type !== 'record-list') continue
    const { source, recordType, relation } = block.props as {
      source?: unknown
      recordType?: unknown
      relation?: unknown
    }
    if (source === 'relation') {
      if (typeof relation === 'string') relations.push(relation)
    } else if (typeof recordType === 'string') keys.push(recordType)
  }
  return { keys, relations }
}

/** Есть ли на странице блоки, которым нужны записи */
export const usesRecords = (blocks: Blocks) =>
  visibleBlocks(blocks).some(({ type }) => type === 'record-list' || isRecordTemplateBlock(type))

const relationTypes = (fields: readonly RecordField[], names?: readonly string[]) =>
  fields.flatMap((field) =>
    field.type === 'relation' && (names === undefined || names.includes(field.name))
      ? [field.recordType]
      : [],
  )

/**
 * Блоки для сайта: в списке, собранном вручную, остаются только записи, которые на сайте есть. Id
 * черновика — не его содержимое, но снимок открыт без входа, и лишнего в нём быть не должно
 */
export function withOpenRecords(blocks: Blocks, site: Pick<SiteRecords, 'records'>): PageBlock[] {
  const open = new Set(site.records.map(({ id }) => id))
  return blocks.map((block) => {
    const { records: picked } = block.props as { records?: unknown }
    if (block.type !== 'record-list' || !Array.isArray(picked)) return block
    return { ...block, props: { ...block.props, records: picked.filter((id) => open.has(id)) } }
  })
}

/** Содержимое шаблона для сайта: скрытые блоки наружу не выходят, остаются только их id */
const shownContent = ({ seo: _seo, window: _window, ...content }: PageContent) => ({
  hiddenBlockIds: content.blocks.filter((block) => block.hidden === true).map(({ id }) => id),
  content: { ...content, blocks: visibleBlocks(content.blocks) },
})

/** Записи нужных типов в порядке списка: опубликованная копия или черновик */
async function recordsOf(
  db: Db | Tx,
  stage: 'published' | 'draft',
  typeIds: readonly string[],
  ids?: readonly string[],
) {
  if (typeIds.length === 0 || ids?.length === 0) return []
  const rows = await db
    .select({
      id: records.id,
      typeId: records.typeId,
      slug: records.slug,
      title: stage === 'published' ? records.publishedTitle : records.title,
      content: stage === 'published' ? records.published : records.draft,
      publishedAt: records.publishedAt,
    })
    .from(records)
    .where(
      and(
        inArray(records.typeId, [...typeIds]),
        ids && inArray(records.id, [...ids]),
        stage === 'published' ? isNotNull(records.published) : undefined,
      ),
    )
    .orderBy(asc(records.position), asc(records.createdAt), asc(records.id))
  return rows.flatMap(({ title, content, ...row }) =>
    title === null || content === null ? [] : [{ ...row, title, content }],
  )
}

/**
 * Записи для сайта. Снимок сайта открыт без входа, поэтому в нём только нужное: типы, которые стоят
 * в списках на опубликованных страницах, и типы со своими страницами. О записях, на которые лишь
 * ссылается связь, снимок знает одно название. blocks — видимые блоки опубликованных страниц
 */
export async function publishedRecords(
  db: Db | Tx,
  siteId: string,
  blocks: readonly Blocks[],
): Promise<SiteRecords> {
  const types = await recordTypesOf(db, siteId)
  if (types.length === 0) return { types: [], records: [] }
  const live = types.filter(pagesLive)
  const templates = new Map(
    live.length === 0
      ? []
      : (
          await db
            .select({ id: pages.id, content: pages.published, publishedAt: pages.publishedAt })
            .from(pages)
            .where(
              inArray(
                pages.id,
                live.map((type) => type.template.id),
              ),
            )
        ).flatMap(({ id, content, publishedAt }) =>
          content ? [[id, { content, publishedAt }] as const] : [],
        ),
  )
  const shown = new Set([...blocks.flatMap((list) => listsIn(list).keys), ...live.map(keyOf)])
  for (const type of live) {
    const { keys, relations } = listsIn(templates.get(type.template.id)?.content.blocks ?? [])
    for (const key of [...keys, ...relationTypes(type.fields, relations)]) shown.add(key)
  }
  const full = types.filter((type) => shown.has(type.key))
  const rows = await recordsOf(
    db,
    'published',
    full.map((type) => type.id),
  )
  const view = viewer(full, 'published')
  const all = rows.map(view)
  // Связь с типом, которого самого на сайте нет: странице нужны только названия
  const linked = new Set(relationTypes(full.flatMap(({ fields }) => fields)))
  const named = types
    .filter(({ key }) => linked.has(key) && !shown.has(key))
    .map((type) => ({ ...type, fields: [] }))
  const ids = full.flatMap(({ key, fields }) =>
    all.flatMap((record) =>
      record.type === key
        ? recordRelations(fields, record.values).flatMap((relation) => relation.ids)
        : [],
    ),
  )
  const names = (
    await recordsOf(
      db,
      'published',
      named.map((type) => type.id),
      [...new Set(ids)],
    )
  )
    .map(viewer(named, 'published'))
    // SEO записи, у которой нет страницы, на сайт не выходит
    .map((record) => ({ ...record, seo: undefined }))
  const { open, fieldsOf } = shownOnSite([...full, ...named], templates, [...all, ...names], blocks)
  const openTypes = new Set(open.map(({ type }) => type))
  return {
    types: types.flatMap((type): SiteRecordType[] => {
      // Ни одной записи не видно — и о самом типе, и о тексте его шаблона сайту знать незачем
      if (!openTypes.has(type.key)) return []
      const stored = templates.get(type.template.id)
      return [
        {
          key: type.key,
          title: type.title,
          section:
            type.section?.publishedTitle != null
              ? { slug: type.section.slug, title: type.section.publishedTitle }
              : null,
          fields: fieldsOf(type),
          template: stored
            ? {
                ...shownContent({
                  ...stored.content,
                  blocks: withOpenRecords(stored.content.blocks, { records: open }),
                }),
                publishedAt: stored.publishedAt?.toISOString() ?? null,
              }
            : null,
        },
      ]
    }),
    records: open,
  }
}

/**
 * Записи и поля типов без того, чего посетитель не видит: снимок открыт без входа, а поле могли
 * завести для себя — себестоимость, заметку. Правило — общее с поиском (record-visibility.ts)
 */
function shownOnSite(
  types: readonly StoredRecordType[],
  templates: ReadonlyMap<string, { content: PageContent }>,
  site: SiteRecord[],
  blocks: readonly Blocks[],
) {
  const siteTypes = types.map((type): SiteRecordType => {
    const stored = templates.get(type.template.id)
    return {
      key: type.key,
      title: type.title,
      section: null,
      fields: type.fields,
      template: stored ? { ...shownContent(stored.content), publishedAt: null } : null,
    }
  })
  const index = recordIndex({ types: siteTypes, records: site })
  const shown = shownRecordFields(
    [
      ...blocks.map((page) => ({ blocks: visibleBlocks(page) })),
      ...recordPages(index).map(({ content, record }) => ({ blocks: content.blocks, record })),
    ],
    index,
  )
  // На сайте запись видна своей страницей, карточкой или названием в показанной связи. Остальные —
  // например, не попавшие в «первые три» — наружу не выходят вовсе
  const relations = new Map(
    types.map(({ key, fields }) => [key, fields.filter((field) => field.type === 'relation')]),
  )
  const cleaned = site.map((record) => shownRecord(record, index, shown.get(record.id)))
  const visible = new Set([...shown.keys(), ...recordPages(index).map(({ record }) => record.id)])
  for (const { type, values } of cleaned) {
    for (const { field, ids } of recordRelations(relations.get(type) ?? [], values)) {
      for (const { id } of relatedRecords(ids, field.recordType, index)) visible.add(id)
    }
  }
  const open = cleaned
    .filter(({ id }) => visible.has(id))
    .map((record) => {
      // Связь на запись, которой на сайте нет, выдала бы её id
      const values = { ...record.values }
      for (const { field, ids } of recordRelations(relations.get(record.type) ?? [], values)) {
        const known = relatedRecords(ids, field.recordType, index)
        if (known.length > 0) values[field.name] = known.map(({ id }) => id)
        else delete values[field.name]
      }
      return { ...record, values }
    })
  const { byType } = recordIndex({ types: [], records: open })
  const fields = new Map(
    types.map(({ key, fields }) => [key, shownTypeFields(fields, byType.get(key) ?? [], shown)]),
  )
  return { open, fieldsOf: ({ key }: StoredRecordType) => fields.get(key) ?? [] }
}

/**
 * Записи-черновики для предпросмотра и редактора: такими они станут, если всё опубликовать. keys —
 * типы, которые нужны; связанные с ними приходят целиком. Шаблона здесь нет (template: null): его
 * черновик предпросмотр и редактор получают сами, как черновик страницы
 */
export async function draftRecords(
  db: Db | Tx,
  siteId: string,
  keys: Iterable<string>,
): Promise<SiteRecords> {
  const types = await recordTypesOf(db, siteId)
  const byKey = new Map(types.map((type) => [type.key, type]))
  const shown = new Set(keys)
  // Множество растёт во время обхода: связи связанных типов тоже попадут в него
  for (const key of shown) {
    for (const linked of relationTypes(byKey.get(key)?.fields ?? [])) shown.add(linked)
  }
  const full = types.filter((type) => shown.has(type.key))
  if (full.length === 0) return { types: [], records: [] }
  const rows = await recordsOf(
    db,
    'draft',
    full.map((type) => type.id),
  )
  return {
    types: full.map((type) => ({
      key: type.key,
      title: type.title,
      section: type.section && { slug: type.section.slug, title: type.section.title },
      fields: type.fields,
      template: null,
    })),
    records: rows.map(viewer(full, 'draft')),
  }
}

const keyOf = (type: { key: string }) => type.key

function viewer(types: readonly StoredRecordType[], stage: 'published' | 'draft') {
  const byId = new Map(types.map((type) => [type.id, type]))
  return (row: {
    id: string
    typeId: string
    slug: string
    title: string
    content: RecordContent
    publishedAt: Date | null
  }): SiteRecord => {
    const type = byId.get(row.typeId)
    if (!type) throw new Error('Запись без типа')
    const hasPage = stage === 'published' ? pagesLive(type) : type.ownPages && type.section !== null
    const { seo } = row.content
    return {
      id: row.id,
      type: type.key,
      title: row.title,
      slug: hasPage && type.section ? joinPageSlug(type.section.slug, row.slug) : null,
      values: siteRecordValues(type.fields, row.content.values),
      ...(seo && hasPage && { seo }),
      publishedAt: row.publishedAt?.toISOString() ?? null,
    }
  }
}

/** Картинки и блоки из данных записей: для справочника картинок, своих блоков и файлов релиза */
export const recordContents = ({ types, records }: SiteRecords) => ({
  templates: types.flatMap(({ template }) => (template ? [template.content] : [])),
  mediaIds: records.flatMap(({ values, seo }) => [
    ...collectMediaRefs(values).map((ref) => ref.mediaId),
    ...(seo ? collectMediaRefs({ seo }).map((ref) => ref.mediaId) : []),
  ]),
})

/** Типы, которые нужны странице: из её списков. Шаблону — ещё и его собственный тип */
export const recordKeysOf = (blocks: Blocks) => listsIn(blocks).keys
