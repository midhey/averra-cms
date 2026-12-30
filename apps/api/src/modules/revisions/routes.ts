import { ExistingPageSlug, PageContent, PageRestore, PageTitle, Uuid } from '@averra/schema'
import { Hono } from 'hono'
import { z } from 'zod'
import { authorFor } from '../../auth/author-view'
import { type AuthEnv, notFound, requireSite } from '../../auth/middleware'
import type { Db } from '../../db/client'
import { conflict, draftChanged, draftVersionRequired, type Issue } from '../../errors'
import { optionalJsonBody, validate } from '../../validate'
import { checkPageCustomBlocks } from '../custom-blocks/service'
import { missingMediaIssues } from '../shared/media-refs'
import { sitesRepo } from '../sites/repo'
import { templateRefusal } from '../sites/template-access'
import { revisionsRepo } from './repo'

const PageParams = z.object({ siteId: Uuid(), slug: ExistingPageSlug })

const PAGE_CHANGED =
  'Черновик страницы изменили в другом месте (другая вкладка, коллега или токен MCP), пока он был открыт'
const RevisionParams = PageParams.extend({ revisionId: Uuid() })

/**
 * История публикаций страницы. Монтируется на /sites/:siteId/pages/:slug/revisions.
 * Права — те же, что у страницы: смотреть — чтение сайта, возвращать — правка черновика
 * (возврат меняет только черновик, на сайт его выкладывает публикация). Шаблон страницы записи
 * возвращает тот, кто его правит (templateRefusal)
 */
export function revisionsRoutes({ db }: { db: Db }) {
  const revisions = revisionsRepo(db)
  const sites = sitesRepo(db)

  /** Версии нет: если нет и страницы, говорим об этом — так понятнее, что искать */
  const missing = async (siteId: string, slug: string) =>
    notFound((await sites.findPage(siteId, slug)) ? 'Версия не найдена' : 'Страница не найдена')

  return new Hono<AuthEnv>()
    .get('/', validate('param', PageParams), requireSite(db, 'site.read'), async (c) => {
      const { siteId, slug } = c.req.valid('param')
      if (!(await sites.findPage(siteId, slug))) {
        return c.json(notFound('Страница не найдена'), 404)
      }
      const actor = c.var.actor
      const rows = await revisions.list(siteId, slug)
      return c.json(
        rows.map((row) => ({ ...row, author: authorFor(actor, row.author) })),
        200,
      )
    })

    .get(
      '/:revisionId',
      validate('param', RevisionParams),
      requireSite(db, 'site.read'),
      async (c) => {
        const { siteId, slug, revisionId } = c.req.valid('param')
        const revision = await revisions.find(siteId, slug, revisionId)
        if (!revision) return c.json(await missing(siteId, slug), 404)
        return c.json({ ...revision, author: authorFor(c.var.actor, revision.author) }, 200)
      },
    )

    .post(
      '/:revisionId/restore',
      validate('param', RevisionParams),
      requireSite(db, 'page.edit'),
      // Версия черновика, на котором открыт редактор: черновик, сохранённый за это время в другом
      // месте, возврат не затирает. Человек тело может не присылать — тогда возврат как раньше
      optionalJsonBody,
      validate('json', PageRestore),
      async (c) => {
        const { siteId, slug, revisionId } = c.req.valid('param')
        const { updatedAt } = c.req.valid('json')
        const refused = await templateRefusal(c, db, siteId, slug)
        if (refused) return refused
        const revision = await revisions.find(siteId, slug, revisionId)
        if (!revision) return c.json(await missing(siteId, slug), 404)
        // Возврат — та же запись черновика: токену без версии нельзя, как и при сохранении
        if (c.var.actor.kind === 'token' && updatedAt === undefined) {
          return c.json(draftVersionRequired('updatedAt'), 428)
        }

        // Снимок в базе не меняется, а схемы блоков в коде — да. Черновик, который API сам
        // не дал бы сохранить, через возврат тоже не пускаем. Схема заодно подставит
        // значения по умолчанию у полей, появившихся после публикации
        const title = PageTitle.safeParse(revision.title)
        const content = PageContent.safeParse(revision.content)
        if (!title.success || !content.success) {
          const issues = [
            ...(title.error?.issues ?? []).map((issue) => ({ ...issue, path: ['title'] })),
            ...(content.error?.issues ?? []).map((issue) => ({
              ...issue,
              path: ['content', ...issue.path],
            })),
          ].map((issue) => ({ path: issue.path.map(String).join('.'), message: issue.message }))
          const message = `Версия ${revision.version} не подходит под нынешние схемы блоков, вернуть её в черновик нельзя`
          return c.json(conflict(message, issues), 409)
        }

        // Картинку из версии могли удалить из медиатеки: такой черновик API не дал бы сохранить
        const refuseMedia = (issues: Issue[]) => {
          const message = `В версии ${revision.version} есть картинки, которых уже нет в медиатеке, вернуть её в черновик нельзя`
          return c.json(conflict(message, issues), 409)
        }
        const lostMedia = await missingMediaIssues(db, siteId, content.data)
        if (lostMedia.length > 0) return refuseMedia(lostMedia)

        // Свой блок из версии могли удалить или опубликовать с другими полями
        const custom = await checkPageCustomBlocks(db, siteId, content.data)
        if (custom.issues.length > 0) {
          const message = `Свои блоки версии ${revision.version} не подходят под опубликованные определения, вернуть её в черновик нельзя`
          return c.json(conflict(message, custom.issues), 409)
        }

        // Версия — только в свою страницу: ту могли удалить, пока шли проверки, и на её адрес
        // поднялась бы вложенная
        const page = await sites.updateDraft(
          siteId,
          slug,
          title.data,
          custom.content,
          updatedAt,
          revision.pageId,
        )
        // Картинку удалили между проверкой и записью
        if (page === 'media') {
          return refuseMedia(await missingMediaIssues(db, siteId, content.data))
        }
        if (!page && updatedAt !== undefined && (await sites.findPage(siteId, slug))) {
          return c.json(draftChanged(PAGE_CHANGED), 409)
        }
        if (!page) return c.json(notFound('Страница не найдена'), 404)
        return c.json(page, 200)
      },
    )
}
