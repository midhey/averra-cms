import {
  ExistingPageSlug,
  MAIN_PAGE_SLUG,
  missingSectionMessage,
  NewPage,
  NOT_FOUND_PAGE_SLUG,
  PAGE_LIST_DEFAULT,
  PageContent,
  PageDraftSave,
  PageListQuery,
  PageMoveInput,
  type PageMoveProblem,
  PagePublish,
  PageRemovalQuery,
  PageSegment,
  PageSlug,
  pageTemplateContent,
  recordIndex,
  recordListIssues,
  recordListSizeIssue,
  recordPlaceIssues,
  recordTemplateDraft,
  type SiteSeo,
  Uuid,
} from '@averra/schema'
import { type Context, Hono } from 'hono'
import { z } from 'zod'
import { can, refusalOf } from '../../auth/access'
import { type AuthEnv, forbidden, notFound, requireSite } from '../../auth/middleware'
import type { Db } from '../../db/client'
import { conflict, draftChanged, draftVersionRequired, type Issue } from '../../errors'
import { errorForLog } from '../../log-error'
import type { SitePublisher } from '../../publish/queue'
import { optionalJsonBody, optionalQuery, validate, validationError } from '../../validate'
import { checkPageCustomBlocks, customBlocksConflict } from '../custom-blocks/service'
import { leadsRepo } from '../leads/repo'
import type { LearnForSite } from '../shared/learn-for-site'
import { missingMediaIssues } from '../shared/media-refs'
import { publishedRecords } from '../shared/site-records'
import { effectiveSiteUrl } from '../shared/site-url'
import { recordTypesOf } from '../shared/stored-records'
import { readStoredSettings } from '../shared/stored-settings'
import { publishedTheme } from '../shared/stored-theme'
import { movePage, previewMove, previewRemoval, removePage } from './move'
import { FormAnchorConflict, sitesRepo } from './repo'
import { setupChecklist } from './setup'
import { siteSnapshot } from './snapshot'
import { isRecordTemplate, templateRefusal } from './template-access'

const SiteParams = z.object({ siteId: Uuid() })

// Адрес по мягкой схеме: страницы со старыми адресами тоже можно открыть, сохранить и удалить.
// Новую страницу создают только по PageSlug (POST и PUT на свободный адрес)
const PageParams = SiteParams.extend({ slug: ExistingPageSlug })

/** Ответы 409 на сохранение и публикацию с версией черновика, которую видел редактор */
const PAGE_CHANGED =
  'Черновик страницы изменили в другом месте (другая вкладка, коллега или токен MCP), пока он был открыт'
const PAGE_GONE =
  'Страницу удалили или перенесли на другой адрес, пока она была открыта: сохранить её по этому адресу нельзя'

const OTHER_PAGE =
  'По этому адресу уже другая страница: ту, о которой вы решали, перенесли или удалили. Обновите список страниц'

const planChanged = () => {
  const message = 'Список адресов изменился. Проверьте его и подтвердите ещё раз'
  return conflict(message, [{ path: 'planVersion', message }])
}

/** Раздел в запросе предпросмотра переноса: нет параметра — верхний уровень */
const MoveQuery = z.strictObject({ parent: ExistingPageSlug.optional(), segment: PageSegment })

/** 409: у вложенного адреса нет раздела */
const noSection = (slug: string) => {
  const message = missingSectionMessage(slug)
  return conflict(message, [{ path: 'slug', message }])
}

/** 409: по этому адресу уже открывается запись */
const recordThere = (slug: string) => {
  const message = `Адрес /${slug}/ занят записью: выберите другой или поменяйте адрес записи`
  return conflict(message, [{ path: 'slug', message }])
}

/** Перенос или подъём вложенных невозможен: страницы нет — 404, остальное спорит с сайтом — 409 */
const moveRefusal = (c: Context, { reason, message, field }: PageMoveProblem) =>
  reason === 'missing'
    ? c.json(notFound(message), 404)
    : c.json(conflict(message, field ? [{ path: field, message }] : []), 409)

// Вход проверил authenticate в app.ts. Здесь каждый маршрут сайта объявляет действие
// через requireSite: он же отвечает 404 на чужой или несуществующий сайт
export function sitesRoutes({
  db,
  publisher,
  log,
  siteUrl,
  smtpReady,
  learnEnabled,
  learnAppUrl,
  learn,
}: {
  db: Db
  smtpReady: () => boolean
  /** Адрес установки (SITE_URL): адрес сайта в снимке, если своего в настройках SEO нет */
  siteUrl: string | undefined
  learnEnabled?: boolean
  learnAppUrl?: string
  learn: LearnForSite
  /** Сборка сайта на сервере после публикации. Нет — публикация только меняет базу */
  publisher?: SitePublisher
  log: (message: string) => void
}) {
  const repo = sitesRepo(db)
  // Сайт на сервере пересобирается после того, как опубликованное в базе уже поменялось. Сбой
  // постановки в очередь не отменяет публикацию: она случилась, а «Собрать заново» на экране
  // сайта поставит сборку ещё раз
  const rebuild = async (siteId: string) => {
    try {
      await publisher?.request(siteId)
    } catch (error) {
      log(`Сайт ${siteId}: не удалось поставить сборку в очередь — ${String(errorForLog(error))}`)
    }
  }
  const leads = leadsRepo(db)
  const site = (permission: Parameters<typeof requireSite>[1]) => requireSite(db, permission)

  return (
    new Hono<AuthEnv>()
      // Список сайтов пришедшего — для совместимости (MCP list_sites). В установке сайт один:
      // админка берёт его из GET /api/site. Создания сайтов в API нет: сайт установки создаёт
      // API при первом запуске (modules/site)
      .get('/', async (c) => c.json(await repo.list(c.var.actor)))

      // Роль на сайте (access) нужна админке, чтобы не показывать то, что этой роли нельзя.
      // newLeads — сколько новых заявок (счётчик в навигации сайта); null — заявки этой роли
      // не видны (редактор, токен API). hiddenFromSearch — сайт скрыт от поисковиков (раздел
      // «SEO»): обзор напоминает об этом до запуска. seo — шаблон заголовка, описание, картинка и
      // адрес сайта для панели «SEO» страницы в редакторе
      .get('/:siteId', validate('param', SiteParams), site('site.read'), async (c) => {
        const { siteId } = c.req.valid('param')
        const found = await repo.find(siteId)
        if (!found) return c.json(notFound('Сайт не найден'), 404)
        const seesLeads = c.var.actor.kind === 'user' && can(c.var.siteRole, 'leads.read')
        const seesStudents =
          learnEnabled && c.var.actor.kind === 'user' && can(c.var.siteRole, 'learn.students')
        const settings = readStoredSettings(found.settings)
        // Что редактору страницы нужно от SEO сайта: сниппет, карточка и проверки в панели «SEO»
        // страницы. Всё это и так видно на опубликованных страницах; настройки целиком — владельцу
        const org = settings.organization
        const seo: SiteSeo = {
          titleTemplate: settings.titleTemplate,
          description: settings.description,
          ogImage: settings.ogImage,
          url: effectiveSiteUrl(settings, siteUrl),
          hideFromSearch: settings.hideFromSearch,
          homeLabel: settings.searchMarkup.homeLabel,
          // Сверка «Контактов» с организацией — людям, всем ролям: редактор правит «Контакты» и
          // должен видеть, с чем их сверяют. Это шире прав на «SEO» (`site.settings` — владельцу),
          // но данные предназначены для публикации. Телефон и почта ИП — персональные данные:
          // токену API их не отдаём, даже если они и так в разметке на главной
          ...(c.var.actor.kind === 'user'
            ? {
                organization: {
                  name: org.name,
                  phone: org.phone,
                  email: org.email,
                  street: org.address.street,
                },
              }
            : {}),
        }
        return c.json({
          id: found.id,
          name: found.name,
          theme: publishedTheme(found),
          access: c.var.siteRole,
          hiddenFromSearch: settings.hideFromSearch,
          seo,
          setup:
            c.var.actor.kind === 'user' && can(c.var.siteRole, 'site.settings')
              ? await setupChecklist(db, found, smtpReady(), siteUrl)
              : null,
          newLeads: seesLeads ? await leads.countNew(siteId) : null,
          ...(learnEnabled && c.var.actor.kind === 'user'
            ? {
                learnEnabled: true,
                ...(learnAppUrl && (await repo.installationSite())?.id === siteId
                  ? { learnAppUrl }
                  : {}),
              }
            : {}),
          ...(seesStudents ? { studentCount: await learn.studentCount(siteId) } : {}),
        })
      })

      // Снимок для рендерера (sites/snapshot.ts). Открыт без входа (auth/middleware.ts)
      .get('/:siteId/snapshot', validate('param', SiteParams), async (c) => {
        const snapshot = await siteSnapshot(db, c.req.valid('param').siteId, siteUrl, learn)
        if (!snapshot) return c.json(notFound('Сайт не найден'), 404)
        return c.json(snapshot)
      })

      .get(
        '/:siteId/pages',
        validate('param', SiteParams),
        site('site.read'),
        validate('query', PageListQuery.default({})),
        async (c) => {
          const { siteId } = c.req.valid('param')
          const query = c.req.valid('query')
          const paginated = Object.values(query).some((value) => value !== undefined)
          const filters = paginated
            ? { ...query, limit: query.limit ?? PAGE_LIST_DEFAULT, offset: query.offset ?? 0 }
            : query
          // Массив сохраняет контракт админки, а общее число MCP получает из заголовка.
          if (paginated) c.header('X-Total-Count', String(await repo.countPages(siteId, filters)))
          return c.json(await repo.listPages(siteId, filters))
        },
      )

      .post(
        '/:siteId/pages',
        validate('param', SiteParams),
        site('page.create'),
        validate('json', NewPage),
        async (c) => {
          const { siteId } = c.req.valid('param')
          const { slug, title, template } = c.req.valid('json')
          const page = await repo.createPage(siteId, slug, title, pageTemplateContent(template))
          if (page === 'section') return c.json(noSection(slug), 409)
          if (page === 'record') return c.json(recordThere(slug), 409)
          if (!page) {
            const issues = [{ path: 'slug', message: 'Такой адрес уже есть' }]
            return c.json(conflict(`Страница с адресом «${slug}» уже есть`, issues), 409)
          }
          return c.json(page, 201)
        },
      )

      .get('/:siteId/pages/:slug', validate('param', PageParams), site('site.read'), async (c) => {
        const { siteId, slug } = c.req.valid('param')
        const page = await repo.findPage(siteId, slug)
        if (!page) return c.json(notFound('Страница не найдена'), 404)
        return c.json(page)
      })

      // Сохранение создаёт страницу, если её нет (так работает save_draft в MCP), — но только
      // для тех, кому можно создавать страницы. Клиент правит лишь существующие
      .put(
        '/:siteId/pages/:slug',
        validate('param', PageParams),
        site('page.edit'),
        validate('json', PageDraftSave),
        async (c) => {
          const { siteId, slug } = c.req.valid('param')
          const { title, updatedAt, page: seen } = c.req.valid('json')
          const refused = await templateRefusal(c, db, siteId, slug)
          if (refused) return refused
          // Главная и 404 окном не бывают: админка у них раздела «Окно» не показывает, и снять
          // флажок там было бы нечем
          if (
            (slug === MAIN_PAGE_SLUG || slug === NOT_FOUND_PAGE_SLUG) &&
            c.req.valid('json').content.window !== undefined
          ) {
            const message =
              slug === MAIN_PAGE_SLUG
                ? 'Главная страница не может быть окном'
                : 'Страница 404 не может быть окном'
            return c.json(validationError([{ path: 'content.window', message }]), 400)
          }
          // Свои блоки — по опубликованным определениям сайта: их схем нет в коде, они в базе.
          // Дальше идёт страница после их схем: умолчания полей подставлены, как у встроенных
          const custom = await checkPageCustomBlocks(db, siteId, c.req.valid('json').content)
          if (custom.issues.length > 0) return c.json(validationError(custom.issues), 400)
          // Поля записи на обычной странице взять неоткуда, а шаблон своего адреса на сайте не имеет и
          // в поиск не попадает: страницы записей собираются из него
          const template = await isRecordTemplate(db, siteId, slug)
          const misplaced = recordPlaceIssues(
            custom.content.blocks,
            template ? 'template' : 'page',
          ).map(({ path, message }) => ({ path: ['content', ...path].join('.'), message }))
          if (misplaced.length > 0) return c.json(validationError(misplaced), 400)
          const content = template ? recordTemplateDraft(custom.content) : custom.content
          // Картинка — ссылка в медиатеку этого сайта: на чужую или удалённую сослаться нельзя, SVG
          // в блоки не ставится
          const refuseMedia = (issues: Issue[]) =>
            c.json(
              conflict('Не все картинки на странице подходят: причина — у каждого поля', issues),
              409,
            )
          const missing = await missingMediaIssues(db, siteId, content)
          if (missing.length > 0) return refuseMedia(missing)
          // Картинку удалили между этой проверкой и записью: отвечаем так же, как если бы раньше
          const mediaGone = async () => refuseMedia(await missingMediaIssues(db, siteId, content))
          // Токен API (MCP) правит страницу только со сверкой: новую он создаёт через POST, а запись
          // без версии затёрла бы правку человека
          if (c.var.actor.kind === 'token' && updatedAt === undefined) {
            return c.json(draftVersionRequired('updatedAt'), 428)
          }
          // Редактор прислал версию черновика или саму страницу: правим только её и никогда не
          // создаём страницу заново — её могли удалить, пока она была открыта
          if (updatedAt !== undefined || seen !== undefined) {
            const page = await repo.updateDraft(siteId, slug, title, content, updatedAt, seen)
            if (page === 'media') return mediaGone()
            if (page) return c.json(page, 200)
            const current = await repo.findPage(siteId, slug)
            // По адресу другая страница — открытую удалили или перенесли, даже если версии совпали
            const same = current && (seen === undefined || current.id === seen)
            return c.json(draftChanged(same ? PAGE_CHANGED : PAGE_GONE), 409)
          }
          const newSlug = PageSlug.safeParse(slug)
          if (can(c.var.siteRole, 'page.create') && newSlug.success) {
            const page = await repo.saveDraft(siteId, slug, title, content)
            if (page === 'section') return c.json(noSection(slug), 409)
            if (page === 'record') return c.json(recordThere(slug), 409)
            return page === 'media' ? mediaGone() : c.json(page, 200)
          }
          const page = await repo.updateDraft(siteId, slug, title, content)
          if (page === 'media') return mediaGone()
          if (page) return c.json(page, 200)
          // Старый адрес годится только для страницы, которая уже есть: новую с ним не создаём
          if (!newSlug.success && can(c.var.siteRole, 'page.create')) {
            const message = newSlug.error.issues[0]?.message ?? 'Неверный адрес'
            return c.json(validationError([{ path: 'slug', message }]), 400)
          }
          return c.json(notFound('Страница не найдена'), 404)
        },
      )

      // Какие адреса сменит перенос и куда поднимутся вложенные при удалении — для диалогов
      // админки. Только чтение: расчёт тот же, что в самом переносе (page-tree.ts в @averra/schema)
      .get(
        '/:siteId/pages/:slug/move',
        validate('param', PageParams),
        site('site.read'),
        validate('query', MoveQuery),
        async (c) => {
          const { siteId, slug } = c.req.valid('param')
          const { parent = null, segment } = c.req.valid('query')
          const result = await previewMove(db, siteId, slug, { parent, segment })
          if (result.kind === 'problem') return moveRefusal(c, result.problem)
          return c.json({ moves: result.moves, planVersion: result.planVersion }, 200)
        },
      )
      .get(
        '/:siteId/pages/:slug/removal',
        validate('param', PageParams),
        site('site.read'),
        async (c) => {
          const { siteId, slug } = c.req.valid('param')
          const result = await previewRemoval(db, siteId, slug)
          if (result.kind === 'problem') return moveRefusal(c, result.problem)
          return c.json({ moves: result.moves, planVersion: result.planVersion }, 200)
        },
      )

      // Перенос страницы со всеми вложенными. Сайт меняется сразу, без «Опубликовать»: поэтому
      // право — как у публикации, и токен с черновиками перенести не может
      .post(
        '/:siteId/pages/:slug/move',
        validate('param', PageParams),
        site('page.move'),
        validate('json', PageMoveInput),
        async (c) => {
          const { siteId, slug } = c.req.valid('param')
          const result = await movePage(db, siteId, slug, c.req.valid('json'), { siteUrl, learn })
          if (result.kind === 'problem') return moveRefusal(c, result.problem)
          if (result.kind === 'plan-changed') return c.json(planChanged(), 409)
          if (result.kind === 'changed') return c.json(draftChanged(PAGE_CHANGED), 409)
          if (result.rebuild) await rebuild(siteId)
          return c.json({ page: result.page, moves: result.moves }, 200)
        },
      )

      // Вложенные страницы остаются и поднимаются на уровень выше — тем же переносом
      .delete(
        '/:siteId/pages/:slug',
        validate('param', PageParams),
        site('page.delete'),
        // ?page= — id страницы, о которой спросили человека: её адрес могла занять вложенная
        optionalQuery(PageRemovalQuery),
        async (c) => {
          const { siteId, slug } = c.req.valid('param')
          if (slug === MAIN_PAGE_SLUG) {
            return c.json(conflict('Главную страницу удалить нельзя'), 409)
          }
          const { page, planVersion } = c.req.valid('query')
          if (!page)
            return c.json(conflict('Чтобы удалить страницу, обновите страницу админки'), 409)
          // Подъём вложенных — тот же перенос: адреса на сайте меняются сразу, поэтому и право нужно
          // то же. Иначе токен без публикации менял бы адреса страниц удалением раздела
          const moveRefused = refusalOf(c.var.actor, c.var.siteRole, 'page.move')
          const removed = await removePage(db, siteId, slug, {
            siteUrl,
            learn,
            learnEnabled,
            canMove: moveRefused === undefined,
            page,
            planVersion,
          })
          if (removed.kind === 'plan-changed') return c.json(planChanged(), 409)
          if (removed.kind === 'changed') return c.json(draftChanged(OTHER_PAGE), 409)
          if (removed.kind === 'used') return c.json(removed.uses, 409)
          if (removed.kind === 'move-refused') {
            const why = 'Внутри есть страницы: они поднялись бы на уровень выше и сменили адрес'
            return c.json(forbidden(`${why}. ${moveRefused}`), 403)
          }
          if (removed.kind === 'problem') return moveRefusal(c, removed.problem)
          // На сайте что-то поменялось — он собирается заново, уже без страницы
          if (removed.rebuild) await rebuild(siteId)
          return c.body(null, 204)
        },
      )

      .post(
        '/:siteId/pages/:slug/publish',
        validate('param', PageParams),
        site('page.publish'),
        optionalJsonBody,
        validate('json', PagePublish),
        async (c) => {
          const { siteId, slug } = c.req.valid('param')
          const refused = await templateRefusal(c, db, siteId, slug)
          if (refused) return refused
          // Версия черновика, который видел человек: без неё (MCP) публикуется текущий черновик
          const { updatedAt, page: seen } = c.req.valid('json')
          // Черновик проверили при сохранении, но определение своего блока с тех пор могли
          // опубликовать заново: данные, которые под него не подходят, на сайт не уходят
          const found = await repo.findPage(siteId, slug)
          if (!found) return c.json(notFound('Страница не найдена'), 404)
          // На адрес открытой страницы встала другая: чужой черновик на сайт не уходит
          if (seen !== undefined && found.id !== seen) {
            return c.json(draftChanged(PAGE_GONE), 409)
          }
          if (updatedAt !== undefined && found.updatedAt.getTime() !== Date.parse(updatedAt)) {
            return c.json(draftChanged(PAGE_CHANGED), 409)
          }
          const draft = PageContent.safeParse(found.draft)
          if (draft.success) {
            const custom = await checkPageCustomBlocks(db, siteId, draft.data)
            if (custom.issues.length > 0) return c.json(customBlocksConflict(custom.issues), 409)
            const types = await recordTypesOf(db, siteId)
            const problems = recordListIssues(
              draft.data.blocks,
              new Set(types.map(({ key }) => key)),
            )
            const { blocks } = draft.data
            if (
              !problems.length &&
              !found.recordTypeId &&
              blocks.some((block) => !block.hidden && block.type === 'record-list')
            ) {
              const index = recordIndex(await publishedRecords(db, siteId, [blocks]))
              const issue = recordListSizeIssue(blocks, index)
              if (issue) problems.push(issue)
            }
            const [first] = problems
            if (first) {
              const issues = problems.map(({ path, message }) => ({
                path: ['content', ...path].join('.'),
                message,
              }))
              return c.json(conflict(`Страницу не опубликовать. ${first.message}`, issues), 409)
            }
          }
          // Версия сверяется ещё раз в самой публикации: черновик могли сохранить между запросами
          const page = await repo
            .publish(siteId, slug, c.var.actor, updatedAt, seen)
            .catch((error: unknown) => {
              if (error instanceof FormAnchorConflict) return error
              throw error
            })
          if (page instanceof FormAnchorConflict) {
            const issues = page.issues.map(({ path, message }) => ({
              path: ['content', ...path].join('.'),
              message,
            }))
            return c.json(conflict(`Страницу не опубликовать. ${page.message}`, issues), 409)
          }
          if (!page && (updatedAt !== undefined || seen !== undefined)) {
            return c.json(draftChanged(PAGE_CHANGED), 409)
          }
          if (!page) return c.json(notFound('Страница не найдена'), 404)
          await rebuild(siteId)
          return c.json(page)
        },
      )
  )
}
