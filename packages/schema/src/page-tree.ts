import { z } from 'zod'
import { DraftVersion } from './draft-version'
import { Uuid } from './id'
import { legalPages } from './legal'
import {
  ExistingPageSlug,
  isStandalonePageSlug,
  PageDraftVersion,
  PageSegment,
  PageSlug,
} from './page'
import { breadcrumbHomeLabel } from './search-markup'
import { canonicalPath } from './seo'

// Разделы сайта: дерево страниц живёт в самих адресах. Раздел страницы — страница, чей адрес равен
// пути без последней части. Всё здесь — чистые функции: их зовут API (под блокировкой), админка
// (показать, какие адреса сменятся) и рендерер (хлебные крошки)

/** Адрес раздела страницы; null — страница верхнего уровня. o-studii/plitka → o-studii */
export function parentPageSlug(slug: string): string | null {
  const at = slug.lastIndexOf('/')
  return at === -1 ? null : slug.slice(0, at)
}

/** Последняя часть адреса — своя часть страницы. o-studii/plitka → plitka */
export const pageSegment = (slug: string) => slug.slice(slug.lastIndexOf('/') + 1)

/** Полный адрес из раздела и своей части */
export const joinPageSlug = (parent: string | null, segment: string) =>
  parent === null ? segment : `${parent}/${segment}`

/** Все разделы над страницей, сверху вниз: a/b/c → a, a/b. У страницы верхнего уровня — пусто */
export function pageAncestors(slug: string): string[] {
  const segments = slug.split('/')
  return segments.slice(1).map((_, index) => segments.slice(0, index + 1).join('/'))
}

/** Лежит ли страница внутри раздела, на любой глубине. Сам раздел — нет */
export const isInsidePage = (slug: string, section: string) => slug.startsWith(`${section}/`)

/**
 * Адрес страницы как параметр маршрута API (`:slug`) и админки: косая черта внутри — %2F. Клиент
 * Hono подставляет параметр в адрес как есть, поэтому кодирует тот, кто зовёт
 */
export const pageSlugParam = (slug: string) => encodeURIComponent(slug)

/** Раздела нет: слова одни в API, админке и MCP */
export const missingSectionMessage = (slug: string) => {
  const parent = parentPageSlug(slug)
  return `Раздела /${parent}/ нет: сначала создайте страницу с этим адресом, потом — вложенную /${slug}/`
}

/** Какого раздела не хватает адресу среди страниц сайта, или undefined */
export function missingSection(slug: string, slugs: Iterable<string>): string | undefined {
  const parent = parentPageSlug(slug)
  if (parent === null) return undefined
  const known = slugs instanceof Set ? (slugs as Set<string>) : new Set(slugs)
  return known.has(parent) && !isStandalonePageSlug(parent) ? undefined : parent
}

/** Звено пути до страницы: главная, раздел или сама страница */
export type PageCrumb = { label: string; href: string; current: boolean }

type CrumbPage = { slug: string; title: string }

/**
 * Путь до страницы сверху вниз: главная, разделы, сама страница. Разделы берутся из sections —
 * на сайте это опубликованные страницы, поэтому неопубликованный раздел в пути пропускается.
 * homeLabel — подпись главной из «SEO → Разметка для поиска», пусто — «Главная». По этому пути
 * рендерер пишет BreadcrumbList и видимые крошки, а админка — крошки предпросмотра
 */
export function pageTrail(
  page: CrumbPage,
  sections: readonly CrumbPage[],
  homeLabel = '',
): PageCrumb[] {
  const titles = new Map(sections.map(({ slug, title }) => [slug, title]))
  const crumb = (slug: string, title: string, current = false): PageCrumb => ({
    // Пустой заголовок бывает только у старых записей: ссылка без текста не годится
    label: title.trim() || pageSegment(slug),
    href: canonicalPath(slug),
    current,
  })
  return [
    { label: homeLabel.trim() || breadcrumbHomeLabel, href: '/', current: false },
    ...pageAncestors(page.slug).flatMap((slug) => {
      const title = titles.get(slug)
      return title === undefined ? [] : [crumb(slug, title)]
    }),
    crumb(page.slug, page.title, true),
  ]
}

type CrumbContent = {
  window?: unknown
  blocks?: readonly { type?: unknown; hidden?: unknown }[] | undefined
}

/**
 * Есть ли на странице видимые крошки: у вложенной и у той, что начинается со списка записей, — это
 * раздел «Услуги» или «Портфолио», и крошки у него те же, что у записей внутри. Остальные страницы
 * верхнего уровня не меняются, а окну крошки ни к чему — ни в самом окне, ни по его адресу
 */
export const showsPageCrumbs = ({ slug, content }: { slug: string; content: CrumbContent }) =>
  content.window === undefined &&
  !isStandalonePageSlug(slug) &&
  (parentPageSlug(slug) !== null ||
    content.blocks?.find((block) => block.hidden !== true)?.type === 'record-list')

/** Видимые крошки страницы; пусто — крошек нет */
export const pageCrumbs = (
  page: CrumbPage & { content: CrumbContent },
  sections: readonly CrumbPage[],
  homeLabel = '',
) => (showsPageCrumbs(page) ? pageTrail(page, sections, homeLabel) : [])

/** Куда перенести страницу: раздел (null — верхний уровень) и своя часть адреса */
export const PageMoveTarget = z.strictObject({
  parent: ExistingPageSlug.nullable(),
  segment: PageSegment,
})
export type PageMoveTarget = z.infer<typeof PageMoveTarget>

/**
 * Тело POST /pages/:slug/move. updatedAt — версия черновика, которую видел человек; page — id
 * страницы: на её адрес с тех пор могла встать другая
 */
export const PageMoveInput = PageMoveTarget.extend({
  updatedAt: PageDraftVersion.optional(),
  page: Uuid().optional(),
  planVersion: DraftVersion.optional(),
})

/** Что именно человек подтвердил в окне удаления раздела */
export const PageRemovalQuery = z.strictObject({
  page: Uuid().optional(),
  planVersion: DraftVersion.optional(),
})
export type PageMoveInput = z.infer<typeof PageMoveInput>

/** Смена одного адреса */
export type PageMove = { from: string; to: string }
/**
 * То же с названием — строка «было → станет» в диалоге. record — id записи, если адрес меняет она,
 * а не страница
 */
export type PlannedPageMove = PageMove & { title: string; record?: string }

/**
 * Почему перенести нельзя. missing — такой страницы нет; taken — новый адрес занят другой
 * страницей (address — какой); остальное — неверная цель. field — у какого поля диалога показать
 */
export type PageMoveProblem = {
  reason: 'missing' | 'taken' | 'invalid'
  message: string
  field?: 'parent' | 'segment'
  address?: string
}
export type PageMovePlan =
  | { ok: true; moves: PlannedPageMove[] }
  | ({ ok: false } & PageMoveProblem)

/**
 * Занятый адрес сайта. Записи живут в одном пространстве адресов со страницами: их полный путь —
 * адрес страницы раздела и своя часть, поэтому переезжают они вместе с разделом. record — id записи
 */
export type AddressEntry = {
  slug: string
  title: string
  record?: string | undefined
  /** Страница — раздел типа записей: внутри неё должно оставаться место для их адресов */
  section?: boolean | undefined
}

const isPage = (entry: AddressEntry) => entry.record === undefined
const planned = (entry: AddressEntry, from: string, to: string) => ({
  from,
  to,
  title: entry.title,
  section: entry.section,
  ...(entry.record !== undefined && { record: entry.record }),
})
/** «страницей «О нас»» или «записью «Ремонт»»: кем занят адрес */
export const addressOwner = (entry: AddressEntry) =>
  `${isPage(entry) ? 'страницей' : 'записью'} «${entry.title}»`

const refuse = (problem: PageMoveProblem): PageMovePlan => ({ ok: false, ...problem })

/** Страница и вложенные в неё, раздел раньше вложенных */
const withNested = (pages: readonly AddressEntry[], slug: string) =>
  pages
    .filter((page) => page.slug === slug || isInsidePage(page.slug, slug))
    .sort(
      (a, b) => a.slug.split('/').length - b.slug.split('/').length || (a.slug < b.slug ? -1 : 1),
    )

/**
 * Новые адреса верны и свободны, а разделам типов есть куда вкладывать записи. staying — страницы, которые остаются на своих адресах, asked —
 * страница, о которой спросил человек. Если на занятый адрес перешла бы не она, а вложенная, отказ
 * называет и её: иначе непонятно, при чём тут этот адрес
 */
function checkedPlan(
  moves: readonly (PlannedPageMove & Pick<AddressEntry, 'section'>)[],
  staying: readonly AddressEntry[],
  asked: string,
): PageMovePlan {
  const taken = new Map(staying.map((page) => [page.slug, page]))
  for (const { from, to, title, record, section } of moves) {
    const subject = record === undefined ? 'Страница' : 'Запись'
    const parsed = PageSlug.safeParse(to)
    if (!parsed.success) {
      const why = parsed.error.issues[0]?.message ?? 'неверный адрес'
      return refuse({
        reason: 'invalid',
        field: 'segment',
        address: to,
        message: `${subject} «${title}» (/${from}/) получила бы адрес /${to}/. ${why}`,
      })
    }
    const other = taken.get(to)
    if (other) {
      return refuse({
        reason: 'taken',
        field: 'segment',
        address: to,
        message: `Адрес /${to}/ занят ${addressOwner(other)}${
          from !== asked ? `: на него перешла бы ${subject.toLowerCase()} «${title}»` : ''
        }. Поменяйте один из адресов`,
      })
    }
    const issue = section ? recordSectionIssue(to) : undefined
    if (issue) return refuse({ reason: 'invalid', field: 'parent', address: to, message: issue })
  }
  return { ok: true, moves: moves.map(({ section: _section, ...move }) => move) }
}

/**
 * Перенос страницы со всеми вложенными: какие адреса на какие сменятся. Пустой список — страница
 * уже там. pages — все страницы сайта и записи с адресами
 */
export function planPageMove(
  pages: readonly AddressEntry[],
  slug: string,
  { parent, segment }: PageMoveTarget,
): PageMovePlan {
  const moving = withNested(pages, slug)
  if (moving[0]?.slug !== slug || !isPage(moving[0]))
    return refuse({ reason: 'missing', message: 'Страница не найдена' })
  if (isStandalonePageSlug(slug)) {
    return refuse({
      reason: 'invalid',
      message: 'Адрес главной и страницы 404 не меняется: на нём держится сайт',
    })
  }
  if (parent !== null) {
    if (parent === slug || isInsidePage(parent, slug)) {
      return refuse({
        reason: 'invalid',
        field: 'parent',
        message: 'Перенести страницу внутрь неё самой нельзя: выберите другой раздел',
      })
    }
    if (isStandalonePageSlug(parent)) {
      return refuse({
        reason: 'invalid',
        field: 'parent',
        message: 'Главная и страница 404 не бывают разделами: выберите другую страницу',
      })
    }
    if (!pages.some((page) => page.slug === parent && isPage(page))) {
      return refuse({
        reason: 'invalid',
        field: 'parent',
        message: `Раздела /${parent}/ нет: возможно, его удалили или перенесли`,
      })
    }
  }
  const target = joinPageSlug(parent, segment)
  if (target === slug) return { ok: true, moves: [] }
  if (isStandalonePageSlug(target)) {
    return refuse({
      reason: 'invalid',
      field: 'segment',
      message: `Адрес /${target}/ занят служебной страницей сайта: выберите другой`,
    })
  }
  const own = new Set(moving.map((page) => page.slug))
  return checkedPlan(
    moving.map((page) => planned(page, page.slug, `${target}${page.slug.slice(slug.length)}`)),
    pages.filter((page) => !own.has(page.slug)),
    slug,
  )
}

/**
 * Удаление раздела: вложенные страницы остаются и поднимаются на уровень выше. Список — их адреса,
 * раздел раньше вложенных: в этом порядке адреса и меняют, тогда новый всегда уже свободен
 */
export function planPageRemoval(pages: readonly AddressEntry[], slug: string): PageMovePlan {
  const [removed, ...nested] = withNested(pages, slug)
  if (removed?.slug !== slug || !isPage(removed)) {
    return refuse({ reason: 'missing', message: 'Страница не найдена' })
  }
  const parent = parentPageSlug(slug)
  const own = new Set([slug, ...nested.map((page) => page.slug)])
  return checkedPlan(
    nested.map((page) =>
      planned(page, page.slug, joinPageSlug(parent, page.slug.slice(slug.length + 1))),
    ),
    pages.filter((page) => !own.has(page.slug)),
    slug,
  )
}

/** Запись, которой нужен новый адрес. from — прежний полный адрес; null — раздела у типа не было */
export type RecordPlacement = { id: string; title: string; from: string | null; to: string }

/**
 * Новые адреса записей: сменилась своя часть у одной или раздел у всего типа. entries — все страницы
 * и записи с адресами. Записи, у которых адреса не было, в moves не попадают: ссылок на них нет
 */
export function planRecordMoves(
  entries: readonly AddressEntry[],
  records: readonly RecordPlacement[],
): PageMovePlan {
  const own = new Set(records.map((record) => record.id))
  const plan = checkedPlan(
    records.map(({ id, title, from, to }) =>
      planned({ slug: to, title, record: id }, from ?? to, to),
    ),
    entries.filter((entry) => entry.record === undefined || !own.has(entry.record)),
    records.length === 1 ? (records[0]?.from ?? records[0]?.to ?? '') : '',
  )
  if (!plan.ok) return plan
  const placed = new Set(records.filter((record) => record.from !== null).map(({ id }) => id))
  return {
    ok: true,
    moves: plan.moves.filter(
      ({ from, to, record }) => from !== to && record !== undefined && placed.has(record),
    ),
  }
}

/**
 * Почему страница не может быть разделом записей, или undefined. Адреса записей лежат внутри
 * раздела: у главной и 404 вложенных не бывает, а на последнем уровне для них уже нет места
 */
export function recordSectionIssue(slug: string): string | undefined {
  if (isStandalonePageSlug(slug)) {
    return 'Главная и страница 404 не бывают разделами: выберите другую страницу'
  }
  return PageSlug.safeParse(joinPageSlug(slug, 'a')).success
    ? undefined
    : `Страница /${slug}/ разделом записей быть не может: внутри неё адреса уже не поместятся`
}

/**
 * Почему адрес страницы-документа менять нельзя, или undefined. Политику без выбора в «Cookie и
 * согласие» и согласие сайт находит по постоянным адресам: после переноса ссылки подвала, плашки и
 * кабинета пропали бы. Политика, выбранная в настройках, переносится — настройка идёт за ней
 */
export function pageMoveLock(slug: string, policyPage: string): string | undefined {
  if (slug === legalPages.privacy.slug && policyPage === '') {
    return `Сайт находит политику по адресу /${slug}/. Сначала выберите эту страницу в «SEO → Cookie и согласие», тогда её можно будет перенести`
  }
  if (slug === legalPages.consent.slug) {
    return `Адрес /${slug}/ менять нельзя: по нему подвал сайта находит согласие на обработку персональных данных`
  }
  return undefined
}
