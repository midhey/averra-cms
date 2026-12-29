import { type AddressEntry, type PageMove, pageSegment, parentPageSlug } from '@averra/schema'
import { and, asc, desc, eq, inArray, isNotNull, type SQL, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import type { Db } from '../../db/client'
import { pages, recordMoves, records, recordTypes } from '../../db/schema'
import type { Tx } from '../../mail/outbox'

// Адреса записей: нынешние, прежние и то, что по ним открывается. Адрес складывается из раздела типа и
// записи, поэтому таблицы читаются вместе

const section = alias(pages, 'section')
const template = alias(pages, 'template')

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
export async function publishedRecordMoves(db: Db | Tx, siteId: string): Promise<PageMove[]> {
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
