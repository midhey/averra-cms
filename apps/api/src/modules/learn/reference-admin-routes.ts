import {
  LearnAdminCourseParams,
  LearnAdminReferenceParams,
  LearnCreateReferenceArticle,
  LearnReferenceDraft,
  learnReferenceArticlePath,
} from '@averra/schema'
import { Hono } from 'hono'
import { type AuthEnv, notFound, requireSite } from '../../auth/middleware'
import type { Db } from '../../db/client'
import { conflict, draftChanged } from '../../errors'
import { draftVersionQuery, tokenDraftVersion, validate } from '../../validate'
import { sitesRepo } from '../sites/repo'
import { learnReferenceRepo } from './reference-repo'

const courseMissing = notFound('Курс не найден')
const articleMissing = notFound('Статья не найдена')
const articleChanged = draftChanged(
  'Черновик статьи изменили в другом месте (другая вкладка, коллега или токен MCP), пока он был открыт',
)

export function learnReferenceAdminRoutes(db: Db, appUrl?: string) {
  const reference = learnReferenceRepo(db)
  const sites = sitesRepo(db)
  const edit = requireSite(db, 'learn.edit')
  const publish = requireSite(db, 'learn.lesson.publish')
  const course = validate('param', LearnAdminCourseParams)
  const item = validate('param', LearnAdminReferenceParams)

  return (
    new Hono<AuthEnv>()
      .get('/:slug/reference', course, edit, async (c) => {
        const { siteId, slug } = c.req.valid('param')
        const rows = await reference.adminList(siteId, slug)
        if (!rows) return c.json(courseMissing, 404)
        const cabinet = appUrl && (await sites.installationSite())?.id === siteId && appUrl
        return c.json(
          rows.map(({ coursePublished, ...row }) => ({
            ...row,
            publicUrl:
              cabinet && coursePublished && row.published
                ? new URL(learnReferenceArticlePath(row.key), cabinet).href
                : null,
          })),
          200,
        )
      })
      .get('/:slug/reference/:key', item, edit, async (c) => {
        const { siteId, slug, key } = c.req.valid('param')
        const row = await reference.adminArticle(siteId, slug, key)
        return row ? c.json(row, 200) : c.json(articleMissing, 404)
      })
      .post(
        '/:slug/reference',
        course,
        edit,
        validate('json', LearnCreateReferenceArticle),
        async (c) => {
          const { siteId, slug } = c.req.valid('param')
          const { key, content } = c.req.valid('json')
          const result = await reference.createDraft(siteId, slug, key, content)
          if (result === 'missing') return c.json(courseMissing, 404)
          if (result === 'taken')
            return c.json(conflict('Ключ статьи уже занят на этом сайте'), 409)
          return c.json({ key }, 201)
        },
      )
      // ?version= — версия черновика, от которой шли правки (draft-version.ts): другая — 409
      .put(
        '/:slug/reference/:key',
        item,
        edit,
        draftVersionQuery,
        validate('json', LearnReferenceDraft),
        tokenDraftVersion,
        async (c) => {
          const { siteId, slug, key } = c.req.valid('param')
          const { content } = c.req.valid('json')
          const { version } = c.req.valid('query')
          const row = await reference.saveDraft(siteId, slug, key, content, version)
          if (row === 'changed') return c.json(articleChanged, 409)
          return row ? c.json(row, 200) : c.json(articleMissing, 404)
        },
      )
      // ?version= — версия черновика, который видел человек: без неё публикуется черновик из базы
      .post('/:slug/reference/:key/publish', item, publish, draftVersionQuery, async (c) => {
        const { siteId, slug, key } = c.req.valid('param')
        const { version } = c.req.valid('query')
        const row = await reference.setPublished(siteId, slug, key, true, version)
        if (row === 'changed') return c.json(articleChanged, 409)
        return row ? c.json(row, 200) : c.json(articleMissing, 404)
      })
      .post('/:slug/reference/:key/unpublish', item, publish, async (c) => {
        const { siteId, slug, key } = c.req.valid('param')
        const row = await reference.setPublished(siteId, slug, key, false)
        if (row === 'changed') return c.json(articleChanged, 409)
        return row ? c.json(row, 200) : c.json(articleMissing, 404)
      })
  )
}
