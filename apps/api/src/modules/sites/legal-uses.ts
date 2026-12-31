import { legalPages, normalizeRedirectPath, type PageContent } from '@averra/schema'
import { eq } from 'drizzle-orm'
import type { Db } from '../../db/client'
import { pages } from '../../db/schema'
import type { Tx } from '../../mail/outbox'
import { staticPagePath } from '../shared/site-url'
import { readStoredSettings } from '../shared/stored-settings'

// Кто ссылается на страницу как на политику конфиденциальности или согласие на обработку
// персональных данных. Такую опубликованную страницу удалять нельзя (DELETE /pages/:slug):
// ссылки форм, cookie-плашки и подвала повели бы на 404, а формы продолжали бы собирать
// согласие со ссылкой на документ, которого нет (152-ФЗ)

/**
 * Ссылка формы ведёт на один из адресов страницы: /slug, /slug/, /slug#… или /slug?…, в том числе
 * полная — https://этот-сайт/slug. Путь сравнивается таким, каким его запросит браузер: сегменты
 * . и .. он сворачивает сам (/docs/../slug откроет тот же документ)
 */
function pointsTo(href: unknown, { addresses, siteUrl }: Target) {
  if (typeof href !== 'string' || !/^(?:https?:)?\//i.test(href)) return false
  if (!siteUrl && !/^\/[^/\\]/.test(href)) return false
  try {
    const site = new URL(siteUrl || 'https://site')
    const url = new URL(href, site)
    // Запрос по http на том же домене сервер переводит на https.
    if (site.protocol === 'https:' && url.protocol === 'http:' && !url.port) url.protocol = 'https:'
    if (url.origin !== site.origin) return false
    const path = staticPagePath(normalizeRedirectPath(url.pathname))
    return addresses.some((slug) => path === `/${slug}`)
  } catch {
    return false
  }
}

type Target = { addresses: readonly string[]; siteUrl: string | null }

/** Страница из базы: данные старых версий могли не пройти нынешнюю схему, читаем осторожно */
type StoredContent = PageContent | null

function formUses(content: StoredContent, target: Target) {
  const raw: unknown = content?.blocks
  const blocks: readonly unknown[] = Array.isArray(raw) ? raw : []
  const uses: { title: string; what: 'policy' | 'consent' }[] = []
  for (const block of blocks) {
    if (typeof block !== 'object' || block === null) continue
    const { type, props } = block as { type?: unknown; props?: Record<string, unknown> }
    if (type !== 'form' || typeof props !== 'object' || props === null) continue
    const title = typeof props.title === 'string' && props.title !== '' ? props.title : 'Форма'
    if (pointsTo(props.policyUrl, target)) uses.push({ title, what: 'policy' })
    if (pointsTo(props.consentUrl, target)) uses.push({ title, what: 'consent' })
  }
  return uses
}

/**
 * Где страница slug служит политикой или согласием — подписи для людей, без повторов. Пусто —
 * ссылок нет. Формы считаются и в черновиках: черновик опубликуют, и ссылка выйдет на сайт.
 * addresses — нынешний адрес и прежние (pageAddresses): форма может ссылаться и на прежний. siteUrl —
 * адрес сайта, по нему узнаются полные ссылки
 */
export async function legalPageUses(
  db: Db | Tx,
  site: { id: string; settings: unknown },
  { slug, addresses }: { slug: string; addresses: readonly string[] },
  { learnEnabled = false, siteUrl }: { learnEnabled?: boolean; siteUrl?: string | null } = {},
) {
  const uses: string[] = []
  const { cookies, cabinet } = readStoredSettings(site.settings)
  const { policyPage } = cookies
  if (policyPage === slug) {
    uses.push(
      'политика конфиденциальности в «Cookie и согласие» ' +
        '(на неё ведут cookie-плашка, подвал и форма «Перезвоните мне»)',
    )
  }
  // Кабинет учеников без своей политики в настройках берёт /privacy (policyUrlOf): с ней
  // соглашаются при регистрации, и её адрес хранится в согласиях учеников
  if (learnEnabled && policyPage === '' && slug === legalPages.privacy.slug) {
    uses.push('политика конфиденциальности кабинета учеников (с ней соглашаются при регистрации)')
  }
  // Кабинет сайта — так же: без политики регистрация в нём закрыта
  if (cabinet.enabled && policyPage === '' && slug === legalPages.privacy.slug) {
    uses.push('политика конфиденциальности личного кабинета (с ней соглашаются при регистрации)')
  }
  const target = { addresses, siteUrl: siteUrl ?? null }
  const rows = await db
    .select({
      slug: pages.slug,
      title: pages.title,
      recordTypeId: pages.recordTypeId,
      draft: pages.draft,
      published: pages.published,
    })
    .from(pages)
    .where(eq(pages.siteId, site.id))
  for (const row of rows) {
    if (row.slug === slug) continue
    const found = [...formUses(row.published, target), ...formUses(row.draft, target)]
    for (const { title, what } of found) {
      const role = what === 'policy' ? 'политика' : 'согласие'
      // У шаблона страницы записи своего адреса нет — называем его по имени
      const where =
        row.recordTypeId === null ? `на странице /${row.slug}` : `в шаблоне «${row.title}»`
      uses.push(`${role} формы «${title}» ${where}`)
    }
  }
  return [...new Set(uses)]
}
