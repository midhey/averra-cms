import { ExistingPageSlug, normalizeRedirectPath, type PageMove } from '@averra/schema'
import { and, eq, isNotNull, notExists } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import type { Db } from '../../db/client'
import { pageMoves, pages } from '../../db/schema'
import type { Tx } from '../../mail/outbox'

// Прежние адреса перенесённых страниц (таблица page_moves). Строка ведёт на саму страницу, а не на
// адрес, поэтому цепочек не бывает: сколько бы раз страницу ни переносили, ответ — нынешний адрес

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

/** То же по пути запроса на домене сайта: /o-studii/plitka/ → адрес страницы */
export async function movedPageByPath(db: Db, siteId: string, path: string) {
  const slug = ExistingPageSlug.safeParse(normalizeRedirectPath(path).slice(1))
  return slug.success ? movedPageSlug(db, siteId, slug.data) : undefined
}

/**
 * Все адреса, по которым посетитель попадает на страницу: нынешний и прежние. Ссылка на прежний
 * остаётся на сайте после возврата версии из истории или сохранения из вкладки, открытой до
 * переноса: пока страница есть, такая ссылка рабочая. Прежний адрес, где теперь опубликована другая
 * страница, — уже её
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
  return [page.slug, ...former.map(({ from }) => from)]
}

/** Прежний адрес → нынешний у опубликованных страниц: их отвечает и dev-рендерер, без API */
export function publishedPageMoves(db: Db, siteId: string): Promise<PageMove[]> {
  return db
    .select({ from: pageMoves.from, to: pages.slug })
    .from(pageMoves)
    .innerJoin(pages, eq(pages.id, pageMoves.pageId))
    .where(and(eq(pageMoves.siteId, siteId), isNotNull(pages.published)))
    .orderBy(pageMoves.from)
}
