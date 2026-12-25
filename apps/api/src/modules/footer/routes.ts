import {
  cookieNoticeShown,
  customPlaceIssues,
  defaultFooter,
  Footer,
  footerContacts,
  legalPages,
  MAIN_PAGE_SLUG,
  sameFooterLook,
  Uuid,
} from '@averra/schema'
import { and, eq, isNotNull } from 'drizzle-orm'
import { type Context, Hono } from 'hono'
import { z } from 'zod'
import { can, forbiddenMessages, LOOK_PUBLISH_LOCKED } from '../../auth/access'
import { type AuthEnv, notFound, requireSite } from '../../auth/middleware'
import type { Db } from '../../db/client'
import { pages } from '../../db/schema'
import { conflict, draftChanged, type Issue, lookLocked } from '../../errors'
import { errorForLog } from '../../log-error'
import type { SitePublisher } from '../../publish/queue'
import { draftVersionQuery, tokenDraftVersion, validate } from '../../validate'
import { placeMediaIssues } from '../custom-blocks/place-media'
import { placeDefinitions } from '../custom-blocks/repo'
import { policyOf } from '../shared/policy-page'
import { readStoredSettings } from '../shared/stored-settings'
import { siteRevisionsRoutes } from '../site-revisions/routes'
import { sitesRepo } from '../sites/repo'
import { footerRepo } from './repo'

const SiteParams = z.object({ siteId: Uuid() })

const FOOTER_CHANGED =
  'Черновик подвала изменили в другом месте (другая вкладка, коллега или токен MCP), пока он был открыт'

type FooterDeps = {
  db: Db
  /** Сборка сайта на сервере после публикации подвала. Нет — публикация только меняет базу */
  publisher?: SitePublisher
  log: (message: string) => void
}

/**
 * Подвал сайта (вкладка «Подвал» экрана «Шапка и подвал»): монтируется на
 * /sites/:siteId/footer. Черновик и публикация, как у шапки. Читать может любой участник и токен
 * (подвал и так виден на сайте), менять — владелец и администратор сайта (то же право
 * header.edit: шапка и подвал — один раздел). Токену с designDraft открыт только черновик:
 * публикацию, снятие с сайта и возврат из истории решает человек
 */
export function footerRoutes({ db, publisher, log }: FooterDeps) {
  const repo = footerRepo(db)
  const site = (permission: Parameters<typeof requireSite>[1]) => requireSite(db, permission)
  const rebuild = async (siteId: string) => {
    try {
      await publisher?.request(siteId)
    } catch (error) {
      log(`Сайт ${siteId}: не удалось поставить сборку в очередь — ${String(errorForLog(error))}`)
    }
  }

  // version — версия черновика, от которой шли правки (draft-version.ts): другая — 409, черновик
  // не меняется. Так же сверяет и возврат из истории
  const saveDraft = async (
    c: Context<AuthEnv>,
    siteId: string,
    input: Footer,
    version?: string,
  ) => {
    const footer = input
    // Владелец доверил токену черновик вместе с видом: человек проверит предпросмотр до публикации.
    // Людям без header.look вид по-прежнему закрыт
    const lookLockedForMe = c.var.actor.kind === 'user' && !can(c.var.siteRole, 'header.look')
    // Быстрая сверка вида — до проверок 409; окончательная — внутри сохранения
    if (lookLockedForMe) {
      const current = await repo.read(siteId)
      if (current && !sameFooterLook(current.draft, footer)) {
        return c.json(lookLocked(forbiddenMessages['header.look']), 403)
      }
    }
    // Свой вид: определение подвала есть (опубликованное или черновик) и поля ему подходят
    const check = async () => [
      ...customPlaceIssues(footer.custom, 'footer', await placeDefinitions(db, siteId, 'any')),
      ...(await placeMediaIssues(db, siteId, footer.custom)),
    ]
    const refuse = (issues: Issue[]) =>
      c.json(conflict('Подвал не сохранить: причина — у каждого поля', issues), 409)
    const issues = await check()
    if (issues.length > 0) return refuse(issues)
    // Вид сверяется ещё раз внутри сохранения, под блокировкой строки сайта
    const state = await repo.saveDraft(siteId, footer, lookLockedForMe, version)
    if (state === 'changed') return c.json(draftChanged(FOOTER_CHANGED), 409)
    if (state === 'media') return refuse(await check())
    if (state === 'look') return c.json(lookLocked(forbiddenMessages['header.look']), 403)
    if (!state) return c.json(notFound('Сайт не найден'), 404)
    return c.json(state, 200)
  }

  return (
    new Hono<AuthEnv>()
      .route(
        '/revisions',
        siteRevisionsRoutes({ db, entity: 'footer', schema: Footer, restore: saveDraft }),
      )
      // Черновик, подвал на сайте, страница политики, есть ли «Настройки cookie» и контакты
      // «Организации» — для предпросмотра.
      // Контакты — только людям и только когда главная опубликована: как у шапки, редактор не
      // узнает здесь больше, чем видно на сайте; телефон и почта ИП — персональные данные
      .get('/', validate('param', SiteParams), site('site.read'), async (c) => {
        const { siteId } = c.req.valid('param')
        const state = await repo.read(siteId)
        const found = state && (await sitesRepo(db).find(siteId))
        const policy = found && (await policyOf(db, siteId))
        if (!state || !found || !policy) return c.json(notFound('Сайт не найден'), 404)
        const published = async (slug: string) =>
          (
            await db
              .select({ id: pages.id })
              .from(pages)
              .where(
                and(eq(pages.siteId, siteId), eq(pages.slug, slug), isNotNull(pages.published)),
              )
          ).length > 0
        const main = await published(MAIN_PAGE_SLUG)
        // Страница согласия: ссылка на неё в подвале — только на опубликованную
        const consent = {
          slug: legalPages.consent.slug,
          published: await published(legalPages.consent.slug),
        }
        const settings = readStoredSettings(found.settings)
        const contacts =
          c.var.actor.kind === 'user' && main ? footerContacts(settings.organization) : null
        // «Настройки cookie» в подвале — как на сайте: только в режиме согласия и при счётчиках
        const cookieSettings =
          cookieNoticeShown(settings.analytics) && settings.cookies.mode === 'consent'
        return c.json({ ...state, policy, consent, cookieSettings, contacts }, 200)
      })

      // Черновик: только схема — подвал ни на что, кроме «Организации», меню шапки и документов,
      // не ссылается. Вид подвала (раскладка, фон, линия, шрифт текста) — только владелец
      // (header.look), как вид шапки
      .put(
        '/',
        validate('param', SiteParams),
        site('header.draft'),
        draftVersionQuery,
        validate('json', Footer),
        tokenDraftVersion,
        async (c) => {
          const { version } = c.req.valid('query')
          return saveDraft(c, c.req.valid('param').siteId, c.req.valid('json'), version)
        },
      )

      // Публикация: большому подвалу нужна опубликованная политика — в нём форма с телефоном
      // ?version= — версия черновика, который видел человек: без неё публикуется черновик из базы
      .post(
        '/publish',
        validate('param', SiteParams),
        site('header.edit'),
        draftVersionQuery,
        async (c) => {
          const { siteId } = c.req.valid('param')
          // Как у шапки: изменённый вид (его мог положить токен) выпускает на сайт только владелец
          if (c.var.actor.kind === 'user' && !can(c.var.siteRole, 'header.look')) {
            const current = await repo.read(siteId)
            if (current && !sameFooterLook(current.draft, current.published ?? defaultFooter)) {
              return c.json(lookLocked(LOOK_PUBLISH_LOCKED), 403)
            }
          }
          const result = await repo.publish(siteId, c.var.actor, c.req.valid('query').version)
          if (!result) return c.json(notFound('Сайт не найден'), 404)
          if (result.changed) return c.json(draftChanged(FOOTER_CHANGED), 409)
          if (result.problem) {
            const first = result.problem[0]?.message ?? ''
            return c.json(conflict(`Подвал не опубликовать: ${first}`, result.problem), 409)
          }
          await rebuild(siteId)
          return c.json(result.state, 200)
        },
      )

      // Убрать подвал с сайта: внизу страниц снова прежняя полоса с документами, настройки
      // остаются черновиком. Сайт пересобирается, если подвал на нём был
      .delete('/', validate('param', SiteParams), site('header.edit'), async (c) => {
        const { siteId } = c.req.valid('param')
        const result = await repo.unpublish(siteId)
        if (!result) return c.json(notFound('Сайт не найден'), 404)
        if (result.wasOnSite) await rebuild(siteId)
        return c.json(result.state, 200)
      })
  )
}
