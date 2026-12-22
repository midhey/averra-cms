import { Uuid } from '@averra/schema'
import { and, count, desc, eq, gte, isNotNull } from 'drizzle-orm'
import { Hono } from 'hono'
import { z } from 'zod'
import { type AuthEnv, notFound, requireSite } from '../../auth/middleware'
import type { Db } from '../../db/client'
import { leads, siteUsers } from '../../db/schema'
import { validate } from '../../validate'
import type { MailDeps } from '../mail/routes'
import { policyUrlOf } from '../settings/policy-url'
import { sitesRepo } from '../sites/repo'

const SiteParams = z.object({ siteId: Uuid() })
/** Последних людей на экране. Больше — по поиску, когда он понадобится */
const PEOPLE_SHOWN = 100
const WEEK_MS = 7 * 24 * 60 * 60_000

type Deps = { db: Db; siteUrl: string | undefined; mail: MailDeps }

/**
 * Личный кабинет сайта в админке: чего не хватает для входа и кто зарегистрирован. Монтируется на
 * /sites/:siteId/cabinet. Права — как у заявок: это персональные данные, токену API — 403. Сами
 * переключатели — поле cabinet настроек сайта (modules/settings)
 */
export function cabinetAdminRoutes({ db, siteUrl, mail }: Deps) {
  return new Hono<AuthEnv>().get(
    '/',
    validate('param', SiteParams),
    requireSite(db, 'leads.read'),
    async (c) => {
      const { siteId } = c.req.valid('param')
      const site = await sitesRepo(db).find(siteId)
      if (!site) return c.json(notFound('Сайт не найден'), 404)
      // Согласие кабинета пусто у людей, которые пользуются только аддоном: они не здесь
      const members = and(eq(siteUsers.siteId, siteId), isNotNull(siteUsers.consentAt))
      const [people, [total], [fresh], policyUrl] = await Promise.all([
        db
          .select({
            id: siteUsers.id,
            name: siteUsers.name,
            email: siteUsers.email,
            joinedAt: siteUsers.consentAt,
            requests: count(leads.id),
          })
          .from(siteUsers)
          .leftJoin(leads, eq(leads.accountId, siteUsers.id))
          .where(members)
          .groupBy(siteUsers.id)
          .orderBy(desc(siteUsers.consentAt), siteUsers.id)
          .limit(PEOPLE_SHOWN),
        db.select({ count: count() }).from(siteUsers).where(members),
        db
          .select({ count: count() })
          .from(siteUsers)
          .where(and(members, gte(siteUsers.consentAt, new Date(Date.now() - WEEK_MS)))),
        policyUrlOf(db, site, siteUrl),
      ])
      c.header('Cache-Control', 'no-store')
      return c.json(
        {
          mailReady: mail.runtime.status().enabled,
          policyReady: policyUrl !== null,
          url: siteUrl ? new URL('/account', siteUrl).href : null,
          people,
          total: total?.count ?? 0,
          fresh: fresh?.count ?? 0,
        },
        200,
      )
    },
  )
}
