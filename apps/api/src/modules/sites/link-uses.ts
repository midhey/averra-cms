import { headerPageUses, redirectsTo } from '@averra/schema'
import { eq } from 'drizzle-orm'
import type { Db } from '../../db/client'
import { sites } from '../../db/schema'
import { conflict } from '../../errors'
import { effectiveSiteUrl, sameSitePathOf } from '../shared/site-url'
import { draftHeader, publishedHeader } from '../shared/stored-header'
import { readStoredSettings } from '../shared/stored-settings'
import { legalPageUses } from './legal-uses'

// Что на сайте ведёт на страницу или запись, которую убирают: пункты шапки, редиректы, ссылки форм
// на документы. Пока ссылки есть — 409, иначе они молча повели бы на 404

/** Что убирают: нынешний адрес и все, по которым туда попадают (с прежними) */
export type Removed = { slug: string; addresses: readonly string[] }

/** Слова отказа: у страницы и у записи они разные, а правила — одни */
type Words = {
  /** Страница, Запись «Ремонт» */
  subject: string
  /** страницу можно будет удалить */
  allowed: string
  /** Удалить её */
  action: string
}

/** Пункты и кнопка шапки (на сайте или в черновике): без страницы они молча пропали бы с сайта */
export async function headerUses(db: Db, siteId: string, removed: readonly Removed[], w: Words) {
  const [site] = await db
    .select({ headerPublished: sites.headerPublished, headerDraft: sites.headerDraft })
    .from(sites)
    .where(eq(sites.id, siteId))
  const headers = site ? [publishedHeader(site), draftHeader(site)] : []
  const uses = [
    ...new Set(
      headers.flatMap((item) =>
        item ? removed.flatMap(({ slug }) => headerPageUses(item, slug)) : [],
      ),
    ),
  ]
  if (uses.length === 0) return undefined
  return conflict(
    `${w.subject} в шапке сайта: ${uses.join(', ')}. Уберите её оттуда в разделе «Шапка и подвал» и опубликуйте шапку, тогда ${w.allowed}`,
    uses.map((use) => ({ path: 'header', message: use })),
  )
}

/** Ссылки на то, что сейчас открывается на сайте: редиректы и документы форм */
export async function liveUses(
  db: Db,
  site: { id: string; settings: unknown },
  removed: readonly Removed[],
  w: Words,
  { siteUrl, learnEnabled }: { siteUrl: string | undefined; learnEnabled?: boolean | undefined },
) {
  const [first] = removed
  if (!first) return undefined
  const settings = readStoredSettings(site.settings)
  const url = effectiveSiteUrl(settings, siteUrl)
  const sameSite = url ? sameSitePathOf(url) : undefined
  // Ссылки на прежний адрес ведут сюда же, а после удаления — на 404
  const addresses = removed.flatMap((item) => item.addresses)
  const list = addresses
    .flatMap((address) => redirectsTo(settings.redirects, `/${address}`, sameSite))
    .map(({ from, to }) => `${from} → ${to}`)
  if (list.length > 0) {
    // Таблицу редиректов редактор не видит, поэтому список — в ответе
    return conflict(
      `На ${w.subject.replace(/^Страница/, 'страницу').replace(/^Запись/, 'запись')} ведут редиректы: ${list.join(', ')}. Уберите их или поменяйте адрес «куда» в разделе «SEO → Редиректы» (это может владелец или администратор сайта), тогда ${w.allowed}`,
      list.map((item) => ({ path: 'redirects', message: item })),
    )
  }
  // Опубликованная политика или согласие, на которые ссылаются формы, cookie-плашка или подвал:
  // после удаления ссылки повели бы на 404, а формы продолжали бы собирать согласие с документом,
  // которого нет (152-ФЗ)
  const legal = await legalPageUses(
    db,
    site,
    { slug: first.slug, addresses },
    learnEnabled === undefined ? {} : { learnEnabled },
  )
  if (legal.length === 0) return undefined
  return conflict(
    `${w.subject} на сайте служит документом для сбора персональных данных: ${legal.join('; ')}. Пока на неё ссылаются, ${w.action} нельзя — иначе ссылки поведут на несуществующую страницу. Поменяйте ссылки там, тогда ${w.allowed}`,
    legal.map((use) => ({ path: 'legal', message: use })),
  )
}
