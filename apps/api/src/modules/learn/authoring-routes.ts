import {
  LearnAdminCourseParams,
  LearnAdminItemRevisionParams,
  LearnAdminLessonParams,
  LearnAdminRevisionParams,
  LearnCourseDraft,
  LearnCourseRestoreQuery,
  LearnCreateCourse,
  LearnCreateLesson,
  LearnCreateUnit,
  LearnDraftOrder,
  LearnLessonAccessDraft,
  LearnLessonPublish,
  LearnLessonRestore,
  LearnLessonSave,
  LearnPlacementDraft,
  LearnPublishDraft,
  LearnPublishUnits,
  LearnSiteParams,
  LearnUnitAccessDraft,
  LearnUnitDraft,
  LearnUnitRemoveQuery,
} from '@averra/schema'
import { type Context, Hono } from 'hono'
import { createMiddleware } from 'hono/factory'
import { can } from '../../auth/access'
import { type AuthEnv, notFound, requireSite } from '../../auth/middleware'
import type { Db } from '../../db/client'
import { draftVersionRequired } from '../../errors'
import { errorForLog } from '../../log-error'
import type { SitePublisher } from '../../publish/queue'
import { draftVersionQuery, optionalJsonBody, tokenDraftVersion, validate } from '../../validate'
import { type LearnWriteResult, learnAuthoringRepo } from './authoring-repo'
import { courseOnPublishedPage } from './landing'

function reply<S extends 200 | 201>(c: Context<AuthEnv>, result: LearnWriteResult, status: S) {
  if ('status' in result) return c.json(result.body, result.status)
  return c.json(result, status)
}

function publisher(c: Context<AuthEnv>) {
  const { actor } = c.var
  return actor.kind === 'user' ? actor.user.id : undefined
}

export type LearnLandingRebuild = {
  /** Сборка сайта на сервере. Нет (PUBLISH_DIR не задан) — публикация курса только меняет базу */
  publisher?: SitePublisher | undefined
  log?: ((message: string) => void) | undefined
}

export function learnAuthoringRoutes(
  db: Db,
  { publisher: site, log = () => {} }: LearnLandingRebuild = {},
) {
  const learn = learnAuthoringRepo(db)
  // Блоки «Программа курса» и «Тест уровня» запекают опубликованное оглавление курса в статику
  // сайта. После удачной публикации или удаления юнита и урока сайт пересобирается сам, если курс
  // стоит на опубликованной странице, — с задержкой (requestSoon): уроки публикуют один за другим,
  // а сборка нужна одна. Сбой постановки в очередь не отменяет публикацию: она уже в базе,
  // а «Собрать заново» поставит сборку ещё раз
  const landing = createMiddleware<AuthEnv>(async (c, next) => {
    await next()
    if (!site || c.res.status !== 200) return
    const params: Partial<Record<string, string>> = c.req.param()
    const { siteId, slug } = params
    if (!siteId || !slug) return
    try {
      if (!(await courseOnPublishedPage(db, siteId, slug))) return
      if (site.requestSoon) await site.requestSoon(siteId)
      else await site.request(siteId)
    } catch (error) {
      log(
        `Сайт ${siteId}: не удалось поставить сборку лендинга курса — ${String(errorForLog(error))}`,
      )
    }
  })
  const manage = requireSite(db, 'learn.manage')
  const edit = requireSite(db, 'learn.edit')
  const editPlacement = createMiddleware<AuthEnv>((c, next) =>
    (c.var.actor.kind === 'token' ? edit : manage)(c, next),
  )
  const publish = requireSite(db, 'learn.publish')
  const remove = requireSite(db, 'learn.delete')
  const course = validate('param', LearnAdminCourseParams)
  const item = validate('param', LearnAdminLessonParams)

  return (
    new Hono<AuthEnv>()
      .post(
        '/',
        validate('param', LearnSiteParams),
        manage,
        validate('json', LearnCreateCourse),
        async (c) => {
          const { siteId } = c.req.valid('param')
          const { slug, content } = c.req.valid('json')
          return reply(c, await learn.createCourse(siteId, slug, content), 201)
        },
      )
      // ?version= — версия настроек курса из оглавления (draftVersion): другая — 409
      .put(
        '/:slug',
        course,
        manage,
        draftVersionQuery,
        validate('json', LearnCourseDraft),
        async (c) => {
          const { siteId, slug } = c.req.valid('param')
          const { content } = c.req.valid('json')
          const { version } = c.req.valid('query')
          return reply(c, await learn.saveCourse(siteId, slug, content, version), 200)
        },
      )
      .post(
        '/:slug/units',
        course,
        requireSite(db, 'learn.unit.create'),
        validate('json', LearnCreateUnit),
        async (c) => {
          const { siteId, slug } = c.req.valid('param')
          const { id, content } = c.req.valid('json')
          return reply(c, await learn.createUnit(siteId, slug, id, content), 201)
        },
      )
      // ?version= — версия черновика юнита из оглавления курса: другая — 409, ничего не записано
      .put(
        '/:slug/units/:id',
        item,
        manage,
        draftVersionQuery,
        validate('json', LearnUnitDraft),
        async (c) => {
          const { siteId, slug, id } = c.req.valid('param')
          const { content, access } = c.req.valid('json')
          const { version } = c.req.valid('query')
          return reply(c, await learn.saveUnit(siteId, slug, id, content, access, version), 200)
        },
      )
      .post(
        '/:slug/units/:id/lessons',
        item,
        edit,
        validate('json', LearnCreateLesson),
        async (c) => {
          const { siteId, slug, id } = c.req.valid('param')
          const { id: key, content } = c.req.valid('json')
          return reply(c, await learn.createLesson(siteId, slug, id, key, content), 201)
        },
      )
      // revision — ревизия черновика, которую видел редактор: черновик, изменённый в другом месте,
      // не затирается (409). Без неё — запись без сверки (скрипты), но не токеном API: MCP
      // присылает ревизию всегда, а токен без неё затёр бы правку человека
      .put('/:slug/lessons/:id', item, edit, validate('json', LearnLessonSave), async (c) => {
        const { siteId, slug, id } = c.req.valid('param')
        const { content, revision } = c.req.valid('json')
        if (c.var.actor.kind === 'token' && revision === undefined) {
          return c.json(draftVersionRequired('revision'), 428)
        }
        return reply(c, await learn.saveLesson(siteId, slug, id, content, revision), 200)
      })
      .put(
        '/:slug/lessons/:id/access',
        item,
        manage,
        validate('json', LearnLessonAccessDraft),
        async (c) => {
          const { siteId, slug, id } = c.req.valid('param')
          return reply(
            c,
            await learn.saveLessonAccess(siteId, slug, id, c.req.valid('json').access),
            200,
          )
        },
      )
      .put('/:slug/unit-order', course, manage, validate('json', LearnDraftOrder), async (c) => {
        const { siteId, slug } = c.req.valid('param')
        return reply(c, await learn.orderUnits(siteId, slug, c.req.valid('json').ids), 200)
      })
      .put(
        '/:slug/unit-access',
        course,
        manage,
        validate('json', LearnUnitAccessDraft),
        async (c) => {
          const { siteId, slug } = c.req.valid('param')
          const { ids, access } = c.req.valid('json')
          return reply(c, await learn.saveUnitAccess(siteId, slug, ids, access), 200)
        },
      )
      .put(
        '/:slug/units/:id/lesson-order',
        item,
        manage,
        validate('json', LearnDraftOrder),
        async (c) => {
          const { siteId, slug, id } = c.req.valid('param')
          return reply(c, await learn.orderLessons(siteId, slug, id, c.req.valid('json').ids), 200)
        },
      )
      // ?version= — версия черновика банка из GET placement: другая — 409, ничего не записано
      .put(
        '/:slug/placement',
        course,
        editPlacement,
        draftVersionQuery,
        validate('json', LearnPlacementDraft),
        tokenDraftVersion,
        async (c) => {
          const { siteId, slug } = c.req.valid('param')
          const { questions } = c.req.valid('json')
          const { version } = c.req.valid('query')
          return reply(c, await learn.savePlacement(siteId, slug, questions, version), 200)
        },
      )
      // Тело { seen } — что видел человек (LearnPublishSeen): изменившееся после — 409 со списком.
      // Без тела публикуется всё, что в черновиках, как раньше. Юнит уходит из купленного модуля —
      // 409 paid_access, пока в теле нет paid: 'confirm' и актуальной salesVersion
      .post(
        '/:slug/publish',
        course,
        publish,
        landing,
        optionalJsonBody,
        validate('json', LearnPublishDraft),
        async (c) => {
          const { siteId, slug } = c.req.valid('param')
          const { seen, paid, salesVersion } = c.req.valid('json')
          return reply(
            c,
            await learn.publish(
              siteId,
              slug,
              { type: 'course', seen, paid, salesVersion },
              publisher(c),
            ),
            200,
          )
        },
      )
      .post(
        '/:slug/units/:id/publish',
        item,
        publish,
        landing,
        optionalJsonBody,
        validate('json', LearnPublishDraft),
        async (c) => {
          const { siteId, slug, id } = c.req.valid('param')
          const { seen, paid, salesVersion } = c.req.valid('json')
          return reply(
            c,
            await learn.publish(
              siteId,
              slug,
              { type: 'unit', id, seen, paid, salesVersion },
              publisher(c),
            ),
            200,
          )
        },
      )
      .post(
        '/:slug/publish-units',
        course,
        publish,
        landing,
        validate('json', LearnPublishUnits),
        async (c) => {
          const { siteId, slug } = c.req.valid('param')
          const { ids, seen, paid, salesVersion } = c.req.valid('json')
          return reply(
            c,
            await learn.publish(
              siteId,
              slug,
              { type: 'units', ids, seen, paid, salesVersion },
              publisher(c),
            ),
            200,
          )
        },
      )
      .post(
        '/:slug/lessons/:id/publish',
        item,
        requireSite(db, 'learn.lesson.publish'),
        landing,
        optionalJsonBody,
        validate('json', LearnLessonPublish),
        async (c) => {
          const { siteId, slug, id } = c.req.valid('param')
          const { revision, access: seenAccess, unitAccess } = c.req.valid('json')
          // Открывают урок владелец и администратор. Публикация редактора применяет из черновика
          // доступа только закрытие, чтобы новый материал не ушёл открытым (authoring-repo.ts).
          const access = can(c.var.siteRole, 'learn.manage')
          return reply(
            c,
            await learn.publish(
              siteId,
              slug,
              { type: 'lesson', id, revision, access, seenAccess, unitAccess },
              publisher(c),
            ),
            200,
          )
        },
      )
      .post(
        '/:slug/revisions/:revisionId/restore',
        validate('param', LearnAdminRevisionParams),
        manage,
        // ?version= — версия настроек курса на экране, ?bankVersion= — версия банка теста на экране
        validate('query', LearnCourseRestoreQuery),
        async (c) => {
          const { siteId, slug, revisionId } = c.req.valid('param')
          const versions = c.req.valid('query')
          return reply(c, await learn.restoreCourse(siteId, slug, revisionId, versions), 200)
        },
      )
      .post(
        '/:slug/units/:id/revisions/:revisionId/restore',
        validate('param', LearnAdminItemRevisionParams),
        manage,
        draftVersionQuery,
        async (c) => {
          const { siteId, slug, id, revisionId } = c.req.valid('param')
          const { version } = c.req.valid('query')
          return reply(c, await learn.restoreUnit(siteId, slug, id, revisionId, version), 200)
        },
      )
      .post(
        '/:slug/lessons/:id/revisions/:revisionId/restore',
        validate('param', LearnAdminItemRevisionParams),
        // Возврат урока меняет только содержание черновика — как сохранение у редактора. Возврат
        // курса и юнита выше возвращает и доступ, поэтому он под learn.manage
        requireSite(db, 'learn.history'),
        optionalJsonBody,
        validate('json', LearnLessonRestore),
        async (c) => {
          const { siteId, slug, id, revisionId } = c.req.valid('param')
          const { revision } = c.req.valid('json')
          return reply(c, await learn.restoreLesson(siteId, slug, id, revisionId, revision), 200)
        },
      )
      // Перед подтверждением удаления: сколько действующих платных доступов и товаров заденет
      .get('/:slug/units/:id/sales', item, remove, async (c) => {
        const { siteId, slug, id } = c.req.valid('param')
        const sales = await learn.unitSales(siteId, slug, id)
        return sales ? c.json(sales, 200) : c.json(notFound('Юнит не найден'), 404)
      })
      // Подтверждение относится только к той версии выдач и товаров, которую видел владелец.
      .delete(
        '/:slug/units/:id',
        item,
        remove,
        landing,
        validate('query', LearnUnitRemoveQuery),
        async (c) => {
          const { siteId, slug, id } = c.req.valid('param')
          const { paid, salesVersion } = c.req.valid('query')
          return reply(
            c,
            await learn.archiveUnit(
              siteId,
              slug,
              id,
              paid === 'confirm' ? salesVersion : undefined,
            ),
            200,
          )
        },
      )
      .delete('/:slug/lessons/:id', item, remove, landing, async (c) => {
        const { siteId, slug, id } = c.req.valid('param')
        return reply(c, await learn.archiveLesson(siteId, slug, id), 200)
      })
  )
}
