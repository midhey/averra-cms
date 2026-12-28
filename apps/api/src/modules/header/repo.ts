import {
  blocks as blockCatalog,
  customPlaceIssues,
  draftVersion,
  type Header,
  type HeaderTargetBlock,
  type HeaderTargetPage,
  headerMediaIds,
  MAIN_PAGE_SLUG,
  overlayFits,
  plainAccent,
  SEARCH_SLUG,
  sameHeader,
  sameHeaderLook,
  showsPageCrumbs,
} from '@averra/schema'
import { and, asc, eq, sql } from 'drizzle-orm'
import type { Actor } from '../../auth/access'
import type { Db } from '../../db/client'
import { media, pages, sites } from '../../db/schema'
import type { Issue } from '../../errors'
import type { Tx } from '../../mail/outbox'
import { placeMediaIssues } from '../custom-blocks/place-media'
import { placeDefinitions } from '../custom-blocks/repo'
import { mediaGone } from '../shared/media-library'
import { ordinaryPage } from '../shared/pages'
import { recordTargets } from '../shared/record-addresses'
import { draftHeader, publishedHeader } from '../shared/stored-header'
import { recordSiteRevision } from '../site-revisions/repo'

const columns = { headerPublished: sites.headerPublished, headerDraft: sites.headerDraft }

/**
 * Шапка для экрана «Шапка и подвал»: черновик, что на сайте (null — шапку ещё не публиковали),
 * есть ли разница и версия черновика (draft-version.ts)
 */
export type HeaderState = {
  draft: Header
  published: Header | null
  unpublished: boolean
  version: string
}

const stateOf = (row: { headerPublished: unknown; headerDraft: unknown }): HeaderState => {
  const draft = draftHeader(row)
  const published = publishedHeader(row)
  return {
    draft,
    published,
    unpublished: !published || !sameHeader(draft, published),
    version: draftVersion(draft),
  }
}

const typeTitles = new Map<string, string>(blockCatalog.map((block) => [block.type, block.title]))

type StoredBlock = { id?: unknown; type?: unknown; props?: unknown; hidden?: unknown }
type StoredContent = {
  blocks?: StoredBlock[]
  hideHeader?: unknown
  hideFooter?: unknown
  window?: unknown
} | null

/** Заголовок блока, если он есть: «Наши цены» понятнее, чем #pricing-1 */
function blockLabel(block: StoredBlock) {
  const props = block.props as { title?: unknown } | undefined
  // Заголовки с *акцентом* в списке цели — без звёздочек: это подпись, а не разметка
  const title = typeof props?.title === 'string' ? plainAccent(props.title).trim() : ''
  return title === '' ? null : title
}

/** Блоки страницы для выбора цели: сначала черновик в его порядке, потом то, что только на сайте */
function targetBlocks(draft: StoredContent, published: StoredContent): HeaderTargetBlock[] {
  const publishedBlocks = (published?.blocks ?? []).filter((block) => block.hidden !== true)
  const draftBlocks = (draft?.blocks ?? []).filter((block) => block.hidden !== true)
  const onSite = new Set(publishedBlocks.map((block) => String(block.id)))
  const inDraft = new Set(draftBlocks.map((block) => String(block.id)))
  const seen = new Set<string>()
  return [...draftBlocks, ...publishedBlocks].flatMap((block) => {
    const id = String(block.id)
    if (seen.has(id)) return []
    seen.add(id)
    const type = String(block.type)
    return [
      {
        id,
        type,
        label: blockLabel(block) ?? typeTitles.get(type) ?? null,
        draft: inDraft.has(id),
        published: onSite.has(id),
      },
    ]
  })
}

/** Страницы сайта с блоками черновика и сайта, потом записи со своей страницей — в транзакции или без */
async function targetsOf(db: Db | Tx, siteId: string): Promise<HeaderTargetPage[]> {
  const rows = await db
    .select({
      slug: pages.slug,
      title: pages.title,
      publishedTitle: pages.publishedTitle,
      draft: pages.draft,
      published: pages.published,
    })
    .from(pages)
    .where(and(eq(pages.siteId, siteId), ordinaryPage))
    .orderBy(sql`${pages.slug} <> ${MAIN_PAGE_SLUG}`, asc(pages.slug))
  const ownPages = rows.map((row): HeaderTargetPage => {
    const published = row.published as StoredContent
    return {
      slug: row.slug,
      title: row.title,
      publishedTitle: row.publishedTitle,
      published: published !== null,
      hideHeader: published?.hideHeader === true,
      hideFooter: published?.hideFooter === true,
      // На странице с хлебными крошками шапка прозрачной не бывает (siteHeaderView)
      overlay:
        !showsPageCrumbs({ slug: row.slug, content: published ?? {} }) &&
        overlayFits(
          (published?.blocks ?? [])
            .filter((block) => block.hidden !== true)
            .map((block) => ({
              type: String(block.type),
              props: block.props,
            })),
        ),
      blocks: targetBlocks(row.draft as StoredContent, published),
    }
  })
  return [
    ...ownPages,
    // Прозрачной шапки на странице записи не бывает: на ней всегда хлебные крошки раздела
    ...(await recordTargets(db, siteId)).map((record) => ({
      ...record,
      overlay: false,
      blocks: [],
    })),
  ]
}

async function logoIssuesOf(db: Db | Tx, siteId: string, header: Header): Promise<Issue[]> {
  if (!header.logo) return []
  const [found] = await db
    .select({ id: media.id })
    .from(media)
    .where(and(eq(media.siteId, siteId), eq(media.id, header.logo)))
  return found ? [] : [{ path: 'logo', message: 'Картинки нет в медиатеке сайта: выберите другую' }]
}

/**
 * Страница /search из времён до поиска: с включённым поиском по этому адресу открывался бы он, а не
 * она. Записи проверять не нужно: их адреса всегда внутри раздела (раздел/запись)
 */
async function searchIssuesOf(db: Db | Tx, siteId: string, header: Header): Promise<Issue[]> {
  if (!header.search) return []
  const [page] = await db
    .select({ title: pages.title })
    .from(pages)
    .where(and(eq(pages.siteId, siteId), eq(pages.slug, SEARCH_SLUG), ordinaryPage))
  if (!page) return []
  return [
    {
      path: 'search',
      message: `Адрес /${SEARCH_SLUG} занят страницей «${page.title}»: удалите её или смените ей адрес`,
    },
  ]
}

export function headerRepo(db: Db | Tx) {
  return {
    async read(siteId: string): Promise<HeaderState | undefined> {
      const [row] = await db.select(columns).from(sites).where(eq(sites.id, siteId))
      return row && stateOf(row)
    },

    /**
     * Страницы сайта с блоками — цели меню и кнопки: что можно выбрать и что из этого на сайте.
     * Главная первой, остальные по адресу, как в списке страниц
     */
    targets: (siteId: string) => targetsOf(db, siteId),

    /** Логотип — картинка медиатеки этого сайта (SVG можно): чужую или удалённую не поставить */
    logoIssues: (siteId: string, header: Header) => logoIssuesOf(db, siteId, header),

    /** Поиск не включить, пока адрес /search занят страницей */
    searchIssues: (siteId: string, header: Header) => searchIssuesOf(db, siteId, header),

    /**
     * Черновик шапки. Сайт на сервере не меняется. undefined — сайта нет. lookLocked — вид менять
     * нельзя (администратор сайта): тогда вид сверяется с текущим черновиком в той же транзакции
     * под блокировкой строки, а не отдельным чтением, — владелец не успеет поменять его между
     * ними; изменённый вид — 'look', ничего не записано. version — версия черновика, от которой шли
     * правки: другая — 'changed', ничего не записано. 'media' — картинку успели удалить из
     * медиатеки после проверки маршрута
     */
    saveDraft(
      siteId: string,
      header: Header,
      lookLocked = false,
      version?: string,
    ): Promise<HeaderState | 'look' | 'changed' | 'media' | undefined> {
      return db.transaction(async (tx) => {
        const [current] = await tx
          .select(columns)
          .from(sites)
          .where(eq(sites.id, siteId))
          .for('update')
        if (!current) return undefined
        const state = stateOf(current)
        if (version !== undefined && state.version !== version) return 'changed'
        if (lookLocked && !sameHeaderLook(state.draft, header)) return 'look'
        if (await mediaGone(tx, siteId, headerMediaIds(header))) return 'media'
        const [row] = await tx
          .update(sites)
          .set({ headerDraft: header })
          .where(eq(sites.id, siteId))
          .returning(columns)
        return row && stateOf(row)
      })
    },

    /**
     * Публикация черновика: он становится шапкой сайта. Перед ней — логотип ещё в медиатеке и
     * check: ведут ли пункты меню на опубликованное. Замечания возвращаются как есть,
     * ничего не меняя. Строка сайта заблокирована до конца: черновик не поменяется между чтением и
     * записью. version — версия черновика, который видел человек: другая — changed, на сайт ничего
     * не уходит (меню агента, которого человек не видел, так не опубликовать)
     */
    publish(
      siteId: string,
      check: (draft: Header, targets: HeaderTargetPage[]) => Issue[],
      actor: Actor,
      version?: string,
    ) {
      return db.transaction(async (tx) => {
        const [row] = await tx.select(columns).from(sites).where(eq(sites.id, siteId)).for('update')
        if (!row) return undefined
        const draft = draftHeader(row)
        if (version !== undefined && draftVersion(draft) !== version) {
          return { changed: true as const, problem: undefined, state: undefined }
        }
        // Свой вид — только опубликованное определение шапки, и его поля должны подойти
        const problem = [
          ...(await logoIssuesOf(tx, siteId, draft)),
          ...(await searchIssuesOf(tx, siteId, draft)),
          ...check(draft, await targetsOf(tx, siteId)),
          ...customPlaceIssues(
            draft.custom,
            'header',
            await placeDefinitions(tx, siteId, 'published'),
          ),
          ...(await placeMediaIssues(tx, siteId, draft.custom)),
        ]
        if (problem.length > 0) return { changed: false as const, problem, state: undefined }
        const [saved] = await tx
          .update(sites)
          .set({ headerPublished: draft, headerDraft: null })
          .where(eq(sites.id, siteId))
          .returning(columns)
        if (!saved) throw new Error('База не вернула сайт после публикации шапки')
        await recordSiteRevision(tx, siteId, 'header', draft, actor)
        return { changed: false as const, problem: undefined, state: stateOf(saved) }
      })
    },

    /**
     * Убрать шапку с сайта: на страницах её больше нет, а настройки остаются черновиком — их можно
     * опубликовать снова. undefined — сайта нет
     */
    unpublish(siteId: string) {
      return db.transaction(async (tx) => {
        const [row] = await tx.select(columns).from(sites).where(eq(sites.id, siteId)).for('update')
        if (!row) return undefined
        const [saved] = await tx
          .update(sites)
          .set({ headerPublished: null, headerDraft: draftHeader(row) })
          .where(eq(sites.id, siteId))
          .returning(columns)
        if (!saved) throw new Error('База не вернула сайт после того, как шапку убрали')
        return { wasOnSite: row.headerPublished !== null, state: stateOf(saved) }
      })
    },
  }
}
