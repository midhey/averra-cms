import {
  customPlaceIssues,
  defaultHeader,
  Header,
  headerContacts,
  headerLinkIssues,
  headerWithVisibleLogo,
  MAIN_PAGE_SLUG,
  sameHeaderLook,
  siteLinkMover,
  Uuid,
} from '@averra/schema'
import { type Context, Hono } from 'hono'
import { z } from 'zod'
import { can, forbiddenMessages, LOOK_PUBLISH_LOCKED } from '../../auth/access'
import { type AuthEnv, notFound, requireSite } from '../../auth/middleware'
import type { Db } from '../../db/client'
import { conflict, draftChanged, type Issue, lookLocked } from '../../errors'
import { errorForLog } from '../../log-error'
import type { SitePublisher } from '../../publish/queue'
import { draftVersionQuery, tokenDraftVersion, validate } from '../../validate'
import { placeMediaIssues } from '../custom-blocks/place-media'
import { placeDefinitions } from '../custom-blocks/repo'
import type { LearnForSite } from '../shared/learn-for-site'
import { publishedPageMoves } from '../shared/page-moves'
import { recordAddresses } from '../shared/record-addresses'
import { readStoredSettings } from '../shared/stored-settings'
import { siteRevisionsRoutes } from '../site-revisions/routes'
import { sitesRepo } from '../sites/repo'
import { headerRepo } from './repo'

const SiteParams = z.object({ siteId: Uuid() })

const HEADER_CHANGED =
  'Черновик шапки изменили в другом месте (другая вкладка, коллега или токен MCP), пока он был открыт'

type HeaderDeps = {
  db: Db
  learn: LearnForSite
  /** Сборка сайта на сервере после публикации шапки. Нет — публикация только меняет базу */
  publisher?: SitePublisher
  log: (message: string) => void
}

/**
 * Шапка сайта и меню (экран «Шапка и подвал» админки): монтируется на /sites/:siteId/header.
 * Черновик и публикация, как у темы: «Сохранить» меняет черновик, «Опубликовать» — шапку на сайте
 * и пересобирает его. Читать может любой участник и токен (шапка и так видна на сайте), менять —
 * владелец и администратор сайта. Токену с designDraft открыт черновик вместе с видом:
 * публикацию и возврат из истории решает человек, глядя на предпросмотр
 */
export function headerRoutes({ db, learn, publisher, log }: HeaderDeps) {
  const repo = headerRepo(db)
  const site = (permission: Parameters<typeof requireSite>[1]) => requireSite(db, permission)
  // Как публикация страницы: сбой постановки в очередь не отменяет изменение, а «Собрать заново»
  // в настройках сайта поставит сборку ещё раз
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
    input: Header,
    version?: string,
  ) => {
    // У логотипа «Текст» картинки нет: спрятанная держала бы файл в медиатеке
    const header = headerWithVisibleLogo(input)
    // Владелец доверил токену черновик вместе с видом: человек проверит предпросмотр до публикации.
    // Людям без header.look вид по-прежнему закрыт
    const lookLockedForMe = c.var.actor.kind === 'user' && !can(c.var.siteRole, 'header.look')
    // Быстрая сверка вида — до проверок 409: чужой вид отвечает 403, а не списком полей.
    // Окончательная — внутри сохранения, под блокировкой строки
    if (lookLockedForMe) {
      const current = await repo.read(siteId)
      if (current && !sameHeaderLook(current.draft, header)) {
        return c.json(lookLocked(forbiddenMessages['header.look']), 403)
      }
    }
    // Свой вид: определение шапки есть (опубликованное или черновик) и поля ему подходят
    const check = async () => [
      ...(await repo.logoIssues(siteId, header)),
      ...(await repo.searchIssues(siteId, header)),
      ...headerLinkIssues(header, await repo.targets(siteId), 'draft'),
      ...customPlaceIssues(header.custom, 'header', await placeDefinitions(db, siteId, 'any')),
      ...(await placeMediaIssues(db, siteId, header.custom)),
    ]
    const refuse = (issues: Issue[]) =>
      c.json(conflict('Шапку не сохранить: причина — у каждого поля', issues), 409)
    const issues = await check()
    if (issues.length > 0) return refuse(issues)
    // Вид сверяется ещё раз внутри сохранения, под блокировкой строки сайта
    const state = await repo.saveDraft(siteId, header, lookLockedForMe, version)
    if (state === 'changed') return c.json(draftChanged(HEADER_CHANGED), 409)
    if (state === 'media') return refuse(await check())
    if (state === 'look') return c.json(lookLocked(forbiddenMessages['header.look']), 403)
    if (!state) return c.json(notFound('Сайт не найден'), 404)
    return c.json(state, 200)
  }

  return (
    new Hono<AuthEnv>()
      .route(
        '/revisions',
        siteRevisionsRoutes({
          db,
          entity: 'header',
          schema: Header,
          // Пункты прежней версии ведут на страницы по тем адресам, что были тогда. Перенесённую
          // страницу находим по прежнему адресу, иначе вернуть такую шапку было бы нельзя
          restore: async (c, siteId, header, version) => {
            const known = new Set([
              ...(await sitesRepo(db).listPages(siteId)).map((page) => page.slug),
              ...(await recordAddresses(db, siteId)).map((address) => address.slug),
            ])
            const moves = await publishedPageMoves(db, siteId)
            const mover = siteLinkMover({ moves: moves.filter(({ from }) => !known.has(from)) })
            return saveDraft(c, siteId, mover.header(header), version)
          },
        }),
      )
      // Черновик, шапка на сайте и цели меню — страницы с блоками. Телефон и адрес организации —
      // для предпросмотра, только людям: телефон ИП — персональные данные, токену их не отдаём.
      // И людям — только когда они уже на сайте: до публикации главной снимок прячет организацию,
      // а «SEO → Организация» видят лишь владелец и администратор сайта. Так редактор не узнает
      // здесь больше, чем на сайте
      .get('/', validate('param', SiteParams), site('site.read'), async (c) => {
        const { siteId } = c.req.valid('param')
        const state = await repo.read(siteId)
        const found = state && (await sitesRepo(db).find(siteId))
        if (!state || !found) return c.json(notFound('Сайт не найден'), 404)
        const targets = await repo.targets(siteId)
        const onSite = targets.some((page) => page.slug === MAIN_PAGE_SLUG && page.published)
        const contacts =
          c.var.actor.kind === 'user' && onSite
            ? headerContacts(readStoredSettings(found.settings).organization)
            : null
        const learnMenu = await learn.menu(db, siteId)
        return c.json({ ...state, targets, contacts, learnMenu }, 200)
      })

      // Черновик: схема (раскладка, до 8 пунктов, только свои страницы и блоки или внешние
      // ссылки), логотип из медиатеки, страницы и блоки меню существуют — хотя бы в черновике.
      // Вид шапки (раскладка, поведение, look) меняет только владелец (header.look): правка
      // администратора сайта, которая трогает вид, — 403, а тексты и ссылки он меняет сам
      .put(
        '/',
        validate('param', SiteParams),
        site('header.draft'),
        draftVersionQuery,
        validate('json', Header),
        tokenDraftVersion,
        async (c) => {
          const { version } = c.req.valid('query')
          return saveDraft(c, c.req.valid('param').siteId, c.req.valid('json'), version)
        },
      )

      // Публикация: пункты меню и кнопка должны вести на опубликованные страницы и блоки — иначе
      // на сайте вышла бы битая ссылка. Логотип мог исчезнуть из медиатеки после сохранения
      // ?version= — версия черновика, который видел человек: без неё публикуется черновик из базы
      .post(
        '/publish',
        validate('param', SiteParams),
        site('header.edit'),
        draftVersionQuery,
        async (c) => {
          const { siteId } = c.req.valid('param')
          // Вид в черновик может положить токен с правом designDraft. Администратор сайта не меняет
          // вид сам — значит, и не выпускает чужую правку вида на сайт: такой черновик публикует
          // владелец. Сверка — с шапкой на сайте, а до первой публикации — со стандартным видом
          if (c.var.actor.kind === 'user' && !can(c.var.siteRole, 'header.look')) {
            const current = await repo.read(siteId)
            if (current && !sameHeaderLook(current.draft, current.published ?? defaultHeader)) {
              return c.json(lookLocked(LOOK_PUBLISH_LOCKED), 403)
            }
          }
          const result = await repo.publish(
            siteId,
            (draft, targets) => headerLinkIssues(draft, targets, 'published'),
            c.var.actor,
            c.req.valid('query').version,
          )
          if (!result) return c.json(notFound('Сайт не найден'), 404)
          if (result.changed) return c.json(draftChanged(HEADER_CHANGED), 409)
          if (result.problem) {
            const first = result.problem[0]?.message ?? ''
            return c.json(conflict(`Шапку не опубликовать. ${first}`, result.problem), 409)
          }
          await rebuild(siteId)
          return c.json(result.state, 200)
        },
      )

      // Убрать шапку с сайта (снова «шапки нет», как до первой публикации): настройки остаются
      // черновиком. Сайт пересобирается, если шапка на нём была
      .delete('/', validate('param', SiteParams), site('header.edit'), async (c) => {
        const { siteId } = c.req.valid('param')
        const result = await repo.unpublish(siteId)
        if (!result) return c.json(notFound('Сайт не найден'), 404)
        if (result.wasOnSite) await rebuild(siteId)
        return c.json(result.state, 200)
      })
  )
}
