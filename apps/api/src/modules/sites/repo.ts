import {
  collectMediaRefs,
  formAnchorIssues,
  legacyTheme,
  MAIN_PAGE_SLUG,
  newSiteSettings,
  type PageBlock,
  type PageContent,
  type PageListQuery,
  parentPageSlug,
  SITE_NAME_MAX,
  type StoredSiteSettings,
  type Theme,
} from '@averra/schema'
import { and, asc, count, eq, ilike, isNotNull, isNull, max, or, sql } from 'drizzle-orm'
import type { Actor } from '../../auth/access'
import type { Db } from '../../db/client'
import { pageRevisions, pages, siteMembers, sites } from '../../db/schema'
import type { Tx } from '../../mail/outbox'
import { mediaGone } from '../shared/media-library'
import { ordinaryPage } from '../shared/pages'
import { recordAt } from '../shared/record-addresses'
import { lockPageTree } from './move'

/**
 * Название сайта установки, когда SITE_NAME не задан: домен сайта (из SITE_URL), а без него —
 * «Мой сайт». Дальше название живёт в базе: SITE_NAME и SITE_URL его не меняют
 */
export function defaultSiteName(siteUrl: string | undefined) {
  // Название — до 80 символов (SiteName), а домен бывает длиннее
  return siteUrl ? new URL(siteUrl).hostname.slice(0, SITE_NAME_MAX) : 'Мой сайт'
}

/** Есть ли раздел у нового вложенного адреса. Звать под lockPageTree: иначе раздел могут удалить */
async function sectionExists(tx: Tx, siteId: string, slug: string) {
  const parent = parentPageSlug(slug)
  if (parent === null) return true
  const [section] = await tx
    .select({ id: pages.id })
    .from(pages)
    .where(and(eq(pages.siteId, siteId), eq(pages.slug, parent), ordinaryPage))
  return section !== undefined
}

/** Откатывает запись черновика, картинку которого удалили */
class MediaGoneError extends Error {}

export class FormAnchorConflict extends Error {
  constructor(readonly issues: ReturnType<typeof formAnchorIssues>) {
    super(issues[0]?.message)
  }
}

export function sitesRepo(db: Db | Tx) {
  const unpublished = sql<boolean>`(${pages.published} is null
    or ${pages.draft} is distinct from ${pages.published}
    or ${pages.title} is distinct from ${pages.publishedTitle})`
  const pageListWhere = (siteId: string, filters: PageListQuery) => {
    // Поиск буквальный: проценты и подчёркивания в заголовке не становятся шаблоном SQL.
    const q = filters.q?.replace(/[\\%_]/g, '\\$&')
    return and(
      eq(pages.siteId, siteId),
      ordinaryPage,
      q ? or(ilike(pages.title, `%${q}%`), ilike(pages.slug, `%${q}%`)) : undefined,
      filters.state === 'draft' ? isNull(pages.published) : undefined,
      filters.state === 'published' ? isNotNull(pages.published) : undefined,
      filters.state === 'unpublished' ? unpublished : undefined,
    )
  }
  const pageIs = (siteId: string, slug: string) =>
    and(eq(pages.siteId, siteId), eq(pages.slug, slug))

  /**
   * Сайт установки: одна установка — один сайт. Если сайтов в базе несколько (старые базы
   * разработки), это созданный первым, при равном времени — с меньшим id. Правило, а не
   * признак в базе: почему — в документации, «Решения → Одна установка — один сайт».
   * undefined — сайтов нет (API создаёт сайт при старте, см. ensureInstallationSite)
   */
  async function installationSite() {
    const [site] = await db
      .select()
      .from(sites)
      .orderBy(asc(sites.createdAt), asc(sites.id))
      .limit(1)
    return site
  }

  /**
   * Сайт создаётся сразу с главной: пустой черновик под названием сайта, не опубликован.
   * Без главной у сайта нет корня, а её же запрещено удалять — пусть она будет всегда.
   * settings — настройки SEO; без них — по умолчанию (сайт открыт поисковикам).
   * Подтверждение посетителю «заявка получена» у нового сайта выключено: это письмо на адрес,
   * который вводит аноним, и владелец включает его сам в «Заявках». Умолчание колонки (true)
   * не трогаем — у сайтов прежних установок остаётся то, что было
   */
  function createSite(name: string, theme: Theme, settings: Partial<StoredSiteSettings> = {}) {
    return db.transaction(async (tx) => {
      const [site] = await tx
        .insert(sites)
        // Тема — сразу опубликованная, и её проекция в прежнем формате: её читает версия до
        // редактора тем, если установку откатят
        .values({
          name,
          theme: legacyTheme(theme),
          themePublished: theme,
          settings,
          leadConfirmation: false,
        })
        .returning({ id: sites.id, name: sites.name })
      if (!site) throw new Error('База не вернула созданный сайт')
      await tx
        .insert(pages)
        .values({ siteId: site.id, slug: MAIN_PAGE_SLUG, title: name, draft: { blocks: [] } })
      return site
    })
  }

  /**
   * Запись черновика и проверка его картинок в одной транзакции. Удаление картинки держит строку
   * сайта (media/repo.ts): либо оно дождётся этой записи и увидит ссылку, либо запись дождётся его
   * и откатится. Строка сайта — после страницы: в том же порядке их берут публикация, вставка
   * страницы (внешний ключ) и загрузка шаблона сайта, иначе они ждали бы друг друга
   */
  async function writeWithMedia<T>(
    siteId: string,
    content: PageContent,
    write: (tx: Tx) => Promise<T>,
  ): Promise<T | 'media'> {
    const ids = collectMediaRefs(content).map((ref) => ref.mediaId)
    try {
      return await db.transaction(async (tx) => {
        const written = await write(tx)
        if (ids.length > 0) {
          await tx.select({ id: sites.id }).from(sites).where(eq(sites.id, siteId)).for('key share')
          if (await mediaGone(tx, siteId, ids)) throw new MediaGoneError()
        }
        return written
      })
    } catch (error) {
      if (error instanceof MediaGoneError) return 'media'
      throw error
    }
  }

  return {
    /** Сайты, которые видит пришедший: владелец — все, участник — свои, токен — один свой */
    list(actor: Actor) {
      const columns = { id: sites.id, name: sites.name }
      const order = asc(sites.createdAt)
      if (actor.kind === 'token') {
        return db.select(columns).from(sites).where(eq(sites.id, actor.siteId)).orderBy(order)
      }
      if (actor.user.role === 'owner') return db.select(columns).from(sites).orderBy(order)
      return db
        .select(columns)
        .from(sites)
        .innerJoin(siteMembers, eq(siteMembers.siteId, sites.id))
        .where(eq(siteMembers.userId, actor.user.id))
        .orderBy(order)
    },

    async find(siteId: string) {
      const [site] = await db.select().from(sites).where(eq(sites.id, siteId))
      return site
    },

    installationSite,

    /** Сколько сайтов в базе: больше одного бывает только в старых базах разработки */
    async count() {
      const [row] = await db.select({ n: count() }).from(sites)
      return row?.n ?? 0
    },

    /**
     * Сайт установки, а если в базе нет ни одного — создаёт его (с главной). Так сайт появляется
     * при первом запуске API, без отдельного шага установки. created — создан ли он сейчас.
     * Новый сайт скрыт от поисковиков: его делают на настоящем домене до запуска, и недоделанный
     * сайт не должен попасть в индекс. Открывают его в разделе «SEO» при запуске
     */
    async ensureInstallationSite(name: string, theme: Theme) {
      const existing = await installationSite()
      if (existing) return { site: existing, created: false }
      await createSite(name, theme, newSiteSettings())
      const site = await installationSite()
      if (!site) throw new Error('База не вернула созданный сайт')
      return { site, created: true }
    },

    createSite,

    /** Страницы для списка в админке: главная первой, остальные по адресу */
    listPages(siteId: string, filters: PageListQuery = {}) {
      const query = db
        .select({
          id: pages.id,
          slug: pages.slug,
          title: pages.title,
          updatedAt: pages.updatedAt,
          publishedAt: pages.publishedAt,
          // jsonb сравнивается по смыслу, а не по тексту: то же содержимое, сохранённое
          // ещё раз, изменением не считается
          hasUnpublishedChanges: unpublished,
        })
        .from(pages)
        .where(pageListWhere(siteId, filters))
        .orderBy(sql`${pages.slug} <> ${MAIN_PAGE_SLUG}`, asc(pages.slug))
      return filters.limit === undefined
        ? query
        : query.limit(filters.limit).offset(filters.offset ?? 0)
    },

    /**
     * Блоки черновиков всех страниц сайта одним запросом — для меню и крошек предпросмотра:
     * заголовок страницы, id, тип, скрытие и курс блоков кабинета. Остальные поля блоков не нужны,
     * поэтому их не читаем:
     * полные страницы по одной занимали пул соединений и гнали из базы мегабайты JSON
     */
    draftBlockOutlines(siteId: string) {
      return db
        .select({
          slug: pages.slug,
          title: pages.title,
          // Только поля, которые читают меню и landingCourseSlugs: тип блока и курс кабинета
          blocks: sql<PageBlock[]>`(
            select coalesce(
              jsonb_agg(
                jsonb_strip_nulls(jsonb_build_object(
                  'id', block->'id',
                  'type', block->'type',
                  'hidden', block->'hidden',
                  'props', jsonb_build_object('courseSlug', block->'props'->'courseSlug')
                ))
                order by position
              ),
              '[]'::jsonb
            )
            from jsonb_array_elements(${pages.draft}->'blocks')
              with ordinality as item(block, position)
          )`,
        })
        .from(pages)
        .where(and(eq(pages.siteId, siteId), ordinaryPage))
        .orderBy(sql`${pages.slug} <> ${MAIN_PAGE_SLUG}`, asc(pages.slug))
    },

    async countPages(siteId: string, filters: PageListQuery) {
      const [row] = await db
        .select({ total: count() })
        .from(pages)
        .where(pageListWhere(siteId, filters))
      return row?.total ?? 0
    },

    /** Страница или шаблон страницы записи: шаблон открывают в редакторе по адресу -<ключ типа> */
    async findPage(siteId: string, slug: string) {
      const [page] = await db.select().from(pages).where(pageIs(siteId, slug))
      return page
    },

    /**
     * Опубликована ли страница и id её опубликованных блоков — для ссылок кнопки и меню. Полная
     * строка — это черновик и публикация (у живого лендинга ~2×110 КБ JSON), а нужны только id
     */
    async publishedBlockIds(siteId: string, slug: string) {
      const [page] = await db
        .select({
          slug: pages.slug,
          published: isNotNull(pages.published).mapWith(Boolean),
          blocks: sql<{ id: string; hidden: boolean }[] | null>`(
            select jsonb_agg(jsonb_build_object(
              'id', block->>'id',
              'hidden', coalesce((block->>'hidden')::boolean, false)
            ))
            from jsonb_array_elements(${pages.published}->'blocks') as block
          )`,
        })
        .from(pages)
        .where(and(pageIs(siteId, slug), ordinaryPage))
      if (!page?.published) return undefined
      const blocks = page.blocks ?? []
      return {
        slug: page.slug,
        blockIds: blocks.filter(({ hidden }) => !hidden).map(({ id }) => id),
        hiddenBlockIds: blocks.filter(({ hidden }) => hidden).map(({ id }) => id),
      }
    },

    /**
     * Новая страница — только черновик. Если адрес занят, возвращает undefined; у вложенного адреса
     * нет раздела — 'section', по адресу есть запись — 'record'. Занятость страницей проверяет уникальный индекс, а не отдельный запрос перед вставкой:
     * две одновременные попытки не дадут 500, вторая просто получит «занято»
     */
    createPage(siteId: string, slug: string, title: string, content: PageContent) {
      return db.transaction(async (tx) => {
        await lockPageTree(tx, siteId)
        if (!(await sectionExists(tx, siteId, slug))) return 'section' as const
        if (await recordAt(tx, siteId, slug)) return 'record' as const
        const [page] = await tx
          .insert(pages)
          .values({ siteId, slug, title, draft: content })
          .onConflictDoNothing({ target: [pages.siteId, pages.slug] })
          .returning()
        return page
      })
    },

    /**
     * Создаёт страницу или заменяет её черновик. Опубликованная версия не меняется. 'media' —
     * картинку черновика успели удалить из медиатеки, 'section' — у нового вложенного адреса нет
     * раздела, 'record' — по нему уже есть запись; во всех случаях ничего не записано
     */
    saveDraft(siteId: string, slug: string, title: string, content: PageContent) {
      return writeWithMedia(siteId, content, async (tx) => {
        await lockPageTree(tx, siteId)
        if (!(await sectionExists(tx, siteId, slug))) {
          // Раздела нет, но страница есть: такое оставляет откат на версию без разделов, которая
          // удалила раздел. Править страницу это не мешает
          const [known] = await tx.select({ id: pages.id }).from(pages).where(pageIs(siteId, slug))
          if (!known) return 'section' as const
        }
        if (await recordAt(tx, siteId, slug)) return 'record' as const
        const [page] = await tx
          .insert(pages)
          .values({ siteId, slug, title, draft: content })
          .onConflictDoUpdate({
            target: [pages.siteId, pages.slug],
            set: { title, draft: content, updatedAt: new Date() },
          })
          .returning()
        if (!page) throw new Error('База не вернула сохранённую страницу')
        return page
      })
    },

    /**
     * Меняет черновик только существующей страницы. Нет такой — undefined. expected — версия
     * черновика (updatedAt), которую видел редактор: другая — тоже undefined, черновик не меняется.
     * Сверка и запись — одним UPDATE, так что правка между ними не проскочит. seen — id страницы,
     * которую видел редактор: по адресу уже другая — тоже undefined, даже если версия совпала.
     * 'media' — картинку черновика успели удалить из медиатеки, ничего не записано
     */
    updateDraft(
      siteId: string,
      slug: string,
      title: string,
      content: PageContent,
      expected?: string,
      seen?: string,
    ) {
      return writeWithMedia(siteId, content, async (tx) => {
        const [page] = await tx
          .update(pages)
          .set({ title, draft: content, updatedAt: new Date() })
          .where(and(pageIs(siteId, slug), seenPageIs(expected, seen)))
          .returning()
        return page
      })
    },

    /**
     * Публикация — копия черновика и заголовка в опубликованную версию плюс запись в историю.
     * Одна транзакция: публикации без версии в истории (и наоборот) не бывает
     */
    publish(siteId: string, slug: string, actor: Actor, expected?: string, seen?: string) {
      return db.transaction((tx) => publishPage(tx, siteId, slug, actor, expected, seen))
    },

    /** Сайты, у которых есть опубликованные страницы: их сайт на сервере должен быть собран */
    async sitesWithPublishedPages() {
      const rows = await db
        .selectDistinct({ siteId: pages.siteId })
        .from(pages)
        .where(and(isNotNull(pages.published), ordinaryPage))
      return rows.map((row) => row.siteId)
    },

    /** Страницы сайта без шаблонов записей: своего адреса у шаблона нет */
    async publishedPages(siteId: string) {
      const rows = await db
        .select({
          id: pages.id,
          slug: pages.slug,
          title: pages.publishedTitle,
          content: pages.published,
          publishedAt: pages.publishedAt,
        })
        .from(pages)
        .where(and(eq(pages.siteId, siteId), isNotNull(pages.published), ordinaryPage))
        .orderBy(asc(pages.slug))
      // published и published_title заполнены вместе — это держит CHECK в базе
      // (pages_published_with_title), так что фильтр только сужает типы и страниц не теряет.
      // Сравниваем с null, а не на истинность: пустой заголовок — тоже заголовок.
      // publishedAt — дата страницы в sitemap.xml (lastmod)
      return rows.flatMap(({ id, slug, title, content, publishedAt }) =>
        content !== null && title !== null ? [{ id, slug, title, content, publishedAt }] : [],
      )
    },
  }
}

/**
 * Черновик страницы той версии, что видел редактор. Версия — updatedAt из ответа API: в JSON он
 * с точностью до миллисекунд, а база хранит микросекунды (у новой страницы время ставит сама
 * база), поэтому сравниваем с точностью до миллисекунд
 */
function draftVersionIs(expected: string) {
  return sql`date_trunc('milliseconds', ${pages.updatedAt}) = ${expected}::timestamptz`
}

/**
 * По адресу та самая страница той самой версии. Версия одна не отличит страницу от вставшей на её
 * адрес: у страниц одного импорта время правки общее, а перенос его не меняет
 */
const seenPageIs = (expected?: string, seen?: string) =>
  and(expected ? draftVersionIs(expected) : undefined, seen ? eq(pages.id, seen) : undefined)

/**
 * Публикация из админки и первоначального импорта пишет одинаковую историю. expected — версия
 * черновика, которую видел редактор, seen — id самой страницы: другая версия или другая страница
 * по этому адресу — undefined, на сайт ничего не уходит
 */
export async function publishPage(
  tx: Tx,
  siteId: string,
  slug: string,
  actor?: Actor,
  expected?: string,
  seen?: string,
) {
  const [page] = await tx
    .update(pages)
    .set({
      published: sql`${pages.draft}`,
      publishedTitle: sql`${pages.title}`,
      publishedAt: new Date(),
    })
    .where(and(eq(pages.siteId, siteId), eq(pages.slug, slug), seenPageIs(expected, seen)))
    .returning()
  if (!page) return undefined
  const { published, publishedTitle, publishedAt } = page
  if (!published || publishedTitle === null || !publishedAt) {
    throw new Error('База не вернула опубликованную версию страницы')
  }

  // Проверяем саму публикацию под замком строки. Ошибка откатывает и UPDATE.
  const conflicts = formAnchorIssues(published.blocks)
  if (conflicts.length) throw new FormAnchorConflict(conflicts)

  // Номер считаем после UPDATE: он держит блокировку строки страницы, и две
  // одновременные публикации одной страницы получат номера по очереди
  const [last] = await tx
    .select({ version: max(pageRevisions.version) })
    .from(pageRevisions)
    .where(eq(pageRevisions.pageId, page.id))
  await tx.insert(pageRevisions).values({
    siteId,
    pageId: page.id,
    version: (last?.version ?? 0) + 1,
    // Снимок — из того, что вернул UPDATE: в истории ровно то, что ушло на сайт
    title: publishedTitle,
    content: published,
    publishedBy: actor?.kind === 'user' ? actor.user.id : null,
    publishedByToken: actor?.kind === 'token' ? actor.tokenId : null,
    publishedAt,
  })
  return page
}
