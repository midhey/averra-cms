import { recordTemplateKey } from '@averra/schema'
import { and, eq, isNotNull } from 'drizzle-orm'
import type { Context } from 'hono'
import { refusalOf } from '../../auth/access'
import { type AuthEnv, forbidden } from '../../auth/middleware'
import type { Db } from '../../db/client'
import { pages } from '../../db/schema'

/**
 * Шаблон ли это страницы записи. Одного адреса (-<ключ типа>) мало: до строгих адресов страницу можно
 * было назвать и так, и она остаётся обычной
 */
export async function isRecordTemplate(db: Db, siteId: string, slug: string) {
  if (recordTemplateKey(slug) === undefined) return false
  const [page] = await db
    .select({ id: pages.id })
    .from(pages)
    .where(and(eq(pages.siteId, siteId), eq(pages.slug, slug), isNotNull(pages.recordTypeId)))
  return page !== undefined
}

/**
 * 403, если это шаблон страницы записи, а менять его роли нельзя. Шаблон лежит среди страниц и правится
 * теми же маршрутами, но одна его правка меняет страницы всех записей типа: право — как у настроек типа
 */
export async function templateRefusal(c: Context<AuthEnv>, db: Db, siteId: string, slug: string) {
  const refusal = refusalOf(c.var.actor, c.var.siteRole, 'records.define')
  if (refusal === undefined || !(await isRecordTemplate(db, siteId, slug))) return undefined
  return c.json(forbidden(refusal), 403)
}
