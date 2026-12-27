import {
  ACCOUNT_SLUG,
  LegalDocument,
  legalPageContent,
  legalPages,
  MAIN_PAGE_SLUG,
  normalizeRedirectPath,
  redirectTableIssues,
  type SiteSettings,
  SiteSettingsPatch,
  SVG_MIME_TYPE,
  svgIconMessage,
  svgSocialMessage,
  Uuid,
} from '@averra/schema'
import { Hono } from 'hono'
import { z } from 'zod'
import { type AuthEnv, notFound, requireSite } from '../../auth/middleware'
import type { Db } from '../../db/client'
import { conflict, type Issue } from '../../errors'
import { errorForLog } from '../../log-error'
import { ICON_FILES, type IconRenderer } from '../../media/favicon'
import { type MediaStorage, mediaKey } from '../../media/storage'
import type { NotifyDeps } from '../../notifications/notify'
import type { SitePublisher } from '../../publish/queue'
import { settingsChanged } from '../../settings-version'
import { draftVersionQuery, validate } from '../../validate'
import { findMediaFiles, mediaTypesForSite } from '../shared/media-library'
import { recordAddresses } from '../shared/record-addresses'
import { effectiveSiteUrl, sameSitePathOf } from '../shared/site-url'
import { publishedTheme } from '../shared/stored-theme'
import { sitesRepo } from '../sites/repo'
import { legalFacts } from './legal'
import { settingsRepo } from './repo'

const SiteParams = z.object({ siteId: Uuid() })
const NewLegalPage = z.strictObject({
  document: LegalDocument,
  /** Страница уже есть: заменить её черновик свежим шаблоном (опубликованная версия остаётся) */
  replaceDraft: z.boolean().optional(),
})

const pagePath = (slug: string) => (slug === MAIN_PAGE_SLUG ? '/' : `/${slug}`)

type SettingsDeps = {
  db: Db
  /** Адрес установки (SITE_URL): адрес сайта по умолчанию */
  siteUrl: string | undefined
  publisher?: SitePublisher
  log: (message: string) => void
  storage: MediaStorage
  /** Набор иконок сайта: SVG пробуется растеризовать до сохранения в настройку icon */
  icons: IconRenderer
  /** Каналы уведомлений сейчас: шаблон политики называет почту, только если заявки уходят ею */
  notify: () => NotifyDeps
}

/**
 * SEO и настройки сайта (раздел «SEO» админки): монтируется на /sites/:siteId/settings. Права —
 * site.settings (владелец и администратор сайта, auth/access.ts). Сохранение пересобирает сайт:
 * всё отсюда — в HTML каждой страницы, robots.txt и sitemap.xml
 */
/**
 * Нужна ли пересборка сайта. Редиректы в релиз не попадают: их читает API на адресах без файла
 * (GET /api/site/fallback/*), поэтому таблица действует сразу, а сборка ради неё — лишняя работа
 * VPS и лишняя строка в журнале сборок
 */
const needsRebuild = (patch: SiteSettingsPatch) =>
  Object.keys(patch).some((key) => key !== 'redirects')

export function settingsRoutes(deps: SettingsDeps) {
  const { db, siteUrl, publisher, log, storage, icons } = deps
  const repo = settingsRepo(db)
  const pages = sitesRepo(db)
  const site = (permission: Parameters<typeof requireSite>[1]) => requireSite(db, permission)

  const response = ({
    settings,
    skippedRedirects,
  }: {
    settings: SiteSettings
    skippedRedirects: number
  }) => ({
    settings,
    installationUrl: siteUrl ?? null,
    url: effectiveSiteUrl(settings, siteUrl),
    /** Строк таблицы редиректов в базе, которые эта версия не прочитала: они не действуют */
    skippedRedirects,
  })

  /** Картинки настроек — только из медиатеки этого сайта, как картинки страниц */
  async function missingMedia(siteId: string, patch: SiteSettingsPatch): Promise<Issue[]> {
    const refs = [
      { path: 'ogImage', id: patch.ogImage },
      { path: 'icon', id: patch.icon },
      { path: 'organization.logo', id: patch.organization?.logo },
    ].flatMap(({ path, id }) => (typeof id === 'string' ? [{ path, id }] : []))
    const types = await mediaTypesForSite(
      db,
      siteId,
      refs.map((ref) => ref.id),
    )
    return refs.flatMap((ref) => {
      const type = types.get(ref.id)
      // SVG годится логотипом и иконкой (её набор растеризуется), но не картинкой для соцсетей:
      // VK, Telegram и мессенджеры SVG не показывают
      const message =
        type === undefined
          ? 'Картинки нет в медиатеке сайта: выберите другую'
          : type === SVG_MIME_TYPE && ref.path === 'ogImage'
            ? svgSocialMessage
            : undefined
      return message ? [{ path: ref.path, message }] : []
    })
  }

  /**
   * Иконка из SVG: весь набор растеризуется сразу, до сохранения. Иначе файл, который sharp не
   * осилит, встал бы иконкой, а потом /icons отвечал бы 500 и сборка сайта падала до замены
   * иконки. Удачная попытка заодно кладёт набор в кеш — сборке не придётся ждать. Растр проверен
   * sharp ещё при загрузке
   */
  async function unusableIcon(siteId: string, patch: SiteSettingsPatch): Promise<Issue[]> {
    const id = patch.icon
    if (typeof id !== 'string') return []
    const types = await mediaTypesForSite(db, siteId, [id])
    if (types.get(id) !== SVG_MIME_TYPE) return []
    const files = await findMediaFiles(db, id)
    const site = await pages.find(siteId)
    if (!files || !site) return []
    try {
      for (const file of ICON_FILES) {
        await icons(
          { mediaId: files.id, file, background: publishedTheme(site).colors.background },
          () => storage.get(mediaKey(files.siteId, files.id, files.originalFile)),
        )
      }
      return []
    } catch (error) {
      log(`Сайт ${siteId}: SVG ${id} не растеризуется в иконку — ${String(errorForLog(error))}`)
      return [{ path: 'icon', message: svgIconMessage }]
    }
  }

  /**
   * Редирект с адреса, где есть страница или запись, не сработает: Caddy отдаёт файл страницы и до
   * API не доходит. Поэтому такой редирект не сохраняем, а говорим, что мешает. Записи без своих
   * страниц не мешают: файла по их адресу не бывает
   */
  async function shadowedRedirects(siteId: string, patch: SiteSettingsPatch): Promise<Issue[]> {
    if (!patch.redirects?.length) return []
    const occupied = [
      ...(await recordAddresses(db, siteId))
        .filter((entry) => entry.ownPages)
        .map((entry) => ({ ...entry, isRecord: true })),
      ...(await pages.listPages(siteId)).map((entry) => ({ ...entry, isRecord: false })),
    ]
    const byPath = new Map(
      occupied.map(({ slug, title, isRecord }) => [
        normalizeRedirectPath(pagePath(slug)),
        { title, isRecord },
      ]),
    )
    return patch.redirects.flatMap(({ from }, index) => {
      const page = byPath.get(from)
      return page
        ? [
            {
              path: `redirects.${index}.from`,
              message: `По этому адресу есть ${page.isRecord ? 'запись' : 'страница'} «${page.title}»: она главнее редиректа. Удалите ${page.isRecord ? 'запись' : 'страницу'} или выберите другой адрес`,
            },
          ]
        : []
    })
  }

  /**
   * Ссылка https на свой же домен — тот же внутренний адрес: /a → https://сайт/a — петля. Схема
   * адреса сайта не знает, поэтому эта проверка здесь — и при смене таблицы, и при смене адреса
   * (таблица могла стать петлёй из-за нового адреса)
   */
  async function sameSiteLoops(siteId: string, patch: SiteSettingsPatch): Promise<Issue[]> {
    if (patch.redirects === undefined && patch.url === undefined) return []
    const stored = await repo.read(siteId)
    if (!stored) return []
    const url = effectiveSiteUrl({ url: patch.url ?? stored.url }, siteUrl)
    if (!url) return []
    const redirects = patch.redirects ?? stored.redirects
    return redirectTableIssues(redirects, sameSitePathOf(url)).map((issue) => {
      if (patch.redirects) {
        return { path: `redirects.${issue.index}.${issue.field}`, message: issue.message }
      }
      const redirect = redirects[issue.index]
      return {
        path: 'url',
        message: `С этим адресом редирект ${redirect?.from} → ${redirect?.to} ведёт по кругу: поправьте таблицу редиректов`,
      }
    })
  }

  /** Страница политики — страница этого сайта: ссылка на несуществующую на сайте не появится */
  async function missingPolicyPage(siteId: string, patch: SiteSettingsPatch): Promise<Issue[]> {
    const slug = patch.cookies?.policyPage
    if (!slug) return []
    // Шаблон страницы записи лежит среди страниц, но своего адреса на сайте у него нет
    const page = await pages.findPage(siteId, slug)
    if (page && page.recordTypeId === null) return []
    return [
      {
        path: 'cookies.policyPage',
        message: `Страницы /${slug} на сайте нет: выберите другую или создайте её из шаблона`,
      },
    ]
  }

  /** Страница /account из времён до кабинета: на сайте открылась бы она, а не кабинет */
  async function cabinetAddressTaken(siteId: string, patch: SiteSettingsPatch): Promise<Issue[]> {
    if (!patch.cabinet?.enabled || !(await pages.findPage(siteId, ACCOUNT_SLUG))) return []
    return [
      {
        path: 'cabinet.enabled',
        message: `Адрес /${ACCOUNT_SLUG} занят страницей сайта: удалите её или смените ей адрес`,
      },
    ]
  }

  return (
    new Hono<AuthEnv>()
      .get('/', validate('param', SiteParams), site('site.settings'), async (c) => {
        const screen = await repo.readScreen(c.req.valid('param').siteId)
        if (!screen) return c.json(notFound('Сайт не найден'), 404)
        return c.json(response(screen), 200)
      })

      .patch(
        '/',
        validate('param', SiteParams),
        site('site.settings'),
        validate('json', SiteSettingsPatch),
        draftVersionQuery,
        async (c) => {
          const { siteId } = c.req.valid('param')
          const patch = c.req.valid('json')
          const issues = [
            ...(await missingMedia(siteId, patch)),
            ...(await unusableIcon(siteId, patch)),
            ...(await shadowedRedirects(siteId, patch)),
            ...(await sameSiteLoops(siteId, patch)),
            ...(await missingPolicyPage(siteId, patch)),
            ...(await cabinetAddressTaken(siteId, patch)),
          ]
          const refuse = (found: Issue[]) =>
            c.json(conflict('Настройки спорят с тем, что уже есть на сайте', found), 409)
          if (issues.length > 0) return refuse(issues)
          const saved = await repo.update(siteId, patch, c.req.valid('query').version)
          if (saved === 'changed') return c.json(settingsChanged(), 409)
          if (saved === 'media') return refuse(await missingMedia(siteId, patch))
          if (!saved) return c.json(notFound('Сайт не найден'), 404)
          if (!needsRebuild(patch)) return c.json(response(saved), 200)
          // Как публикация: сбой постановки в очередь не отменяет сохранение, а «Собрать заново»
          // в настройках сайта поставит сборку ещё раз
          try {
            await publisher?.request(siteId)
          } catch (error) {
            log(
              `Сайт ${siteId}: не удалось поставить сборку в очередь — ${String(errorForLog(error))}`,
            )
          }
          return c.json(response(saved), 200)
        },
      )

      // Политика конфиденциальности или согласие на обработку ПДн из шаблона: черновик страницы с
      // реквизитами организации и сервисами, которые на сайте включены. Черновик для владельца, а
      // не юридическая гарантия: в нём пометка «проверьте с юристом». Адрес занят — 409, ничего не
      // перезаписываем: в странице могли быть правки юриста. С `replaceDraft: true` заменяется только
      // черновик существующей страницы, опубликованное остаётся до публикации человеком
      .post(
        '/legal-pages',
        validate('param', SiteParams),
        site('site.settings'),
        validate('json', NewLegalPage),
        async (c) => {
          const { siteId } = c.req.valid('param')
          const { document, replaceDraft } = c.req.valid('json')
          const [found, settings] = await Promise.all([pages.find(siteId), repo.read(siteId)])
          if (!found || !settings) return c.json(notFound('Сайт не найден'), 404)
          const facts = await legalFacts(
            db,
            found,
            settings,
            effectiveSiteUrl(settings, siteUrl),
            new Date(),
            deps.notify(),
          )
          const { slug, title } = legalPages[document]
          const content = legalPageContent(document, facts)
          const exists = await pages.findPage(siteId, slug)
          // Замена черновика — только по явной просьбе: без неё занятый адрес остаётся 409
          if (exists && replaceDraft) {
            // Вид шапки страницы — решение владельца: шаблон его не меняет
            const { shortHeader: _template, ...rest } = content
            const kept = exists.draft?.shortHeader ? { ...rest, shortHeader: true } : rest
            const replaced = await pages.updateDraft(siteId, slug, title, kept)
            // В шаблоне документа картинок нет
            if (replaced && replaced !== 'media') return c.json(replaced, 200)
          }
          const page = await pages.createPage(siteId, slug, title, content)
          // Адреса документов — верхнего уровня, раздел им не нужен
          if (page === 'section' || page === 'record')
            throw new Error('У страницы документа не бывает раздела')
          if (!page) {
            const issues = [{ path: 'document', message: `Страница /${slug} уже есть` }]
            return c.json(
              conflict(`Страница /${slug} уже есть: откройте её в редакторе`, issues),
              409,
            )
          }
          return c.json(page, 201)
        },
      )
  )
}
