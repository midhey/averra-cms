import {
  type PageMove,
  type PageMoveInput,
  type PageMovePlan,
  type PageMoveProblem,
  type PlannedPageMove,
  pageMoveLock,
  planPageMove,
  planPageRemoval,
  siteLinkMover,
} from '@averra/schema'
import { and, asc, eq, inArray, sql } from 'drizzle-orm'
import type { Db } from '../../db/client'
import { pageMoves, pages, sites } from '../../db/schema'
import type { Tx } from '../../mail/outbox'
import { placeDefinitions } from '../custom-blocks/repo'
import type { LearnForSite } from '../shared/learn-for-site'
import { effectiveSiteUrl } from '../shared/site-url'
import { readStoredSettings } from '../shared/stored-settings'

// Перенос страниц между разделами и подъём вложенных при удалении раздела. Одна транзакция: адреса,
// прежние адреса (page_moves) и ссылки сайта меняются вместе или не меняются вовсе

/** Строка «было → станет»: published — страница на сайте, и посетители увидят новый адрес сразу */
export type PageMoveView = PlannedPageMove & { published: boolean }

export type MoveDeps = {
  /** Адрес установки (SITE_URL): по нему узнаются полные ссылки на свой сайт */
  siteUrl: string | undefined
  /** Ссылки обучения на страницы сайта (оферта, форма репетитора): их правит модуль Learn */
  learn: Pick<LearnForSite, 'moveLinks'>
}

/**
 * Блокировка дерева страниц сайта: её берут создание, перенос и удаление, поэтому раздел не
 * исчезнет между проверкой «раздел есть» и вставкой вложенной страницы. Порядок один у всех:
 * дерево → таблица страниц → строки страниц → строка сайта. Таблицу берём сразу в том режиме, в
 * каком будем писать: загрузка шаблона держит её целиком, и ждать её надо до первой строки, иначе
 * две транзакции ждали бы друг друга
 */
export async function lockPageTree(tx: Tx, siteId: string) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`page-tree:${siteId}`}, 0))`)
  await tx.execute(sql`lock table ${pages} in row exclusive mode`)
}

/** Черновик пустой строкой не меняется: undefined — в базе всё уже как надо */
const changed = <T>(before: T, after: T) => (before === after ? undefined : after)

/** Страницы сайта под блокировкой: по id, чтобы два переноса брали строки в одном порядке */
const lockedPages = (tx: Tx, siteId: string) =>
  tx.select().from(pages).where(eq(pages.siteId, siteId)).orderBy(asc(pages.id)).for('update')
type PageRow = Awaited<ReturnType<typeof lockedPages>>[number]

const viewOf = (
  moves: readonly PlannedPageMove[],
  rows: readonly { slug: string; published: unknown }[],
): PageMoveView[] => {
  const onSite = new Set(rows.flatMap((row) => (row.published ? [row.slug] : [])))
  return moves.map((move) => ({ ...move, published: onSite.has(move.from) }))
}

/**
 * Меняет адреса и всё, что на них ссылается. Версии черновиков (updatedAt) не трогает: человек, у
 * которого страница открыта, сохранит её без спора. История публикаций остаётся как была. true —
 * на сайте что-то поменялось, его надо собрать заново
 */
async function applyMoves(
  tx: Tx,
  siteId: string,
  rows: readonly PageRow[],
  moves: readonly PageMove[],
  { siteUrl, learn }: MoveDeps,
) {
  if (moves.length === 0) return false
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
  const mover = siteLinkMover({
    moves,
    siteUrl: effectiveSiteUrl(readStoredSettings(site.settings), siteUrl),
    customBlocks: await placeDefinitions(tx, siteId, 'any'),
  })
  let onSite = false

  // Порядок адресов — из плана: новый к своей очереди всегда свободен (уникальный индекс проверяет
  // каждую строку сразу)
  const bySlug = new Map(rows.map((row) => [row.slug, row]))
  for (const { from, to } of moves) {
    const row = bySlug.get(from)
    if (!row) throw new Error('План переноса разошёлся со страницами сайта')
    await tx.update(pages).set({ slug: to }).where(eq(pages.id, row.id))
    if (!row.published) continue
    onSite = true
    await tx
      .insert(pageMoves)
      .values({ siteId, from, pageId: row.id })
      .onConflictDoUpdate({
        target: [pageMoves.siteId, pageMoves.from],
        set: { pageId: row.id, movedAt: new Date() },
      })
  }
  // По этим адресам теперь сами страницы
  await tx.delete(pageMoves).where(
    and(
      eq(pageMoves.siteId, siteId),
      inArray(
        pageMoves.from,
        moves.map(({ to }) => to),
      ),
    ),
  )

  for (const row of rows) {
    const draft = changed(row.draft, mover.content(row.draft))
    const published = changed(row.published, mover.content(row.published))
    if (!draft && !published) continue
    if (published) onSite = true
    await tx
      .update(pages)
      .set({ ...(draft && { draft }), ...(published && { published }) })
      .where(eq(pages.id, row.id))
  }

  const headerPublished = changed(site.headerPublished, mover.header(site.headerPublished))
  const headerDraft = changed(site.headerDraft, mover.header(site.headerDraft))
  const footerPublished = changed(site.footerPublished, mover.footer(site.footerPublished))
  const footerDraft = changed(site.footerDraft, mover.footer(site.footerDraft))
  const settings = changed(site.settings, mover.settings(site.settings))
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

/** Почему страницу-документ не перенести: сайт находит её по постоянному адресу */
async function lockOf(db: Db | Tx, siteId: string, slug: string) {
  const [site] = await db
    .select({ settings: sites.settings })
    .from(sites)
    .where(eq(sites.id, siteId))
  return pageMoveLock(slug, readStoredSettings(site?.settings ?? {}).cookies.policyPage)
}

type Problem = { kind: 'problem'; problem: PageMoveProblem }
const problemOf = (problem: PageMoveProblem): Problem => ({ kind: 'problem', problem })

/** План переноса с учётом страниц документов */
async function movePlan(
  db: Db | Tx,
  siteId: string,
  rows: readonly PageRow[] | readonly { slug: string; title: string }[],
  slug: string,
  target: Pick<PageMoveInput, 'parent' | 'segment'>,
): Promise<PageMovePlan> {
  const plan = planPageMove(rows, slug, target)
  if (!plan.ok || plan.moves.length === 0) return plan
  const message = await lockOf(db, siteId, slug)
  return message ? { ok: false, reason: 'invalid', message } : plan
}

const outline = (db: Db, siteId: string) =>
  db
    .select({
      slug: pages.slug,
      title: pages.title,
      published: sql<boolean>`${pages.published} is not null`,
    })
    .from(pages)
    .where(eq(pages.siteId, siteId))

/** Какие адреса сменит перенос — для диалога. Ничего не записывает */
export async function previewMove(
  db: Db,
  siteId: string,
  slug: string,
  target: Pick<PageMoveInput, 'parent' | 'segment'>,
) {
  const rows = await outline(db, siteId)
  const plan = await movePlan(db, siteId, rows, slug, target)
  return plan.ok ? { kind: 'moves' as const, moves: viewOf(plan.moves, rows) } : problemOf(plan)
}

/** Куда поднимутся вложенные страницы, если удалить раздел. Ничего не записывает */
export async function previewRemoval(db: Db, siteId: string, slug: string) {
  const rows = await outline(db, siteId)
  const plan = planPageRemoval(rows, slug)
  return plan.ok ? { kind: 'moves' as const, moves: viewOf(plan.moves, rows) } : problemOf(plan)
}

/**
 * Переносит страницу со всеми вложенными. changed — черновик правили после того, как человек открыл
 * страницу (updatedAt не совпал). rebuild — сайт на сервере надо собрать заново
 */
export function movePage(
  db: Db,
  siteId: string,
  slug: string,
  { updatedAt, ...target }: PageMoveInput,
  deps: MoveDeps,
) {
  return db.transaction(async (tx) => {
    await lockPageTree(tx, siteId)
    const rows = await lockedPages(tx, siteId)
    const plan = await movePlan(tx, siteId, rows, slug, target)
    if (!plan.ok) return problemOf(plan)
    const row = rows.find((page) => page.slug === slug)
    if (!row) throw new Error('План переноса разошёлся со страницами сайта')
    if (updatedAt !== undefined && row.updatedAt.getTime() !== Date.parse(updatedAt)) {
      return { kind: 'changed' as const }
    }
    const rebuild = await applyMoves(tx, siteId, rows, plan.moves, deps)
    const [page] = await tx.select().from(pages).where(eq(pages.id, row.id))
    if (!page) throw new Error('База не вернула перенесённую страницу')
    return { kind: 'moved' as const, page, moves: viewOf(plan.moves, rows), rebuild }
  })
}

/**
 * Удаляет страницу; вложенные в неё поднимаются на уровень выше. rebuild — страница или хоть одна
 * поднятая была на сайте. canMove — можно ли тому, кто удаляет, переносить страницы: нет — раздел с
 * вложенными не удаляется (move-refused). Решается здесь, под блокировкой: вложенную страницу могли
 * создать между проверкой в маршруте и удалением
 */
export function removePage(
  db: Db,
  siteId: string,
  slug: string,
  { canMove, ...deps }: MoveDeps & { canMove: boolean },
) {
  return db.transaction(async (tx) => {
    await lockPageTree(tx, siteId)
    const rows = await lockedPages(tx, siteId)
    const plan = planPageRemoval(rows, slug)
    if (!plan.ok) return problemOf(plan)
    if (plan.moves.length > 0 && !canMove) return { kind: 'move-refused' as const }
    const removed = rows.find((page) => page.slug === slug)
    if (!removed) throw new Error('План удаления разошёлся со страницами сайта')
    // Сначала сама страница: на её адрес может подняться вложенная
    await tx.delete(pages).where(eq(pages.id, removed.id))
    const rest = rows.filter((page) => page !== removed)
    const lifted = await applyMoves(tx, siteId, rest, plan.moves, deps)
    return {
      kind: 'removed' as const,
      moves: viewOf(plan.moves, rows),
      rebuild: removed.published !== null || lifted,
    }
  })
}
