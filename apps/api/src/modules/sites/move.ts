import {
  type AddressEntry,
  draftVersion,
  findRedirect,
  isInsidePage,
  type PageMoveInput,
  type PageMovePlan,
  type PageMoveProblem,
  type PlannedPageMove,
  pageMoveLock,
  planPageMove,
  planPageRemoval,
  type Redirect,
  siteLinkMover,
} from '@averra/schema'
import { and, asc, count, eq, inArray, like, or, sql } from 'drizzle-orm'
import type { Db } from '../../db/client'
import { pageMoves, pages, recordMoves, records, recordTypes, sites } from '../../db/schema'
import type { Tx } from '../../mail/outbox'
import { placeDefinitions } from '../custom-blocks/repo'
import type { LearnForSite } from '../shared/learn-for-site'
import { pageAddresses, publishedPageMoves } from '../shared/page-moves'
import { ordinaryPage } from '../shared/pages'
import {
  formerRecordAddresses,
  type RecordAddress,
  recordAddresses,
} from '../shared/record-addresses'
import { effectiveSiteUrl } from '../shared/site-url'
import { readRecordFields } from '../shared/stored-records'
import { readStoredSettings } from '../shared/stored-settings'
import { type LinkDeps, linksConflict } from './link-uses'

// Перенос страниц между разделами и подъём вложенных при удалении раздела. Записи живут внутри
// страницы своего раздела и переезжают вместе с ней. Одна транзакция: адреса, прежние адреса
// (page_moves и record_moves) и ссылки сайта меняются вместе или не меняются вовсе

/** Строка «было → станет»: published — страница на сайте, и посетители увидят новый адрес сразу */
export type PageMoveView = PlannedPageMove & { published: boolean }

export type MoveDeps = {
  /** Адрес установки (SITE_URL): по нему узнаются полные ссылки на свой сайт */
  siteUrl: string | undefined
  /** Ссылки обучения на страницы сайта (оферта, форма репетитора): их правит модуль Learn */
  learn: Pick<LearnForSite, 'moveLinks'>
}

/**
 * Блокировка адресов сайта: её берут создание, перенос и удаление страниц и записей, поэтому раздел
 * не исчезнет между проверкой «раздел есть» и вставкой вложенной страницы, а страница и запись не
 * займут один адрес. Порядок один у всех: дерево → таблица страниц → строки страниц → типы записей →
 * записи → строка сайта. Таблицу берём сразу в том режиме, в
 * каком будем писать: загрузка шаблона держит её целиком, и ждать её надо до первой строки, иначе
 * две транзакции ждали бы друг друга
 */
export async function lockPageTree(tx: Tx, siteId: string) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`page-tree:${siteId}`}, 0))`)
  await tx.execute(sql`lock table ${pages} in row exclusive mode`)
}

/** Черновик пустой строкой не меняется: undefined — в базе всё уже как надо */
const changed = <T>(before: T, after: T) => (before === after ? undefined : after)

/**
 * Страницы сайта под блокировкой: по id, чтобы два переноса брали строки в одном порядке. Вместе с
 * шаблонами записей: их адреса не меняются, а ссылки в блоках — да
 */
export const lockedPages = (tx: Tx, siteId: string) =>
  tx.select().from(pages).where(eq(pages.siteId, siteId)).orderBy(asc(pages.id)).for('update')
type PageRow = Awaited<ReturnType<typeof lockedPages>>[number]

/** Занятый адрес: страница или запись. onSite — по нему сейчас что-то открывается */
export type OccupiedAddress = AddressEntry & { onSite: boolean; id: string }

/** Все занятые адреса сайта: страницы (без шаблонов — у них адресов нет) и записи */
export const occupiedAddresses = (
  rows: readonly (Pick<PageRow, 'id' | 'slug' | 'title' | 'recordTypeId'> & {
    published: unknown
  })[],
  addresses: readonly RecordAddress[],
  /** Страницы-разделы типов (sectionPages): нужны там, где переезжают страницы */
  sections: ReadonlySet<string> = new Set(),
): OccupiedAddress[] => [
  ...rows.flatMap(({ id, slug, title, published, recordTypeId }) =>
    recordTypeId === null
      ? [{ id, slug, title, onSite: published !== null, section: sections.has(id) }]
      : [],
  ),
  ...addresses.map(({ slug, title, record, live }) => ({
    id: record,
    slug,
    title,
    record,
    onSite: live,
  })),
]

/** Страницы, которые служат разделами типов записей */
export async function sectionPages(db: Db | Tx, siteId: string): Promise<Set<string>> {
  const rows = await db
    .select({ id: recordTypes.sectionPageId })
    .from(recordTypes)
    .where(eq(recordTypes.siteId, siteId))
  return new Set(rows.flatMap(({ id }) => (id === null ? [] : [id])))
}

export const moveViews = (
  moves: readonly PlannedPageMove[],
  occupied: readonly OccupiedAddress[],
): PageMoveView[] => {
  const onSite = new Set(occupied.flatMap((entry) => (entry.onSite ? [entry.slug] : [])))
  return moves.map((move) => ({ ...move, published: onSite.has(move.from) }))
}

/**
 * Записи, в которых могут быть ссылки на сайт: в полях-ссылках и canonical. Остальные не трогаем и не
 * блокируем: на сайте их бывают тысячи. Звать до блокировки строки сайта: сохранение черновика записи
 * держит запись и ждёт сайт, в обратном порядке они ждали бы друг друга
 */
export const lockLinkedRecords = (tx: Tx, siteId: string) => {
  const has = (column: typeof records.draft | typeof records.published) =>
    or(like(sql`${column}::text`, '%"href"%'), like(sql`${column}::text`, '%"canonical"%'))
  return tx
    .select({
      id: records.id,
      draft: records.draft,
      published: records.published,
      fields: recordTypes.fields,
    })
    .from(records)
    .innerJoin(recordTypes, eq(recordTypes.id, records.typeId))
    .where(and(eq(records.siteId, siteId), or(has(records.draft), has(records.published))))
    .orderBy(asc(records.id))
    .for('no key update', { of: records })
}

/**
 * Запоминает нынешние адреса записей, страницы которых уходят с сайта: запись сняли, у типа выключили
 * свои страницы или убрали раздел. Без этого следующая смена адреса не знала бы, что по нему
 * открывалась запись, и после возвращения на сайт он отвечал бы 404. Пока запись не на сайте, строка
 * ни на что не влияет (movedRecordSlug). Адрес, по которому запись ещё не открывалась, нужен только
 * ссылкам: чужой прежний адрес он не занимает
 */
export async function rememberRecordAddresses(
  tx: Tx,
  siteId: string,
  addresses: readonly RecordAddress[],
) {
  const movedAt = new Date()
  const rowsOf = (list: readonly RecordAddress[]) =>
    list.map(({ slug, record }) => ({ siteId, from: slug, recordId: record, movedAt }))
  const open = addresses.filter(({ live }) => live)
  if (open.length > 0) {
    await tx
      .insert(recordMoves)
      .values(rowsOf(open))
      .onConflictDoUpdate({
        target: [recordMoves.siteId, recordMoves.from],
        set: { recordId: sql`excluded.record_id`, movedAt },
      })
  }
  await rememberClosed(
    tx,
    siteId,
    addresses.flatMap(({ slug, record, live }) => (live ? [] : [{ from: slug, record }])),
  )
}

/** Адрес, по которому страница или запись ещё не открывалась */
type ClosedAddress = { from: string } & ({ page: string } | { record: string })

/**
 * Запоминает прежние адреса того, чего на сайте не было. Ссылка на такой адрес остаётся в черновике,
 * который открыли до переноса и сохранили после: без этой записи она стала бы битой, когда страница
 * выйдет на сайт. Чужой прежний адрес не занимаем: по нему посетители попадают на другую страницу
 */
async function rememberClosed(tx: Tx, siteId: string, closed: readonly ClosedAddress[]) {
  if (closed.length === 0) return
  const from = closed.map((item) => item.from)
  const known = [
    ...(await tx
      .select({ from: pageMoves.from })
      .from(pageMoves)
      .where(and(eq(pageMoves.siteId, siteId), inArray(pageMoves.from, from)))),
    ...(await tx
      .select({ from: recordMoves.from })
      .from(recordMoves)
      .where(and(eq(recordMoves.siteId, siteId), inArray(recordMoves.from, from)))),
  ]
  const taken = new Set(known.map((row) => row.from))
  const free = closed.filter((item) => !taken.has(item.from))
  const pageRows = free.flatMap((item) =>
    'page' in item ? [{ siteId, from: item.from, pageId: item.page }] : [],
  )
  const recordRows = free.flatMap((item) =>
    'record' in item ? [{ siteId, from: item.from, recordId: item.record }] : [],
  )
  if (pageRows.length > 0) await tx.insert(pageMoves).values(pageRows)
  if (recordRows.length > 0) await tx.insert(recordMoves).values(recordRows)
}

/**
 * Меняет адреса и всё, что на них ссылается. Меняем версию только у исправленных
 * черновиков, иначе открытая вкладка вернёт старые ссылки. История публикаций остаётся как была. true —
 * на сайте что-то поменялось, его надо собрать заново. rows — страницы под блокировкой, addresses —
 * записи с адресами до переноса. Адрес записи складывается из раздела и своей части: их вызывающий
 * уже поменял сам, а страницы меняет эта функция. Записи может не быть среди addresses: у типа не было
 * раздела, и её прежний адрес взят из record_moves
 */
export async function applyMoves(
  tx: Tx,
  siteId: string,
  { rows, addresses }: { rows: readonly PageRow[]; addresses: readonly RecordAddress[] },
  moves: readonly PlannedPageMove[],
  { siteUrl, learn }: MoveDeps,
) {
  if (moves.length === 0) return false
  const bySlug = new Map(rows.map((row) => [row.slug, row]))
  const byRecord = new Map(addresses.map((address) => [address.record, address]))
  const isLive = ({ from, record }: PlannedPageMove) =>
    record === undefined ? bySlug.get(from)?.published != null : byRecord.get(record)?.live === true
  await renewSectionTypes(
    tx,
    moves.flatMap(({ from, record }) => {
      const page = record === undefined ? bySlug.get(from) : undefined
      return page ? [page.id] : []
    }),
  )
  const linked = await lockLinkedRecords(tx, siteId)
  const [site] = await tx
    .select({
      settings: sites.settings,
      headerPublished: sites.headerPublished,
      headerDraft: sites.headerDraft,
      footerPublished: sites.footerPublished,
      footerDraft: sites.footerDraft,
    })
    .from(sites)
    .where(eq(sites.id, siteId))
    .for('no key update')
  if (!site) throw new Error('Сайт пропал во время переноса страницы')
  const stored = readStoredSettings(site.settings)
  const mover = siteLinkMover({
    moves,
    foreign: await foreignAddresses(
      tx,
      siteId,
      moves.filter((move) => !isLive(move)),
      stored.redirects,
    ),
    siteUrl: effectiveSiteUrl(stored, siteUrl),
    customBlocks: await placeDefinitions(tx, siteId, 'any'),
  })
  let onSite = false

  // Адреса, по которым запись открывалась раньше, а сейчас она не на сайте (rememberRecordAddresses)
  const remembered = new Set(
    (await formerRecordAddresses(tx, siteId)).map(({ record, from }) => `${record} ${from}`),
  )
  const closed: ClosedAddress[] = []
  // Порядок адресов — из плана: новый к своей очереди всегда свободен (уникальный индекс проверяет
  // каждую строку сразу)
  for (const move of moves) {
    const { from, to, record } = move
    if (record !== undefined) {
      const live = isLive(move)
      if (live) onSite = true
      // По этому адресу запись не открывалась: чужой редирект с него не трогаем
      if (!live && !remembered.has(`${record} ${from}`)) {
        closed.push({ from, record })
        continue
      }
      await tx
        .insert(recordMoves)
        .values({ siteId, from, recordId: record })
        .onConflictDoUpdate({
          target: [recordMoves.siteId, recordMoves.from],
          set: { recordId: record, movedAt: new Date() },
        })
      // Раньше с этого адреса уезжала страница: теперь прежний адрес — у того, кто был тут последним
      await tx.delete(pageMoves).where(and(eq(pageMoves.siteId, siteId), eq(pageMoves.from, from)))
      continue
    }
    const row = bySlug.get(from)
    if (!row) throw new Error('План переноса разошёлся со страницами сайта')
    await tx.update(pages).set({ slug: to }).where(eq(pages.id, row.id))
    if (!row.published) {
      closed.push({ from, page: row.id })
      continue
    }
    onSite = true
    await tx
      .insert(pageMoves)
      .values({ siteId, from, pageId: row.id })
      .onConflictDoUpdate({
        target: [pageMoves.siteId, pageMoves.from],
        set: { pageId: row.id, movedAt: new Date() },
      })
    await tx
      .delete(recordMoves)
      .where(and(eq(recordMoves.siteId, siteId), eq(recordMoves.from, from)))
  }
  // По этим адресам теперь сами страницы и записи. То, чего на сайте нет, адрес не закрывает: редирект
  // с него, если он был, работает дальше
  const live = moves.some(({ record }) => record !== undefined)
    ? new Set((await recordAddresses(tx, siteId)).flatMap((item) => (item.live ? [item.slug] : [])))
    : new Set<string>()
  const targets = moves.flatMap((move) =>
    (move.record === undefined ? isLive(move) : live.has(move.to)) ? [move.to] : [],
  )
  await tx
    .delete(pageMoves)
    .where(and(eq(pageMoves.siteId, siteId), inArray(pageMoves.from, targets)))
  await tx
    .delete(recordMoves)
    .where(and(eq(recordMoves.siteId, siteId), inArray(recordMoves.from, targets)))
  const opened = new Set(targets)
  await rememberClosed(
    tx,
    siteId,
    closed.filter(({ from }) => !opened.has(from)),
  )

  for (const row of rows) {
    const draft = changed(row.draft, mover.content(row.draft))
    const published = changed(row.published, mover.content(row.published))
    if (!draft && !published) continue
    if (published) onSite = true
    await tx
      .update(pages)
      .set({
        ...(draft && {
          draft,
          updatedAt: sql`greatest(${new Date().toISOString()}::timestamptz, ${pages.updatedAt} + interval '1 millisecond')`,
        }),
        ...(published && { published }),
      })
      .where(eq(pages.id, row.id))
  }
  for (const row of linked) {
    const fields = readRecordFields(row.fields)
    const draft = changed(row.draft, mover.record(row.draft, fields))
    const published = changed(row.published, mover.record(row.published, fields))
    if (!draft && !published) continue
    if (published) onSite = true
    await tx
      .update(records)
      .set({
        ...(draft && {
          draft,
          updatedAt: sql`greatest(${new Date().toISOString()}::timestamptz, ${records.updatedAt} + interval '1 millisecond')`,
        }),
        ...(published && { published }),
      })
      .where(eq(records.id, row.id))
  }

  const headerPublished = changed(site.headerPublished, mover.header(site.headerPublished))
  const headerDraft = changed(site.headerDraft, mover.header(site.headerDraft))
  const footerPublished = changed(site.footerPublished, mover.footer(site.footerPublished))
  const footerDraft = changed(site.footerDraft, mover.footer(site.footerDraft))
  const settings = changed(site.settings, mover.settings(site.settings, opened))
  const patch = {
    ...(headerPublished && { headerPublished }),
    ...(headerDraft && { headerDraft }),
    ...(footerPublished && { footerPublished }),
    ...(footerDraft && { footerDraft }),
    ...(settings && { settings }),
  }
  if (Object.keys(patch).length > 0) {
    await tx.update(sites).set(patch).where(eq(sites.id, siteId))
    // Редиректы сервер читает из базы, а страница политики, robots.txt и шапка — в сборке
    if (headerPublished || footerPublished || settings) onSite = true
  }
  await learn.moveLinks(tx, siteId, mover.href)
  return onSite
}

/**
 * Адреса, с которых уезжает то, чего на сайте нет, а посетителей с них ведут на другую страницу:
 * прежний адрес перенесённой или строка из таблицы «SEO» (table). Ссылки на такой адрес — на неё, и
 * переписывать их вслед за черновиком нельзя
 */
async function foreignAddresses(
  tx: Tx,
  siteId: string,
  closed: readonly PlannedPageMove[],
  table: readonly Redirect[],
) {
  if (closed.length === 0) return new Set<string>()
  const target = new Map(closed.map(({ from, to }) => [from, to]))
  const redirects = await publishedPageMoves(tx, siteId)
  return new Set([
    ...redirects.flatMap(({ from, to }) =>
      target.has(from) && target.get(from) !== to ? [from] : [],
    ),
    ...[...target.keys()].filter((from) => findRedirect(table, `/${from}`) !== undefined),
  ])
}

/**
 * Новая версия — настройкам типов, чьи разделы переезжают или удаляются. Форма настроек помнит раздел
 * адресом: открытая до этого, она вернула бы записи на прежний адрес, где может быть уже другая
 * страница
 */
async function renewSectionTypes(tx: Tx, pageIds: readonly string[]) {
  for (const { id } of await lockSectionTypes(tx, pageIds)) {
    await tx
      .update(recordTypes)
      // Правка и перенос могли попасть в одну миллисекунду, а версия должна стать другой
      .set({
        updatedAt: sql`greatest(${new Date().toISOString()}::timestamptz, ${recordTypes.updatedAt} + interval '1 millisecond')`,
      })
      .where(eq(recordTypes.id, id))
  }
}

/** Типы, чьи разделы — эти страницы. Блокировать до записей: порядок — из lockPageTree */
const lockSectionTypes = async (tx: Tx, pageIds: readonly string[]) =>
  pageIds.length === 0
    ? []
    : tx
        .select({ id: recordTypes.id })
        .from(recordTypes)
        .where(inArray(recordTypes.sectionPageId, [...pageIds]))
        .orderBy(asc(recordTypes.id))
        .for('no key update')

/** Почему страницу-документ не перенести: сайт находит её по постоянному адресу */
async function lockOf(db: Db | Tx, siteId: string, slug: string) {
  const [site] = await db
    .select({ settings: sites.settings })
    .from(sites)
    .where(eq(sites.id, siteId))
  return pageMoveLock(slug, readStoredSettings(site?.settings ?? {}).cookies.policyPage)
}

export type Problem = { kind: 'problem'; problem: PageMoveProblem }
export const problemOf = (problem: PageMoveProblem): Problem => ({ kind: 'problem', problem })

/** План переноса с учётом страниц документов */
async function movePlan(
  db: Db | Tx,
  siteId: string,
  occupied: readonly AddressEntry[],
  slug: string,
  target: Pick<PageMoveInput, 'parent' | 'segment'>,
): Promise<PageMovePlan> {
  const plan = planPageMove(occupied, slug, target)
  if (!plan.ok || plan.moves.length === 0) return plan
  const message = await lockOf(db, siteId, slug)
  return message ? { ok: false, reason: 'invalid', message } : plan
}

/** Занятые адреса без блокировки и содержимого — для расчёта в диалоге */
export async function outline(db: Db, siteId: string): Promise<OccupiedAddress[]> {
  const [rows, addresses, sections] = await Promise.all([
    db
      .select({
        id: pages.id,
        slug: pages.slug,
        title: pages.title,
        recordTypeId: pages.recordTypeId,
        published: sql<true | null>`case when ${pages.published} is not null then true end`,
      })
      .from(pages)
      .where(and(eq(pages.siteId, siteId), ordinaryPage)),
    recordAddresses(db, siteId),
    sectionPages(db, siteId),
  ])
  return occupiedAddresses(rows, addresses, sections)
}

/**
 * Почему раздел с записями не удалить, или undefined: их адреса лежат внутри него. Без записей
 * страница удаляется, а тип остаётся без раздела (внешний ключ)
 */
async function sectionProblem(db: Db | Tx, siteId: string, slug: string) {
  const [type] = await db
    .select({ title: recordTypes.title, records: count(records.id) })
    .from(recordTypes)
    .innerJoin(pages, eq(pages.id, recordTypes.sectionPageId))
    .innerJoin(records, eq(records.typeId, recordTypes.id))
    .where(and(eq(pages.siteId, siteId), eq(pages.slug, slug)))
    .groupBy(recordTypes.id)
  return (
    type &&
    problemOf({
      reason: 'invalid',
      message: `Это страница раздела «${type.title}»: внутри неё записи (${type.records}). Выберите типу «${type.title}» другую страницу раздела, тогда эту можно будет удалить`,
    })
  )
}

// Даже с тем же названием по прежнему адресу уже может быть другая страница.
// При удалении сам раздел не входит в moves, но его публикация тоже важна.
function addressPlan(
  slug: string,
  planned: readonly PlannedPageMove[],
  occupied: readonly OccupiedAddress[],
) {
  const moves = moveViews(planned, occupied)
  const bySlug = new Map(occupied.map((entry) => [entry.slug, entry]))
  const planVersion = draftVersion({
    root: bySlug.get(slug),
    moves: moves.map((move) => ({ ...move, id: bySlug.get(move.from)?.id })),
  })
  return { moves, planVersion }
}

/** Какие адреса сменит перенос — для диалога. Ничего не записывает */
export async function previewMove(
  db: Db,
  siteId: string,
  slug: string,
  target: Pick<PageMoveInput, 'parent' | 'segment'>,
) {
  const occupied = await outline(db, siteId)
  const plan = await movePlan(db, siteId, occupied, slug, target)
  return plan.ok
    ? { kind: 'moves' as const, ...addressPlan(slug, plan.moves, occupied) }
    : problemOf(plan)
}

/** Куда поднимутся вложенные страницы, если удалить раздел. Ничего не записывает */
export async function previewRemoval(db: Db, siteId: string, slug: string) {
  const section = await sectionProblem(db, siteId, slug)
  if (section) return section
  const occupied = await outline(db, siteId)
  const plan = planPageRemoval(occupied, slug)
  return plan.ok
    ? { kind: 'moves' as const, ...addressPlan(slug, plan.moves, occupied) }
    : problemOf(plan)
}

/**
 * Переносит страницу со всеми вложенными. changed — черновик правили после того, как человек открыл
 * страницу (updatedAt не совпал), или по этому адресу уже другая страница (page). rebuild — сайт на сервере надо собрать заново
 */
export function movePage(
  db: Db,
  siteId: string,
  slug: string,
  { updatedAt, page: expected, planVersion, ...target }: PageMoveInput,
  deps: MoveDeps,
) {
  return db.transaction(async (tx) => {
    await lockPageTree(tx, siteId)
    const rows = await lockedPages(tx, siteId)
    const addresses = await recordAddresses(tx, siteId)
    const row = rows.find((page) => page.slug === slug)
    if (row && isOther(row, expected)) return { kind: 'changed' as const }
    const occupied = occupiedAddresses(rows, addresses, await sectionPages(tx, siteId))
    const plan = await movePlan(tx, siteId, occupied, slug, target)
    if (!plan.ok) return problemOf(plan)
    if (!row) throw new Error('План переноса разошёлся со страницами сайта')
    if (updatedAt !== undefined && row.updatedAt.getTime() !== Date.parse(updatedAt)) {
      return { kind: 'changed' as const }
    }
    const confirmed = addressPlan(slug, plan.moves, occupied)
    if (planVersion !== undefined && confirmed.planVersion !== planVersion)
      return { kind: 'plan-changed' as const }
    const rebuild = await applyMoves(tx, siteId, { rows, addresses }, plan.moves, deps)
    const [page] = await tx.select().from(pages).where(eq(pages.id, row.id))
    if (!page) throw new Error('База не вернула перенесённую страницу')
    return { kind: 'moved' as const, page, moves: confirmed.moves, rebuild }
  })
}

/** По адресу уже не та страница, которую видел человек: ту перенесли или удалили */
const isOther = (page: { id: string }, expected: string | undefined) =>
  expected !== undefined && page.id !== expected

/**
 * Удаляет страницу; вложенные в неё поднимаются на уровень выше. rebuild — страница или хоть одна
 * поднятая была на сайте. used — на неё ведут шапка, редиректы или формы. canMove — можно ли тому, кто
 * удаляет, переносить страницы: нет — раздел с вложенными не удаляется (move-refused). page — id
 * страницы, о которой спросили человека: по её адресу уже другая — changed. Всё решается
 * здесь, под блокировкой: вложенную страницу или ссылку могли добавить между проверкой и удалением
 */
export function removePage(
  db: Db,
  siteId: string,
  slug: string,
  {
    canMove,
    learnEnabled,
    page: expected,
    planVersion,
    ...deps
  }: MoveDeps & LinkDeps & { canMove: boolean; page: string; planVersion?: string | undefined },
) {
  return db.transaction(async (tx) => {
    await lockPageTree(tx, siteId)
    const rows = await lockedPages(tx, siteId)
    const removed = rows.find((page) => page.slug === slug)
    if (removed && isOther(removed, expected)) return { kind: 'changed' as const }
    if (removed) {
      const live = removed.published
        ? [{ slug, addresses: await pageAddresses(tx, siteId, removed) }]
        : []
      // Вместе с типом самой страницы: удаление отвяжет его от раздела, и взятый отдельно, позже
      // остальных, он встретился бы с перестановкой типов
      await lockSectionTypes(
        tx,
        rows.flatMap((row) => (row === removed || isInsidePage(row.slug, slug) ? [row.id] : [])),
      )
      await lockLinkedRecords(tx, siteId)
      const uses = await linksConflict(
        tx,
        siteId,
        // Черновик удалить можно: редирект на него и так ведёт в никуда
        { removed: [{ slug, addresses: [slug] }], live },
        { subject: 'Страница', allowed: 'страницу можно будет удалить', action: 'удалить её' },
        { siteUrl: deps.siteUrl, learnEnabled },
      )
      if (uses) return { kind: 'used' as const, uses }
    }
    const section = await sectionProblem(tx, siteId, slug)
    if (section) return section
    const addresses = await recordAddresses(tx, siteId)
    const occupied = occupiedAddresses(rows, addresses, await sectionPages(tx, siteId))
    const plan = planPageRemoval(occupied, slug)
    if (!plan.ok) return problemOf(plan)
    if (plan.moves.length > 0 && !canMove) return { kind: 'move-refused' as const }
    if (!removed) throw new Error('План удаления разошёлся со страницами сайта')
    const confirmed = addressPlan(slug, plan.moves, occupied)
    if (planVersion !== undefined && confirmed.planVersion !== planVersion)
      return { kind: 'plan-changed' as const }
    await renewSectionTypes(tx, [removed.id])
    // Сначала сама страница: на её адрес может подняться вложенная
    await tx.delete(pages).where(eq(pages.id, removed.id))
    const rest = rows.filter((page) => page !== removed)
    const lifted = await applyMoves(tx, siteId, { rows: rest, addresses }, plan.moves, deps)
    return {
      kind: 'removed' as const,
      moves: confirmed.moves,
      rebuild: removed.published !== null || lifted,
    }
  })
}
