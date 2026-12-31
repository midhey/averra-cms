import {
  knownRecordValues,
  mergeRecordValues,
  type NewRecord,
  planRecordMoves,
  RECORD_LIMITS,
  type RecordContent,
  type RecordDraftSave,
  type RecordField,
  type RecordMoveInput,
  recordRelations,
  recordValueIssues,
  stableJson,
} from '@averra/schema'
import { and, asc, count, eq, inArray, max, sql } from 'drizzle-orm'
import type { Db } from '../../db/client'
import { records, recordTypes, sites } from '../../db/schema'
import type { Issue } from '../../errors'
import type { Tx } from '../../mail/outbox'
import { missingMediaIssues } from '../shared/media-refs'
import { recordAddresses } from '../shared/record-addresses'
import { byPosition, recordTypesOf, type StoredRecordType } from '../shared/stored-records'
import type { LinkDeps } from '../sites/link-uses'
import {
  applyMoves,
  lockedPages,
  lockPageTree,
  type MoveDeps,
  moveViews,
  occupiedAddresses,
  outline,
  problemOf,
  rememberRecordAddresses,
} from '../sites/move'
import { leavingConflict } from './leaving'

// Записи: черновик, публикация, адрес и порядок. Проверка черновика мягкая (обязательное можно
// оставить пустым), публикации — строгая. Значения полей, которых у типа уже нет, остаются в базе, но
// наружу отсюда не выходят

/** Чего не хватает, чтобы своя страница записи открывалась на сайте */
export type RecordPageGap = 'record' | 'section' | 'template'

/** Запись в списке: значения — только полей «в карточке», они же столбцы */
export type RecordListItem = {
  id: string
  slug: string
  /** Полный адрес; null — у типа нет раздела или своих страниц */
  address: string | null
  title: string
  values: Record<string, unknown>
  /** Своя страница записи сейчас открывается на сайте */
  live: boolean
  updatedAt: string
  publishedAt: string | null
  hasUnpublishedChanges: boolean
}

export type RecordView = {
  id: string
  /** Ключ типа */
  type: string
  slug: string
  address: string | null
  title: string
  /** Черновик: только поля, которые у типа есть сейчас */
  content: RecordContent
  published: { title: string; content: RecordContent } | null
  publishedAt: string | null
  updatedAt: string
  hasUnpublishedChanges: boolean
  /** Своя страница: чего ей не хватает. Пусто — открывается. null — своих страниц у типа нет */
  pageGaps: RecordPageGap[] | null
}

type Row = typeof records.$inferSelect

const hasChanges = sql<boolean>`(${records.published} is null
  or ${records.draft} is distinct from ${records.published}
  or ${records.title} is distinct from ${records.publishedTitle})`.mapWith(Boolean)

const addressIn = (type: StoredRecordType, slug: string) =>
  type.ownPages && type.section ? `${type.section.slug}/${slug}` : null

function gapsOf(type: StoredRecordType, published: boolean): RecordPageGap[] | null {
  if (!type.ownPages || !type.section) return null
  return [
    ...(published ? [] : (['record'] as const)),
    ...(type.section.publishedTitle === null ? (['section'] as const) : []),
    ...(type.template.published ? [] : (['template'] as const)),
  ]
}

/** Содержимое без значений полей, которых у типа сейчас нет */
const knownContent = (fields: readonly RecordField[], content: RecordContent): RecordContent => ({
  values: knownRecordValues(fields, content.values),
  ...(content.seo && { seo: content.seo }),
})

const viewOf = (row: Row, unpublished: boolean, type: StoredRecordType): RecordView => ({
  id: row.id,
  type: type.key,
  slug: row.slug,
  address: addressIn(type, row.slug),
  title: row.title,
  content: knownContent(type.fields, row.draft),
  published:
    row.published && row.publishedTitle !== null
      ? { title: row.publishedTitle, content: knownContent(type.fields, row.published) }
      : null,
  publishedAt: row.publishedAt?.toISOString() ?? null,
  updatedAt: row.updatedAt.toISOString(),
  hasUnpublishedChanges: unpublished,
  pageGaps: gapsOf(type, row.published !== null),
})

/** Откат записи черновика: изменения, начатые в транзакции, не остаются */
class RefusedError extends Error {
  constructor(readonly issues: Issue[]) {
    super('Запись не прошла проверку')
  }
}

const dotted = (issues: readonly { path: (string | number)[]; message: string }[]): Issue[] =>
  issues.map(({ path, message }) => ({ path: path.join('.'), message }))

/** Id выбранных записей, которых нет или которые другого типа, — по полям-связям */
async function missingRelations(
  tx: Db | Tx,
  siteId: string,
  fields: readonly RecordField[],
  values: Record<string, unknown>,
) {
  const relations = recordRelations(fields, values)
  const ids = [...new Set(relations.flatMap((relation) => relation.ids))]
  if (ids.length === 0) return []
  const found = await tx
    .select({ id: records.id, key: recordTypes.key })
    .from(records)
    .innerJoin(recordTypes, eq(recordTypes.id, records.typeId))
    .where(and(eq(records.siteId, siteId), inArray(records.id, ids)))
  const keys = new Map(found.map(({ id, key }) => [id, key]))
  return relations.map(({ field, ids }) => ({
    field,
    missing: ids.filter((id) => keys.get(id) !== field.recordType),
  }))
}

/** Значения без связей на удалённые записи: они молча пропускаются */
async function withoutDeletedRelations(
  tx: Db | Tx,
  siteId: string,
  fields: readonly RecordField[],
  values: Record<string, unknown>,
) {
  const next = { ...values }
  for (const { field, missing } of await missingRelations(tx, siteId, fields, values)) {
    if (missing.length === 0) continue
    const gone = new Set(missing)
    next[field.name] = (values[field.name] as string[]).filter((id) => !gone.has(id))
  }
  return next
}

/**
 * Черновик записи перед сохранением: значения проверены схемой типа, выбранные записи существуют,
 * картинки есть в медиатеке. stored — что лежит в базе сейчас: из него остаются значения удалённых
 * полей, а связь на запись, которую удалили, пока человек правил, просто уходит
 */
async function checkedDraft(
  tx: Tx,
  siteId: string,
  fields: readonly RecordField[],
  stored: Record<string, unknown>,
  content: RecordContent,
): Promise<{ content: RecordContent } | { issues: Issue[] }> {
  const known = new Set(fields.map((field) => field.name))
  // Неизменённое значение убранного поля мог прислать ещё открытый редактор.
  const sent = Object.fromEntries(
    Object.entries(content.values).filter(
      ([name]) => known.has(name) || !Object.hasOwn(stored, name),
    ),
  )
  const { values, issues } = recordValueIssues(fields, sent, 'draft')
  if (issues.length > 0) return { issues: dotted(issues) }
  const before = new Map(
    recordRelations(fields, knownRecordValues(fields, stored)).map(({ field, ids }) => [
      field.name,
      new Set(ids),
    ]),
  )
  const unknown = (await missingRelations(tx, siteId, fields, values)).flatMap(
    ({ field, missing }) =>
      missing.some((id) => !before.get(field.name)?.has(id))
        ? [
            {
              path: `content.values.${field.name}`,
              message: `«${field.label}»: выбранной записи нет — возможно, её удалили. Выберите другую`,
            },
          ]
        : [],
  )
  if (unknown.length > 0) return { issues: unknown }
  const next: RecordContent = {
    values: mergeRecordValues(
      fields,
      stored,
      await withoutDeletedRelations(tx, siteId, fields, values),
    ),
    ...(content.seo && { seo: content.seo }),
  }
  if (JSON.stringify(next).length > RECORD_LIMITS.content) {
    const message = 'Запись слишком большая: сократите тексты или уберите часть пунктов'
    return { issues: [{ path: 'content', message }] }
  }
  return { content: next }
}

/**
 * Картинки записи — из медиатеки этого сайта. Под блокировкой строки сайта: её же берёт удаление
 * картинки, поэтому между проверкой и записью картинка не пропадёт. Строка сайта — последней, как у
 * страниц
 */
async function checkMedia(
  tx: Tx,
  siteId: string,
  fields: readonly RecordField[],
  content: RecordContent,
) {
  await tx.select({ id: sites.id }).from(sites).where(eq(sites.id, siteId)).for('key share')
  const issues = await missingMediaIssues(tx, siteId, knownContent(fields, content))
  if (issues.length > 0) throw new RefusedError(issues)
}

const refusing = async <T>(run: () => Promise<T>) => {
  try {
    return await run()
  } catch (error) {
    if (error instanceof RefusedError) return { kind: 'media' as const, issues: error.issues }
    throw error
  }
}

export function recordsRepo(db: Db) {
  const recordIs = (siteId: string, id: string) =>
    and(eq(records.siteId, siteId), eq(records.id, id))

  /** Запись под блокировкой и её тип: тип — раньше записи, как у переноса */
  async function lockedRecord(tx: Tx, siteId: string, id: string) {
    const [found] = await tx
      .select({ typeId: records.typeId })
      .from(records)
      .where(recordIs(siteId, id))
    if (!found) return undefined
    // Поля типа не поменяются, пока проверенные по ним значения не записаны
    await tx
      .select({ id: recordTypes.id })
      .from(recordTypes)
      .where(eq(recordTypes.id, found.typeId))
      .for('share')
    const type = (await recordTypesOf(tx, siteId)).find((item) => item.id === found.typeId)
    const [row] = await tx.select().from(records).where(eq(records.id, id)).for('update')
    return type && row && { row, type }
  }

  const stale = (row: Row, expected: string | undefined) =>
    expected !== undefined && row.updatedAt.getTime() !== Date.parse(expected)

  /** Строка после записи вместе с признаком «есть неопубликованное» */
  async function viewAfter(tx: Tx, id: string, type: StoredRecordType) {
    const [row] = await tx
      .select({ row: records, unpublished: hasChanges })
      .from(records)
      .where(eq(records.id, id))
    if (!row) throw new Error('База не вернула сохранённую запись')
    return viewOf(row.row, row.unpublished, type)
  }

  return {
    /** Записи типа в порядке списка. undefined — такого типа нет */
    async list(siteId: string, key: string) {
      const type = (await recordTypesOf(db, siteId)).find((item) => item.key === key)
      if (!type) return undefined
      const rows = await db
        .select({
          id: records.id,
          slug: records.slug,
          title: records.title,
          draft: records.draft,
          updatedAt: records.updatedAt,
          publishedAt: records.publishedAt,
          unpublished: hasChanges,
        })
        .from(records)
        .where(eq(records.typeId, type.id))
        .orderBy(asc(records.position), asc(records.createdAt), asc(records.id))
      const columns = type.fields.filter((field) => field.inCard)
      const items = rows.map(
        (row): RecordListItem => ({
          id: row.id,
          slug: row.slug,
          address: addressIn(type, row.slug),
          title: row.title,
          values: knownRecordValues(columns, row.draft.values),
          live: gapsOf(type, row.publishedAt !== null)?.length === 0,
          updatedAt: row.updatedAt.toISOString(),
          publishedAt: row.publishedAt?.toISOString() ?? null,
          hasUnpublishedChanges: row.unpublished,
        }),
      )
      // Столбец со связью показывает названия, а в значениях — id
      const linked = [
        ...new Set(
          items.flatMap(({ values }) =>
            recordRelations(columns, values).flatMap((relation) => relation.ids),
          ),
        ),
      ]
      const titles =
        linked.length === 0
          ? []
          : await db
              .select({ id: records.id, title: records.title })
              .from(records)
              .where(and(eq(records.siteId, siteId), inArray(records.id, linked)))
      return {
        records: items,
        related: Object.fromEntries(titles.map(({ id, title }) => [id, title])),
      }
    },

    async find(siteId: string, id: string) {
      const [found] = await db
        .select({ row: records, unpublished: hasChanges })
        .from(records)
        .where(recordIs(siteId, id))
      if (!found) return undefined
      const type = (await recordTypesOf(db, siteId)).find((item) => item.id === found.row.typeId)
      if (!type) return undefined
      const view = viewOf(found.row, found.unpublished, type)
      return {
        ...view,
        content: {
          ...view.content,
          values: await withoutDeletedRelations(db, siteId, type.fields, view.content.values),
        },
      }
    },

    /** Новая запись — черновик в конце списка */
    create(siteId: string, key: string, input: NewRecord) {
      return refusing(() =>
        db.transaction(async (tx) => {
          await lockPageTree(tx, siteId)
          const type = (await recordTypesOf(tx, siteId)).find((item) => item.key === key)
          if (!type) return { kind: 'missing' as const }
          await tx
            .select({ id: recordTypes.id })
            .from(recordTypes)
            .where(eq(recordTypes.id, type.id))
            .for('share')
          const [own] = await tx
            .select({ all: count(), last: max(records.position) })
            .from(records)
            .where(eq(records.typeId, type.id))
          if ((own?.all ?? 0) >= RECORD_LIMITS.records) {
            return {
              kind: 'full' as const,
              message: `Записей у типа «${type.title}» может быть до ${RECORD_LIMITS.records}`,
            }
          }
          const problem = await addressProblem(tx, siteId, type, input.slug, input.title)
          if (problem) return problem
          const checked = await checkedDraft(
            tx,
            siteId,
            type.fields,
            {},
            input.content ?? { values: {} },
          )
          if ('issues' in checked) return { kind: 'invalid' as const, issues: checked.issues }
          const [row] = await tx
            .insert(records)
            .values({
              siteId,
              typeId: type.id,
              slug: input.slug,
              title: input.title,
              draft: checked.content,
              position: (own?.last ?? -1) + 1,
            })
            .returning({ id: records.id })
          if (!row) throw new Error('База не вернула созданную запись')
          await checkMedia(tx, siteId, type.fields, checked.content)
          return { kind: 'saved' as const, record: await viewAfter(tx, row.id, type) }
        }),
      )
    },

    /** Черновик записи. На сайте ничего не меняется */
    saveDraft(siteId: string, id: string, input: RecordDraftSave) {
      return refusing(() =>
        db.transaction(async (tx) => {
          const found = await lockedRecord(tx, siteId, id)
          if (!found) return { kind: 'missing' as const }
          const { row, type } = found
          if (stale(row, input.updatedAt)) return { kind: 'changed' as const }
          const sent = input.content.values
          const removed = [...new Set([...Object.keys(sent), ...(input.cleared ?? [])])].flatMap(
            (name) =>
              !type.fields.some((field) => field.name === name) &&
              Object.hasOwn(row.draft.values, name) &&
              stableJson(sent[name]) !== stableJson(row.draft.values[name])
                ? [
                    {
                      path: `content.values.${name}`,
                      message: `Поле «${name}» убрали из типа. Правку сохранить нельзя`,
                    },
                  ]
                : [],
          )
          if (removed.length) return { kind: 'removed' as const, issues: removed }
          const checked = await checkedDraft(
            tx,
            siteId,
            type.fields,
            row.draft.values,
            input.content,
          )
          if ('issues' in checked) return { kind: 'invalid' as const, issues: checked.issues }
          await tx
            .update(records)
            .set({ title: input.title, draft: checked.content, updatedAt: new Date() })
            .where(eq(records.id, id))
          await checkMedia(tx, siteId, type.fields, checked.content)
          return { kind: 'saved' as const, record: await viewAfter(tx, id, type) }
        }),
      )
    },

    /**
     * Публикация: обязательные поля заполнены, картинки на месте. На сайт уходит копия черновика
     * целиком — и со значениями удалённых полей: вернут поле, вернётся и оно
     */
    publish(siteId: string, id: string, expected?: string) {
      return db.transaction(async (tx) => {
        // Перенос раздела решает по публикации, помнить ли прежний адрес записи: ждём его конца
        await lockPageTree(tx, siteId)
        const found = await lockedRecord(tx, siteId, id)
        if (!found) return { kind: 'missing' as const }
        const { row, type } = found
        if (stale(row, expected)) return { kind: 'changed' as const }
        const content = knownContent(type.fields, row.draft)
        const values = await withoutDeletedRelations(tx, siteId, type.fields, content.values)
        const issues = [
          ...dotted(recordValueIssues(type.fields, values, 'publish').issues),
          ...(await missingMediaIssues(tx, siteId, content)),
        ]
        if (issues.length > 0) return { kind: 'refused' as const, issues }
        await tx
          .update(records)
          .set({
            published: sql`${records.draft}`,
            publishedTitle: sql`${records.title}`,
            publishedAt: new Date(),
          })
          .where(eq(records.id, id))
        return { kind: 'saved' as const, record: await viewAfter(tx, id, type) }
      })
    },

    /**
     * Снять с сайта: черновик остаётся. wasPublished — на сайте что-то поменялось. Адрес запоминаем:
     * запись могут перенести и опубликовать снова, и со старого посетители должны попасть на неё
     */
    unpublish(siteId: string, id: string, expected: string | undefined, deps: LinkDeps) {
      return db.transaction(async (tx) => {
        await lockPageTree(tx, siteId)
        const found = await lockedRecord(tx, siteId, id)
        if (!found) return { kind: 'missing' as const }
        if (stale(found.row, expected)) return { kind: 'changed' as const }
        const uses = await leavingConflict(tx, siteId, { ids: [id] }, 'снять её с сайта', deps)
        if (uses) return { kind: 'used' as const, uses }
        const open = (await recordAddresses(tx, siteId)).filter(
          ({ record, live }) => record === id && live,
        )
        await rememberRecordAddresses(tx, siteId, open)
        await tx
          .update(records)
          .set({ published: null, publishedTitle: null, publishedAt: null })
          .where(eq(records.id, id))
        return {
          kind: 'saved' as const,
          record: await viewAfter(tx, id, found.type),
          wasPublished: found.row.published !== null,
        }
      })
    },

    /** Какой адрес сменит запись — для диалога. Ничего не записывает */
    async previewMove(siteId: string, id: string, slug: string) {
      const [row] = await db
        .select({ title: records.title, slug: records.slug, typeId: records.typeId })
        .from(records)
        .where(recordIs(siteId, id))
      const type = row && (await recordTypesOf(db, siteId)).find((item) => item.id === row.typeId)
      if (!row || !type) return { kind: 'missing' as const }
      if (slug === row.slug) return { kind: 'moves' as const, moves: [] }
      const problem = await sameSlug(db, type, slug)
      if (problem) return problem
      if (!type.section) return { kind: 'moves' as const, moves: [] }
      const occupied = await outline(db, siteId)
      const plan = planRecordMoves(occupied, [placementOf(type.section.slug, id, row, slug)])
      return plan.ok
        ? { kind: 'moves' as const, moves: moveViews(plan.moves, occupied) }
        : problemOf(plan)
    },

    /** Меняет адрес записи: сразу и на сайте, со всеми ссылками на неё */
    move(
      siteId: string,
      id: string,
      { slug, from, updatedAt: expected }: RecordMoveInput,
      deps: MoveDeps,
    ) {
      return db.transaction(async (tx) => {
        await lockPageTree(tx, siteId)
        const rows = await lockedPages(tx, siteId)
        const found = await lockedRecord(tx, siteId, id)
        if (!found) return { kind: 'missing' as const }
        const { row, type } = found
        if (stale(row, expected)) return { kind: 'changed' as const }
        // Повтор после потерянного ответа: адрес уже тот, о котором просят
        if (from !== undefined && row.slug !== from && row.slug !== slug) {
          return { kind: 'changed' as const }
        }
        if (slug === row.slug) {
          const record = await viewAfter(tx, id, type)
          return { kind: 'moved' as const, record, moves: [], rebuild: false }
        }
        const problem = await sameSlug(tx, type, slug)
        if (problem) return problem
        const addresses = await recordAddresses(tx, siteId)
        const occupied = occupiedAddresses(rows, addresses)
        const plan = type.section
          ? planRecordMoves(occupied, [placementOf(type.section.slug, id, row, slug)])
          : ({ ok: true, moves: [] } as const)
        if (!plan.ok) return problemOf(plan)
        // Версию черновика не трогаем: открытая вкладка сохранит его без спора, как у страниц
        await tx.update(records).set({ slug }).where(eq(records.id, id))
        const rebuild = await applyMoves(tx, siteId, { rows, addresses }, plan.moves, deps)
        return {
          kind: 'moved' as const,
          record: await viewAfter(tx, id, type),
          moves: moveViews(plan.moves, occupied),
          rebuild,
        }
      })
    },

    /** Порядок записей. changed — список или порядок, который видел человек (before), уже другой */
    order(siteId: string, key: string, ids: readonly string[], before?: readonly string[]) {
      return db.transaction(async (tx) => {
        const [type] = await tx
          .select({ id: recordTypes.id })
          .from(recordTypes)
          .where(and(eq(recordTypes.siteId, siteId), eq(recordTypes.key, key)))
          .for('no key update')
        if (!type) return { kind: 'missing' as const }
        const rows = await tx
          .select({
            id: records.id,
            position: records.position,
            createdAt: records.createdAt,
            published: records.publishedAt,
          })
          .from(records)
          .where(eq(records.typeId, type.id))
          .orderBy(asc(records.id))
          .for('no key update')
        if (before && rows.toSorted(byPosition).some((row, index) => row.id !== before[index])) {
          return { kind: 'changed' as const }
        }
        const position = new Map(ids.map((id, index) => [id, index]))
        if (rows.length !== ids.length || rows.some((row) => !position.has(row.id))) {
          return { kind: 'changed' as const }
        }
        const moved = rows.filter((row) => position.get(row.id) !== row.position)
        if (moved.length > 0) {
          // Одним запросом: у типа до 500 записей
          const list = JSON.stringify(moved.map((row) => [row.id, position.get(row.id)]))
          await tx.execute(sql`
            update ${records} set position = (item.value->>1)::int
            from jsonb_array_elements(${list}::jsonb) as item
            where ${records.id} = (item.value->>0)::uuid`)
        }
        return {
          kind: 'ordered' as const,
          rebuild: moved.length > 0 && rows.some((row) => row.published !== null),
        }
      })
    },

    /** Удаляет запись. Связи на неё остаются в других записях и молча пропускаются */
    remove(siteId: string, id: string, deps: LinkDeps) {
      return db.transaction(async (tx) => {
        await lockPageTree(tx, siteId)
        const found = await lockedRecord(tx, siteId, id)
        if (!found) return { kind: 'missing' as const }
        const leaving = { ids: [id], gone: [id] }
        const uses = await leavingConflict(tx, siteId, leaving, 'удалить её', deps)
        if (uses) return { kind: 'used' as const, uses }
        await tx.delete(records).where(eq(records.id, id))
        return { kind: 'removed' as const, wasPublished: found.row.published !== null }
      })
    },
  }
}

const placementOf = (
  section: string,
  id: string,
  row: { title: string; slug: string },
  slug: string,
) => ({ id, title: row.title, from: `${section}/${row.slug}`, to: `${section}/${slug}` })

/** Такая же своя часть адреса у другой записи типа — и когда раздела, а с ним и адресов, нет */
async function sameSlug(db: Db | Tx, type: StoredRecordType, slug: string) {
  const [other] = await db
    .select({ title: records.title })
    .from(records)
    .where(and(eq(records.typeId, type.id), eq(records.slug, slug)))
  if (!other) return undefined
  const address = type.section ? `${type.section.slug}/${slug}` : slug
  return problemOf({
    reason: 'taken',
    field: 'segment',
    address,
    message: `Адрес /${address}/ занят записью «${other.title}»: выберите другой`,
  })
}

/** Почему новой записи этот адрес не подходит, или undefined. Звать под lockPageTree */
async function addressProblem(
  tx: Tx,
  siteId: string,
  type: StoredRecordType,
  slug: string,
  title: string,
) {
  const same = await sameSlug(tx, type, slug)
  if (same || !type.section) return same
  const to = `${type.section.slug}/${slug}`
  const occupied = occupiedAddresses(await lockedPages(tx, siteId), [])
  const plan = planRecordMoves(occupied, [{ id: '', title, from: null, to }])
  return plan.ok ? undefined : problemOf(plan)
}
