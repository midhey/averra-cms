import {
  type AddressEntry,
  changedFieldKinds,
  collectMediaRefs,
  knownFields,
  knownRecordValues,
  type NewRecordType,
  PageSlug,
  planRecordMoves,
  RECORD_LIMITS,
  type RecordContent,
  type RecordField,
  type RecordTypeSave,
  recordPresetFields,
  recordPresets,
  recordSectionContent,
  recordSectionIssue,
  recordTemplateContent,
  recordTemplateSlug,
  stableJson,
  withoutMedia,
} from '@averra/schema'
import { and, asc, count, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm'
import type { Db } from '../../db/client'
import { pages, records, recordTypes, sites } from '../../db/schema'
import type { Issue } from '../../errors'
import type { Tx } from '../../mail/outbox'
import { mediaTypesForSite } from '../shared/media-library'
import { ordinaryPage } from '../shared/pages'
import {
  formerRecordAddresses,
  type RecordAddress,
  recordAddresses,
} from '../shared/record-addresses'
import {
  byPosition,
  pagesLive,
  readRecordFields,
  recordTypesOf,
  type StoredRecordType,
} from '../shared/stored-records'
import type { LinkDeps } from '../sites/link-uses'
import {
  applyMoves,
  lockedPages,
  lockLinkedRecords,
  lockPageTree,
  type MoveDeps,
  moveViews,
  type OccupiedAddress,
  occupiedAddresses,
  outline,
  problemOf,
  rememberRecordAddresses,
} from '../sites/move'
import { leavingConflict } from './leaving'

// Типы записей: настройки действуют сразу, без черновика. Всё, что меняет адреса, — под общей
// блокировкой адресов сайта и тем же переносом, что у страниц (sites/move.ts)

/** Тип для админки и MCP */
export type RecordTypeView = {
  key: string
  title: string
  /** Слово для «Добавить…»: «услугу» */
  accusative: string
  /** Страница раздела. published — она на сайте */
  section: { slug: string; title: string; published: boolean } | null
  ownPages: boolean
  fields: RecordField[]
  /** Шаблон страницы записи: открывается в редакторе страниц по этому адресу */
  template: { slug: string; published: boolean }
  /** Сколько записей всего и сколько из них опубликовано */
  records: number
  publishedRecords: number
  /** Страницы записей этого типа выходят на сайт: раздел и шаблон опубликованы */
  pagesLive: boolean
  /** Версия настроек: её присылают при сохранении */
  updatedAt: string
}

async function viewsOf(db: Db | Tx, siteId: string): Promise<RecordTypeView[]> {
  const types = await recordTypesOf(db, siteId)
  const counts = await db
    .select({ typeId: records.typeId, all: count(), published: count(records.published) })
    .from(records)
    .where(eq(records.siteId, siteId))
    .groupBy(records.typeId)
  const byType = new Map(counts.map((row) => [row.typeId, row]))
  return types.map((type) => ({
    key: type.key,
    title: type.title,
    accusative: type.accusative,
    section: type.section && {
      slug: type.section.slug,
      title: type.section.title,
      published: type.section.publishedTitle !== null,
    },
    ownPages: type.ownPages,
    fields: type.fields,
    template: { slug: type.template.slug, published: type.template.published },
    records: byType.get(type.id)?.all ?? 0,
    publishedRecords: byType.get(type.id)?.published ?? 0,
    pagesLive: pagesLive(type),
    updatedAt: type.updatedAt.toISOString(),
  }))
}

const refused = (message: string, issues: Issue[] = []) => ({
  kind: 'refused' as const,
  message,
  issues,
})
const taken = (message: string) => refused(message, [{ path: 'section', message }])

/** Новый раздел типа: страница, которая может им быть, или отказ. slug null — раздела нет */
async function sectionFor(db: Db | Tx, siteId: string, slug: string | null, typeId?: string) {
  if (slug === null) return { page: null }
  const issue = recordSectionIssue(slug)
  if (issue) return taken(issue)
  const [page] = await db
    .select({
      id: pages.id,
      slug: pages.slug,
      published: isNotNull(pages.published).mapWith(Boolean),
      typeId: recordTypes.id,
      typeTitle: recordTypes.title,
    })
    .from(pages)
    .leftJoin(recordTypes, eq(recordTypes.sectionPageId, pages.id))
    .where(and(eq(pages.siteId, siteId), eq(pages.slug, slug), ordinaryPage))
  if (!page) return taken(`Страницы /${slug}/ нет: возможно, её удалили или перенесли`)
  if (page.typeId !== null && page.typeId !== typeId) {
    return taken(`Страница /${slug}/ — уже раздел типа «${page.typeTitle}»: выберите другую`)
  }
  return { page }
}

/**
 * Адреса записей типа, если его разделом станет страница section. Раздела сейчас нет — прежним
 * считается последний адрес записи: ссылки сайта ведут на него. Занят уже другой страницей или
 * записью — ссылки теперь её
 */
async function placements(
  db: Db | Tx,
  siteId: string,
  {
    addresses,
    occupied,
  }: { addresses: readonly RecordAddress[]; occupied: readonly AddressEntry[] },
  own: readonly { id: string; slug: string; title: string }[],
  section: string,
) {
  const current = new Map(addresses.map((address) => [address.record, address.slug]))
  if (own.some(({ id }) => !current.has(id))) {
    const taken = new Set(occupied.map(({ slug }) => slug))
    for (const { record, from } of await formerRecordAddresses(db, siteId)) {
      if (!current.has(record) && !taken.has(from)) current.set(record, from)
    }
  }
  return own.map(({ id, slug, title }) => ({
    id,
    title,
    from: current.get(id) ?? null,
    to: `${section}/${slug}`,
  }))
}

const recordsOfType = (db: Db | Tx, typeId: string) =>
  db
    .select({
      id: records.id,
      slug: records.slug,
      title: records.title,
      published: isNotNull(records.published).mapWith(Boolean),
    })
    .from(records)
    .where(eq(records.typeId, typeId))
    .orderBy(asc(records.id))

/**
 * Записи, где с новыми полями типа показалось значение, которого раньше не было видно: поле удалили и
 * вернули с тем же ключом.
 *
 * Черновик получает новую версию: кто открыл запись без поля, прислал бы её без значения, и оно
 * стёрлось бы; с новой версией он получит «изменили в другом месте». Картинки, которые за это время
 * удалили из медиатеки, из вернувшихся значений убираются: с ними запись не сохранить и не
 * опубликовать, а файла уже нет
 */
async function renewRevealed(
  tx: Tx,
  siteId: string,
  typeId: string,
  before: readonly RecordField[],
  after: readonly RecordField[],
) {
  if (stableJson(before) === stableJson(after)) return
  const drafts = await tx
    .select({ id: records.id, draft: records.draft, published: records.published })
    .from(records)
    .where(eq(records.typeId, typeId))
    .orderBy(asc(records.id))
    .for('update')
  const reveals = (content: RecordContent | null) => {
    if (!content) return false
    const seen = knownRecordValues(after, knownRecordValues(before, content.values))
    return stableJson(knownRecordValues(after, content.values)) !== stableJson(seen)
  }
  await dropDeletedMedia(
    tx,
    siteId,
    after,
    drafts.filter(({ draft, published }) => reveals(draft) || reveals(published)),
  )
  const revealed = drafts.filter(({ draft }) => reveals(draft))
  if (revealed.length === 0) return
  await tx
    .update(records)
    // Правка и настройки могли попасть в одну миллисекунду, а версия должна стать другой
    .set({
      updatedAt: sql`greatest(${new Date().toISOString()}::timestamptz, ${records.updatedAt} + interval '1 millisecond')`,
    })
    .where(
      inArray(
        records.id,
        revealed.map(({ id }) => id),
      ),
    )
}

async function dropDeletedMedia(
  tx: Tx,
  siteId: string,
  fields: readonly RecordField[],
  rows: readonly { id: string; draft: RecordContent; published: RecordContent | null }[],
) {
  const ids = rows.flatMap(({ draft, published }) =>
    [draft, published].flatMap((content) =>
      collectMediaRefs(knownRecordValues(fields, content?.values)).map((ref) => ref.mediaId),
    ),
  )
  if (ids.length === 0) return
  // Удаление картинки берёт ту же строку: до конца транзакции проверенные не пропадут
  await tx.select({ id: sites.id }).from(sites).where(eq(sites.id, siteId)).for('key share')
  const found = await mediaTypesForSite(tx, siteId, ids)
  const gone = new Set(ids.filter((id) => !found.has(id)))
  if (gone.size === 0) return
  const kept = (content: RecordContent): RecordContent => ({
    ...content,
    values: withoutMedia(content.values, gone) as RecordContent['values'],
  })
  for (const { id, draft, published } of rows) {
    await tx
      .update(records)
      .set({ draft: kept(draft), published: published && kept(published) })
      .where(eq(records.id, id))
  }
}

/**
 * Шаблоны типам, у которых их нет. Прежняя версия Averra о типах не знает: для неё шаблон — обычная
 * страница, и после возврата на неё его могли удалить. Без шаблона тип не показать и не открыть
 */
export async function restoreRecordTemplates(db: Db) {
  const orphans = await db
    .select({ type: recordTypes })
    .from(recordTypes)
    .leftJoin(pages, eq(pages.recordTypeId, recordTypes.id))
    .where(isNull(pages.id))
  for (const { type } of orphans) {
    await db
      .insert(pages)
      .values(templatePage(type.siteId, { ...type, fields: readRecordFields(type.fields) }))
      .onConflictDoNothing()
  }
  return orphans.length
}

/** Черновик шаблона страницы записи — строка в таблице страниц */
const templatePage = (
  siteId: string,
  { id, key, title, fields }: { id: string; key: string; title: string; fields: RecordField[] },
) => ({
  siteId,
  slug: recordTemplateSlug(key),
  title: `Шаблон страницы: ${title}`,
  draft: recordTemplateContent({ key, title, fields }),
  recordTypeId: id,
})

/**
 * Записи, чьи страницы уйдут с сайта от новых настроек типа: ids — сейчас открытые, gone — все, у кого
 * не станет самого адреса. Новый раздел опубликован — страницы переезжают вместе со ссылками на них
 */
function leavingRecords(
  type: StoredRecordType,
  next: RecordTypeSave,
  sectionOnSite: boolean,
  addresses: readonly RecordAddress[],
) {
  if (!type.ownPages || !type.section) return { ids: [] }
  const noPages = !next.ownPages || next.section === null
  if (!noPages && (next.section === type.section.slug || sectionOnSite)) return { ids: [] }
  return {
    ids: addresses.flatMap(({ live, record }) => (live ? [record] : [])),
    gone: noPages ? addresses.map(({ record }) => record) : [],
  }
}

export function recordTypesRepo(db: Db) {
  const typeOf = async (executor: Db | Tx, siteId: string, key: string) =>
    (await recordTypesOf(executor, siteId)).find((type) => type.key === key)

  /** Связь ведёт на тип этого сайта. Та, что уже была, остаётся: её тип могли удалить позже */
  function relationIssues(
    before: readonly RecordField[],
    after: readonly RecordField[],
    keys: ReadonlySet<string>,
  ): Issue[] {
    const known = new Set(
      before.flatMap((field) =>
        field.type === 'relation' ? [`${field.name}:${field.recordType}`] : [],
      ),
    )
    return after.flatMap((field, index) =>
      field.type !== 'relation' ||
      keys.has(field.recordType) ||
      known.has(`${field.name}:${field.recordType}`)
        ? []
        : [
            {
              path: `fields.${index}.recordType`,
              message: `Типа записей «${field.recordType}» на сайте нет: выберите другой`,
            },
          ],
    )
  }

  return {
    list: (siteId: string) => viewsOf(db, siteId),

    async find(siteId: string, key: string) {
      return (await viewsOf(db, siteId)).find((type) => type.key === key)
    },

    /**
     * Тип из предустановки вместе с шаблоном страницы записи и, если просили, страницей раздела —
     * всё черновиками. Адрес раздела занят обычной страницей — она и становится разделом, как есть
     */
    create(siteId: string, input: NewRecordType) {
      return db.transaction(async (tx) => {
        await lockPageTree(tx, siteId)
        const existing = await recordTypesOf(tx, siteId)
        const preset =
          input.preset === 'custom'
            ? { key: input.key, title: input.title, accusative: input.accusative }
            : recordPresets[input.preset]
        const { key, title, accusative } = preset
        if (existing.some((type) => type.key === key)) {
          const message = `Тип с ключом «${key}» уже есть`
          return refused(message, [{ path: 'key', message }])
        }
        if (existing.length >= RECORD_LIMITS.types) {
          return refused(`Типов записей на сайте может быть до ${RECORD_LIMITS.types}`)
        }
        const fields = recordPresetFields(input.preset, new Set(existing.map((type) => type.key)))
        const [legacy] = await tx
          .select({ title: pages.title })
          .from(pages)
          .where(and(eq(pages.siteId, siteId), eq(pages.slug, recordTemplateSlug(key))))
        if (legacy) {
          const message = `Адрес «${recordTemplateSlug(key)}» нужен шаблону типа, а его занимает страница «${legacy.title}». Перенесите её на другой адрес`
          return refused(message, [{ path: 'key', message }])
        }
        // Раздел проверяем до первой вставки: отказ не должен оставить половину
        let section: { id: string; created: boolean } | null = null
        if (input.createSection) {
          const [page] = await tx
            .select({ id: pages.id })
            .from(pages)
            .where(and(eq(pages.siteId, siteId), eq(pages.slug, key)))
          if (page) {
            const found = await sectionFor(tx, siteId, key)
            if ('kind' in found) return found
            section = { id: page.id, created: false }
          } else {
            const slug = PageSlug.safeParse(key)
            const issue = slug.success ? recordSectionIssue(key) : slug.error.issues[0]?.message
            if (issue) return refused(issue, [{ path: 'key', message: issue }])
            const [created] = await tx
              .insert(pages)
              .values({
                siteId,
                slug: key,
                title,
                draft: recordSectionContent({ key, title, fields }),
              })
              .returning({ id: pages.id })
            if (!created) throw new Error('База не вернула страницу раздела')
            section = { id: created.id, created: true }
          }
        }
        const [last] = await tx
          .select({
            position: sql<number>`coalesce(max(${recordTypes.position}), -1)`.mapWith(Number),
          })
          .from(recordTypes)
          .where(eq(recordTypes.siteId, siteId))
        const [type] = await tx
          .insert(recordTypes)
          .values({
            siteId,
            key,
            title,
            accusative,
            sectionPageId: section?.id ?? null,
            fields,
            position: (last?.position ?? -1) + 1,
          })
          .returning({ id: recordTypes.id })
        if (!type) throw new Error('База не вернула тип записей')
        await tx.insert(pages).values(templatePage(siteId, { id: type.id, key, title, fields }))
        return {
          kind: 'created' as const,
          key,
          section: section && { slug: key, created: section.created },
        }
      })
    },

    /** Какие адреса сменит другой раздел — для диалога. Ничего не записывает */
    async previewSection(siteId: string, key: string, slug: string | null) {
      const type = await typeOf(db, siteId, key)
      if (!type) return { kind: 'missing' as const }
      const found = await sectionFor(db, siteId, slug, type.id)
      if ('kind' in found) return found
      if (!found.page || found.page.id === type.section?.id) {
        return { kind: 'moves' as const, moves: [] }
      }
      const occupied = await outline(db, siteId)
      const plan = planRecordMoves(
        occupied,
        await placements(
          db,
          siteId,
          { addresses: await recordAddresses(db, siteId), occupied },
          await recordsOfType(db, type.id),
          found.page.slug,
        ),
      )
      return plan.ok
        ? { kind: 'moves' as const, moves: moveViews(plan.moves, occupied) }
        : problemOf(plan)
    },

    /**
     * Настройки типа целиком. changed — их поменяли после того, как человек их открыл. rebuild — на
     * сайте что-то поменялось
     */
    save(siteId: string, key: string, input: RecordTypeSave, deps: MoveDeps & LinkDeps) {
      return db.transaction(async (tx) => {
        await lockPageTree(tx, siteId)
        const type = await typeOf(tx, siteId, key)
        if (!type) return { kind: 'missing' as const }
        const moving = input.section !== (type.section?.slug ?? null)
        // Порядок блокировок — из lockPageTree: страницы раньше типа
        // Первая публикация раздела или шаблона могла открыть записи после чтения типа.
        const closing = type.ownPages && !input.ownPages
        const rows = moving || closing ? await lockedPages(tx, siteId) : []
        const [locked] = await tx
          .select({ updatedAt: recordTypes.updatedAt })
          .from(recordTypes)
          .where(eq(recordTypes.id, type.id))
          .for('no key update')
        if (
          input.updatedAt !== undefined &&
          locked?.updatedAt.getTime() !== Date.parse(input.updatedAt)
        ) {
          return { kind: 'changed' as const }
        }
        const own = await recordsOfType(tx, type.id)
        const types = await recordTypesOf(tx, siteId)
        const issues = [
          ...relationIssues(type.fields, input.fields, new Set(types.map((item) => item.key))),
          ...(own.length > 0
            ? changedFieldKinds(type.fields, input.fields, type.knownFields)
            : []
          ).map(({ path, message }) => ({ path: path.join('.'), message })),
        ]
        const [first] = issues
        if (first) return refused(first.message, issues)
        const found = await sectionFor(tx, siteId, input.section, type.id)
        if ('kind' in found) return found

        if (found.page && (moving || input.sectionPage) && found.page.id !== input.sectionPage) {
          return taken(
            'Страница раздела изменилась. Обновите страницу админки и выберите раздел заново',
          )
        }

        let occupied: OccupiedAddress[] = []
        let moves: ReturnType<typeof moveViews> = []
        const addresses = await recordAddresses(tx, siteId)
        const ownAddresses = addresses.filter(({ typeId }) => typeId === type.id)
        if (moving && found.page) {
          occupied = occupiedAddresses(rows, addresses)
          const plan = planRecordMoves(
            occupied,
            await placements(tx, siteId, { addresses, occupied }, own, found.page.slug),
          )
          if (!plan.ok) return problemOf(plan)
          moves = moveViews(plan.moves, occupied)
        }
        const leaving = leavingRecords(type, input, found.page?.published === true, ownAddresses)
        if (moves.length > 0) await lockLinkedRecords(tx, siteId)
        const uses = await leavingConflict(tx, siteId, leaving, 'снять её с сайта', deps)
        if (uses) return { kind: 'used' as const, uses }
        // Отказов дальше нет: возврат отказа транзакцию не откатывает, и записанное до него осталось бы
        // Без раздела адресов у записей нет вовсе: помним все, чтобы новый раздел поправил и ссылки
        if (!found.page) await rememberRecordAddresses(tx, siteId, ownAddresses)
        else if (!input.ownPages) {
          await rememberRecordAddresses(
            tx,
            siteId,
            ownAddresses.filter(({ live }) => live),
          )
        }
        await renewRevealed(tx, siteId, type.id, type.fields, input.fields)
        await tx
          .update(recordTypes)
          .set({
            title: input.title,
            accusative: input.accusative,
            sectionPageId: found.page?.id ?? null,
            ownPages: input.ownPages,
            fields: input.fields,
            // Записей нет — нет и старых значений: ключи снова свободны
            knownFields: own.length > 0 ? knownFields(type.knownFields, input.fields) : [],
            updatedAt: new Date(),
          })
          .where(eq(recordTypes.id, type.id))
        const moved = await applyMoves(
          tx,
          siteId,
          { rows, addresses },
          moves.map(({ published: _onSite, ...move }) => move),
          deps,
        )
        return {
          kind: 'saved' as const,
          moves,
          rebuild: moved || own.some((record) => record.published),
        }
      })
    },

    /** Порядок типов в меню. false — список типов уже другой */
    order(siteId: string, keys: readonly string[], before?: readonly string[]) {
      return db.transaction(async (tx) => {
        const rows = await tx
          .select({
            id: recordTypes.id,
            key: recordTypes.key,
            position: recordTypes.position,
            createdAt: recordTypes.createdAt,
          })
          .from(recordTypes)
          .where(eq(recordTypes.siteId, siteId))
          .orderBy(asc(recordTypes.id))
          .for('no key update')
        if (before && rows.toSorted(byPosition).some((row, index) => row.key !== before[index])) {
          return false
        }
        const position = new Map(keys.map((key, index) => [key, index]))
        if (rows.length !== keys.length || rows.some((row) => !position.has(row.key))) return false
        for (const row of rows) {
          await tx
            .update(recordTypes)
            .set({ position: position.get(row.key) ?? 0 })
            .where(eq(recordTypes.id, row.id))
        }
        return true
      })
    },

    /** Удаляет тип без записей вместе с шаблоном. Страница раздела остаётся обычной страницей */
    remove(siteId: string, key: string) {
      return db.transaction(async (tx) => {
        await lockPageTree(tx, siteId)
        const type = await typeOf(tx, siteId, key)
        if (!type) return { kind: 'missing' as const }
        const own = await recordsOfType(tx, type.id)
        if (own.length > 0) {
          return refused(
            `У типа «${type.title}» есть записи (${own.length}). Удалите их, тогда можно будет удалить и тип`,
          )
        }
        await tx.delete(recordTypes).where(eq(recordTypes.id, type.id))
        return { kind: 'removed' as const }
      })
    },
  }
}
