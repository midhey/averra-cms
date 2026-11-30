import { LearnOverviewQuery, LearnSiteParams } from '@averra/schema'
import { Hono } from 'hono'
import { type AuthEnv, notFound, requireSite } from '../../auth/middleware'
import type { Db } from '../../db/client'
import { validate } from '../../validate'
import { learnOverview } from './overview-repo'

export function learnAdminOverviewRoutes(
  db: Db,
  hasSales: (siteId: string) => Promise<boolean>,
  retentionDays: number,
) {
  return new Hono<AuthEnv>().get(
    '/',
    validate('param', LearnSiteParams),
    requireSite(db, 'learn.students'),
    validate('query', LearnOverviewQuery),
    async (c) => {
      const { siteId } = c.req.valid('param')
      c.header('Cache-Control', 'private, no-store')
      const data = await learnOverview(
        db,
        siteId,
        c.req.valid('query'),
        await hasSales(siteId),
        retentionDays,
      )
      return data ? c.json(data, 200) : c.json(notFound('Опубликованный курс не найден'), 404)
    },
  )
}
