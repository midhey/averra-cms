import { legalPages } from '@averra/schema'
import type { Db } from '../../db/client'
import { effectiveSiteUrl } from '../shared/site-url'
import { readStoredSettings } from '../shared/stored-settings'
import { sitesRepo } from '../sites/repo'

/**
 * Адрес политики, с которой человек соглашается на обработку данных: в кабинете сайта и в Learn.
 * Только опубликованная страница: согласие со ссылкой на черновик или 404 по 152-ФЗ не согласие.
 * null — политики на сайте нет: регистрация недоступна, ссылки не показываем
 */
export async function policyUrlOf(
  db: Db,
  site: { id: string; settings: unknown },
  siteUrl: string | undefined,
) {
  const settings = readStoredSettings(site.settings)
  const url = effectiveSiteUrl(settings, siteUrl)
  if (!url) return null
  const slug = settings.cookies.policyPage || legalPages.privacy.slug
  const page = await sitesRepo(db).findPage(site.id, slug)
  return page?.published ? new URL(`/${slug}`, url).href : null
}
