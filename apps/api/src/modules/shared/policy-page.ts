import { and, eq, isNotNull } from 'drizzle-orm'
import type { Db } from '../../db/client'
import { pages, sites } from '../../db/schema'
import type { Tx } from '../../mail/outbox'
import { readStoredSettings } from './stored-settings'

/**
 * Страница политики конфиденциальности из «Cookie и согласие» и опубликована ли она. Без неё
 * форме подвала нельзя на сайт: она собирает телефон
 */
export async function policyOf(db: Db | Tx, siteId: string) {
  const [site] = await db
    .select({ settings: sites.settings })
    .from(sites)
    .where(eq(sites.id, siteId))
  if (!site) return undefined
  const slug = readStoredSettings(site.settings).cookies.policyPage
  if (slug === '') return { slug, published: false }
  const [page] = await db
    .select({ id: pages.id })
    .from(pages)
    .where(and(eq(pages.siteId, siteId), eq(pages.slug, slug), isNotNull(pages.published)))
  return { slug, published: page !== undefined }
}
