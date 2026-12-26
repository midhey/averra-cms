import { recordTemplateKey } from '@averra/schema'
import type { Context } from 'hono'
import { refusalOf } from '../../auth/access'
import { type AuthEnv, forbidden } from '../../auth/middleware'

/**
 * 403, если это шаблон страницы записи, а менять его роли нельзя. Шаблон лежит среди страниц и правится
 * теми же маршрутами, но одна его правка меняет страницы всех записей типа: право — как у настроек типа
 */
export function templateRefusal(c: Context<AuthEnv>, slug: string) {
  if (recordTemplateKey(slug) === undefined) return undefined
  const refusal = refusalOf(c.var.actor, c.var.siteRole, 'records.define')
  return refusal === undefined ? undefined : c.json(forbidden(refusal), 403)
}
