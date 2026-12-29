import { ExistingPageSlug, normalizeRedirectPath, type PageMove } from '@averra/schema'
import { and, eq, isNotNull, ne, notExists } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import type { Db } from '../../db/client'
import { pageMoves, pages } from '../../db/schema'
import type { Tx } from '../../mail/outbox'
import { movedRecordSlug, publishedRecordMoves, recordAt } from './record-addresses'

// Прежние адреса перенесённых страниц (таблица page_moves) и записей (record_moves). Строка ведёт
// на саму страницу, а не на адрес, поэтому цепочек не бывает: сколько бы раз страницу ни переносили,
// ответ — нынешний адрес. Прежний адрес — у того, кто был по нему последним: переезд убирает чужую
// строку из обеих таблиц. Помнят и адреса, по которым страница или запись ещё не открывалась: со
// старой ссылки в сохранённой вкладке посетитель попадёт на неё, когда она выйдет на сайт. В
// record_moves бывает и нынешний адрес записи, снятой с сайта: запись помнит, что по нему
// открывалась, и пока её не перенесли, такая строка никуда не ведёт

/**
 * Нынешний адрес страницы, которая раньше была по этому адресу, или undefined. Только
 * опубликованной: редирект на черновик привёл бы на 404
 */
export async function movedPageSlug(db: Db | Tx, siteId: string, from: string) {
  const [row] = await db
    .select({ slug: pages.slug })
    .from(pageMoves)
    .innerJoin(pages, eq(pages.id, pageMoves.pageId))
    .where(and(eq(pageMoves.siteId, siteId), eq(pageMoves.from, from), isNotNull(pages.published)))
  return row && row.slug !== from ? row.slug : undefined
}

/** Нынешний адрес страницы или записи по пути запроса на домене сайта: /o-studii/plitka/ */
export async function movedByPath(db: Db, siteId: string, path: string) {
  const slug = ExistingPageSlug.safeParse(normalizeRedirectPath(path).slice(1))
  if (!slug.success) return undefined
  return (
    (await movedPageSlug(db, siteId, slug.data)) ?? (await movedRecordSlug(db, siteId, slug.data))
  )
}

/**
 * Все адреса, по которым посетитель попадает на страницу: нынешний и прежние. Ссылка на прежний
 * остаётся на сайте после возврата версии из истории или сохранения из вкладки, открытой до
 * переноса: пока страница есть, такая ссылка рабочая. Прежний адрес, где теперь опубликована другая
 * страница или запись, — уже её
 */
export async function pageAddresses(
  db: Db | Tx,
  siteId: string,
  page: { id: string; slug: string },
) {
  const other = alias(pages, 'other')
  const former = await db
    .select({ from: pageMoves.from })
    .from(pageMoves)
    .where(
      and(
        eq(pageMoves.siteId, siteId),
        eq(pageMoves.pageId, page.id),
        notExists(
          db
            .select({ id: other.id })
            .from(other)
            .where(
              and(
                eq(other.siteId, siteId),
                eq(other.slug, pageMoves.from),
                isNotNull(other.published),
              ),
            ),
        ),
      ),
    )
  const own: string[] = []
  for (const { from } of former) {
    if (!(await recordAt(db, siteId, from))?.live) own.push(from)
  }
  return [page.slug, ...own]
}

/**
 * Прежний адрес → нынешний у страниц и записей, которые сейчас на сайте: их отвечает и
 * dev-рендерер, без API
 */
export async function publishedPageMoves(db: Db | Tx, siteId: string): Promise<PageMove[]> {
  const moves = await db
    .select({ from: pageMoves.from, to: pages.slug })
    .from(pageMoves)
    .innerJoin(pages, eq(pages.id, pageMoves.pageId))
    .where(
      and(
        eq(pageMoves.siteId, siteId),
        isNotNull(pages.published),
        // Страница вернулась на прежний адрес
        ne(pageMoves.from, pages.slug),
      ),
    )
    .orderBy(pageMoves.from)
  return [...moves, ...(await publishedRecordMoves(db, siteId))]
}
