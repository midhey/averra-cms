import { ExistingPageSlug, normalizeRedirectPath, type PageMove } from '@averra/schema'
import { and, eq, isNotNull } from 'drizzle-orm'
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

/** Прежний адрес → нынешний у опубликованных страниц: их отвечает и dev-рендерер, без API */
export function publishedPageMoves(db: Db, siteId: string): Promise<PageMove[]> {
  return db
    .select({ from: pageMoves.from, to: pages.slug })
    .from(pageMoves)
    .innerJoin(pages, eq(pages.id, pageMoves.pageId))
    .where(and(eq(pageMoves.siteId, siteId), isNotNull(pages.published)))
    .orderBy(pageMoves.from)
}
