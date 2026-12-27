import {
  type AddressEntry,
  collectMediaRefs,
  isRecordTemplateBlock,
  joinPageSlug,
  knownRecordValues,
  type PageBlock,
  type PageContent,
  type PageMove,
  pageSegment,
  parentPageSlug,
  type RecordContent,
  type RecordField,
  RecordFieldDef,
  recordIndex,
  recordPages,
  recordRelations,
  type SiteRecord,
  type SiteRecords,
  type SiteRecordType,
  shownRecord,
  shownRecordFields,
  shownTypeFields,
  siteRecordValues,
  visibleBlocks,
} from '@averra/schema'
import { and, asc, desc, eq, inArray, isNotNull, or, type SQL, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import type { Db } from '../../db/client'
import { pages, recordMoves, records, recordTypes } from '../../db/schema'
import type { Tx } from '../../mail/outbox'

// Чтение типов и записей для всего API: снимок сайта, предпросмотр, ответы сайта, заявки, шапка,
// медиатека. Отдельно от modules/records, который их меняет: он зависит от модуля страниц (общие
// адреса), и чтение оттуда замкнуло бы круг

const section = alias(pages, 'section')
const template = alias(pages, 'template')

/**
 * Поля типа из базы. Поле, которого эта версия не понимает (записала более новая, а установку
 * откатили), пропускается одно: остальные работают
 */
export const readRecordFields = (stored: unknown): RecordField[] =>
  (Array.isArray(stored) ? stored : []).flatMap((field) => {
    const parsed = RecordFieldDef.safeParse(field)
    return parsed.success ? [parsed.data] : []
  })

/** Тип записей вместе с тем, от чего зависят страницы его записей */
export type StoredRecordType = {
  id: string
  key: string
  title: string
  accusative: string
  ownPages: boolean
  fields: RecordField[]
  updatedAt: Date
  section: { id: string; slug: string; title: string; publishedTitle: string | null } | null
  template: { id: string; slug: string; published: boolean; updatedAt: Date }
}

/** Типы сайта в порядке меню */
export async function recordTypesOf(db: Db | Tx, siteId: string): Promise<StoredRecordType[]> {
  const rows = await db
    .select({
      type: recordTypes,
      section: {
        id: section.id,
        slug: section.slug,
        title: section.title,
        publishedTitle: section.publishedTitle,
      },
      template: {
        id: template.id,
        slug: template.slug,
        published: isNotNull(template.published).mapWith(Boolean),
        updatedAt: template.updatedAt,
      },
    })
    .from(recordTypes)
    // Шаблон создаётся вместе с типом и живёт, пока он есть
    .innerJoin(template, eq(template.recordTypeId, recordTypes.id))
    .leftJoin(section, eq(section.id, recordTypes.sectionPageId))
    .where(eq(recordTypes.siteId, siteId))
    .orderBy(asc(recordTypes.position), asc(recordTypes.createdAt), asc(recordTypes.id))
  return rows.map(({ type, section, template }) => ({
    id: type.id,
    key: type.key,
    title: type.title,
    accusative: type.accusative,
    ownPages: type.ownPages,
    fields: readRecordFields(type.fields),
    updatedAt: type.updatedAt,
    section,
    template,
  }))
}

/** Выходят ли страницы записей этого типа на сайт: нужны раздел и шаблон, и они опубликованы */
export const pagesLive = (type: Pick<StoredRecordType, 'ownPages' | 'section' | 'template'>) =>
  type.ownPages && type.section?.publishedTitle != null && type.template.published

const fullAddress = sql<string>`${section.slug} || '/' || ${records.slug}`

/** Запись со своей страницей на сайте: опубликованы она сама, раздел и шаблон */
const livePage = and(
  eq(recordTypes.ownPages, true),
  isNotNull(section.published),
  isNotNull(template.published),
  isNotNull(records.published),
)

const byAddress = (db: Db | Tx, where: SQL | undefined) =>
  db
    .select({
      id: records.id,
      title: records.title,
      publishedTitle: records.publishedTitle,
      slug: fullAddress,
      typeKey: recordTypes.key,
      ownPages: recordTypes.ownPages,
      templateSlug: template.slug,
      templateId: template.id,
      live: sql<boolean>`(${livePage})`.mapWith(Boolean),
    })
    .from(records)
    .innerJoin(recordTypes, eq(recordTypes.id, records.typeId))
    .innerJoin(section, eq(section.id, recordTypes.sectionPageId))
    .innerJoin(template, eq(template.recordTypeId, recordTypes.id))
    .where(where)

/** Запись по полному адресу или undefined. live — её страница сейчас на сайте */
export async function recordAt(db: Db | Tx, siteId: string, address: string) {
  const parent = parentPageSlug(address)
  if (parent === null) return undefined
  const [row] = await byAddress(
    db,
    and(
      eq(records.siteId, siteId),
      eq(section.slug, parent),
      eq(records.slug, pageSegment(address)),
    ),
  )
  return row
}

/** Запись по id вместе с её нынешним адресом. undefined — её нет или у типа нет раздела */
export async function recordById(db: Db | Tx, siteId: string, id: string) {
  const [row] = await byAddress(db, and(eq(records.siteId, siteId), eq(records.id, id)))
  return row
}

/** Адреса записей: вместе с адресами страниц это всё занятое на сайте (page-tree.ts) */
export type RecordAddress = AddressEntry & {
  record: string
  typeId: string
  /** У записей типа есть свои страницы. Нет — адрес занят, но по нему ничего не откроется */
  ownPages: boolean
  /** Своя страница записи сейчас на сайте */
  live: boolean
}

export async function recordAddresses(db: Db | Tx, siteId: string): Promise<RecordAddress[]> {
  const rows = await db
    .select({
      record: records.id,
      typeId: records.typeId,
      title: records.title,
      slug: fullAddress,
      ownPages: recordTypes.ownPages,
      live: sql<boolean>`(${livePage})`.mapWith(Boolean),
    })
    .from(records)
    .innerJoin(recordTypes, eq(recordTypes.id, records.typeId))
    .innerJoin(section, eq(section.id, recordTypes.sectionPageId))
    .innerJoin(template, eq(template.recordTypeId, recordTypes.id))
    .where(eq(records.siteId, siteId))
    .orderBy(asc(records.id))
  return rows
}

/** Записи со своей страницей — цели меню и кнопки шапки, в порядке меню и списка */
export async function recordTargets(db: Db | Tx, siteId: string) {
  const rows = await db
    .select({
      slug: fullAddress,
      title: records.title,
      publishedTitle: records.publishedTitle,
      published: sql<boolean>`(${livePage})`.mapWith(Boolean),
      hideHeader: sql<boolean>`coalesce(${template.published}->'hideHeader' = 'true', false)`,
      hideFooter: sql<boolean>`coalesce(${template.published}->'hideFooter' = 'true', false)`,
      record: { type: recordTypes.key, title: recordTypes.title },
    })
    .from(records)
    .innerJoin(recordTypes, eq(recordTypes.id, records.typeId))
    .innerJoin(section, eq(section.id, recordTypes.sectionPageId))
    .innerJoin(template, eq(template.recordTypeId, recordTypes.id))
    .where(and(eq(records.siteId, siteId), eq(recordTypes.ownPages, true)))
    .orderBy(asc(recordTypes.position), asc(recordTypes.id), asc(records.position), asc(records.id))
  return rows
}

/** Прежние адреса записей сайта, последний — первым */
export const formerRecordAddresses = (db: Db | Tx, siteId: string) =>
  db
    .select({ record: recordMoves.recordId, from: recordMoves.from })
    .from(recordMoves)
    .where(eq(recordMoves.siteId, siteId))
    .orderBy(desc(recordMoves.movedAt), asc(recordMoves.from))

/**
 * Нынешний адрес записи, которая раньше была по этому адресу, или undefined. Только той, чья
 * страница на сайте: иначе редирект привёл бы на 404
 */
export async function movedRecordSlug(db: Db | Tx, siteId: string, from: string) {
  const [move] = await db
    .select({ recordId: recordMoves.recordId })
    .from(recordMoves)
    .where(and(eq(recordMoves.siteId, siteId), eq(recordMoves.from, from)))
  if (!move) return undefined
  const [row] = await byAddress(db, eq(records.id, move.recordId))
  return row?.live && row.slug !== from ? row.slug : undefined
}

/** Прежний адрес → нынешний у записей со своей страницей на сайте */
export async function publishedRecordMoves(db: Db, siteId: string): Promise<PageMove[]> {
  const [moves, addresses] = await Promise.all([
    db
      .select({ from: recordMoves.from, recordId: recordMoves.recordId })
      .from(recordMoves)
      .where(eq(recordMoves.siteId, siteId))
      .orderBy(recordMoves.from),
    recordAddresses(db, siteId),
  ])
  const live = new Map(addresses.flatMap((item) => (item.live ? [[item.record, item.slug]] : [])))
  return moves.flatMap(({ from, recordId }) => {
    const to = live.get(recordId)
    return to === undefined || to === from ? [] : [{ from, to }]
  })
}

/**
 * Все адреса, по которым посетитель попадает на записи со своей страницей на сайте: нынешний и
 * прежние. По ним проверяют, не ведут ли на запись редиректы и меню, прежде чем убрать её с сайта.
 * Прежний адрес, где теперь другая страница или запись, — уже не её
 */
export async function liveRecordAddresses(db: Db | Tx, siteId: string, ids: readonly string[]) {
  const wanted = new Set(ids)
  const all = await recordAddresses(db, siteId)
  const live = all.filter((address) => address.live && wanted.has(address.record))
  if (live.length === 0) return []
  const former = await db
    .select({ from: recordMoves.from, recordId: recordMoves.recordId })
    .from(recordMoves)
    .where(
      and(
        eq(recordMoves.siteId, siteId),
        inArray(
          recordMoves.recordId,
          live.map(({ record }) => record),
        ),
      ),
    )
  const pagesThere = await db
    .select({ slug: pages.slug })
    .from(pages)
    .where(
      and(
        eq(pages.siteId, siteId),
        isNotNull(pages.published),
        inArray(
          pages.slug,
          former.map(({ from }) => from),
        ),
      ),
    )
  const taken = new Set([
    ...pagesThere.map(({ slug }) => slug),
    ...all.flatMap((address) => (address.live ? [address.slug] : [])),
  ])
  return live.map(({ record, slug, title }) => ({
    record,
    slug,
    title,
    addresses: [
      slug,
      ...former.flatMap(({ from, recordId }) =>
        recordId === record && !taken.has(from) ? [from] : [],
      ),
    ],
  }))
}

// ── Записи для показа ───────────────────────────────────────────────────────────────────────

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
const shownContent = (content: PageContent) => ({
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
  const byKey = new Map(types.map((type) => [type.key, type]))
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
  const { site, fieldsOf } = shownOnSite(full, templates, rows.map(view), blocks)

  // Связь с типом, которого самого на сайте нет: карточке нужны только названия
  const linked = full.flatMap((type) =>
    fieldsOf(type).flatMap((field) =>
      field.type === 'relation' && !shown.has(field.recordType)
        ? [{ key: field.recordType, type: type.key, name: field.name }]
        : [],
    ),
  )
  const named = [...new Set(linked.map(({ key }) => key))].flatMap((key) => byKey.get(key) ?? [])
  const ids = new Set(
    linked.flatMap(({ type, name }) =>
      site.flatMap((record) =>
        record.type === type ? ((record.values[name] ?? []) as string[]) : [],
      ),
    ),
  )
  const names = await recordsOf(
    db,
    'published',
    named.map((type) => type.id),
    [...ids],
  )
  const nameOnly = viewer(
    named.map((type) => ({ ...type, fields: [] })),
    'published',
  )
  // Связь на запись, которой на сайте нет, выдала бы её id: снимок открыт без входа
  const known = new Set([...site, ...names].map(({ id }) => id))
  const relations = new Map(
    full.map((type) => [type.key, type.fields.filter((field) => field.type === 'relation')]),
  )
  const published = site.map((record) => {
    const values = { ...record.values }
    for (const { field, ids } of recordRelations(relations.get(record.type) ?? [], values)) {
      const open = ids.filter((id) => known.has(id))
      if (open.length > 0) values[field.name] = open
      else delete values[field.name]
    }
    return { ...record, values }
  })
  // SEO записи, у которой нет страницы, на сайт не выходит
  const open = [...published, ...names.map((row) => ({ ...nameOnly(row), seo: undefined }))]
  return {
    types: types.flatMap((type): SiteRecordType[] => {
      const isFull = shown.has(type.key)
      if (!isFull && !named.includes(type)) return []
      const stored = templates.get(type.template.id)
      return [
        {
          key: type.key,
          title: type.title,
          section:
            type.section?.publishedTitle != null
              ? { slug: type.section.slug, title: type.section.publishedTitle }
              : null,
          fields: isFull ? fieldsOf(type) : [],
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
  const fields = new Map(
    types.map(({ key, fields }) => [
      key,
      shownTypeFields(
        fields,
        site.flatMap(({ id, type }) => (type === key ? (shown.get(id) ?? []) : [])),
      ),
    ]),
  )
  return {
    site: site.map((record) => shownRecord(record, index, shown.get(record.id))),
    fieldsOf: ({ key }: StoredRecordType) => fields.get(key) ?? [],
  }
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

/**
 * Порядок списка для строк, прочитанных под блокировкой: блокируют их по id, чтобы две перестановки
 * не ждали друг друга
 */
export function byPosition(
  a: { id: string; position: number; createdAt: Date },
  b: { id: string; position: number; createdAt: Date },
) {
  return (
    a.position - b.position ||
    a.createdAt.getTime() - b.createdAt.getTime() ||
    (a.id < b.id ? -1 : 1)
  )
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

/**
 * Записи с картинками в черновике или на сайте — для медиатеки: только в полях, которые у типа есть.
 * Картинку в значении удалённого поля человек убрать не может, поэтому удалить её она не мешает
 */
export async function recordsWithMedia(db: Db | Tx, siteId: string) {
  const has = (column: typeof records.draft | typeof records.published) =>
    sql`${column}::text like '%"mediaId"%'`
  const rows = await db
    .select({
      id: records.id,
      title: records.title,
      draft: records.draft,
      published: records.published,
      typeKey: recordTypes.key,
      typeTitle: recordTypes.title,
      fields: recordTypes.fields,
    })
    .from(records)
    .innerJoin(recordTypes, eq(recordTypes.id, records.typeId))
    .where(and(eq(records.siteId, siteId), or(has(records.draft), has(records.published))))
    .orderBy(asc(recordTypes.position), asc(records.position), asc(records.id))
  return rows.map(({ fields: stored, draft, published, ...row }) => {
    const fields = readRecordFields(stored)
    const mediaOf = (content: RecordContent | null) =>
      new Set(
        content
          ? collectMediaRefs({
              values: knownRecordValues(fields, content.values),
              seo: content.seo,
            }).map((ref) => ref.mediaId.toLowerCase())
          : [],
      )
    return { ...row, draft: mediaOf(draft), published: mediaOf(published) }
  })
}
