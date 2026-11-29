import {
  LearnAdminAccessParams,
  LearnAdminStudentParams,
  LearnEmailRequest,
  LearnGrantAccess,
  LearnSiteParams,
  LearnStudentListQuery,
} from '@averra/schema'
import { Hono } from 'hono'
import { type AuthEnv, forbidden, notFound, requireSite } from '../../auth/middleware'
import { enqueueMail } from '../../mail/outbox'
import { toMailLine } from '../../mail/templates/line'
import { validate, validationError } from '../../validate'
import { sitesRepo } from '../sites/repo'
import { deleteLearnStudent } from './student-auth'
import type { LearnStudentDeps } from './student-routes'
import { learnStudentsRepo } from './students-repo'

export function learnAdminStudentRoutes({ db, learnAuth, mail }: LearnStudentDeps) {
  const students = learnStudentsRepo(db)
  const sites = sitesRepo(db)
  return new Hono<AuthEnv>()
    .use('*', requireSite(db, 'learn.students'))
    .use('*', (c, next) => {
      c.header('Cache-Control', 'private, no-store')
      return next()
    })
    .get(
      '/',
      validate('param', LearnSiteParams),
      validate('query', LearnStudentListQuery),
      async (c) => {
        return c.json(await students.list(c.req.valid('param').siteId, c.req.valid('query')), 200)
      },
    )
    .post(
      '/invite',
      validate('param', LearnSiteParams),
      validate('json', LearnEmailRequest),
      async (c) => {
        const { siteId } = c.req.valid('param')
        const site = await sites.installationSite()
        if (!learnAuth || !site || siteId !== site.id)
          return c.json(notFound('Кабинет учеников не настроен'), 404)
        const status = mail.runtime.status()
        if (!status.enabled)
          return c.json({ error: { code: 'mail_disabled', message: status.reason } }, 503)
        await db.transaction((tx) =>
          enqueueMail(tx, {
            template: 'learn-invitation',
            siteId,
            to: c.req.valid('json').email,
            data: {
              url: learnAuth.loginUrl,
              siteName: toMailLine(site.name, 80, 'Кабинет ученика'),
            },
          }),
        )
        mail.wake()
        return c.json({ ok: true }, 200)
      },
    )
    .get('/:studentId', validate('param', LearnAdminStudentParams), async (c) => {
      const { siteId, studentId } = c.req.valid('param')
      const detail = await students.detail(siteId, studentId)
      return detail ? c.json(detail, 200) : c.json(notFound('Ученик не найден'), 404)
    })
    .delete('/:studentId', validate('param', LearnAdminStudentParams), async (c) => {
      const { siteId, studentId } = c.req.valid('param')
      if (!(await deleteLearnStudent(db, siteId, studentId)))
        return c.json(notFound('Ученик не найден'), 404)
      return c.json({ ok: true }, 200)
    })
    .post(
      '/:studentId/access',
      validate('param', LearnAdminStudentParams),
      validate('json', LearnGrantAccess),
      async (c) => {
        const { siteId, studentId } = c.req.valid('param')
        const { actor } = c.var
        if (actor.kind !== 'user') return c.json(forbidden('Доступ выдаёт участник сайта'), 403)
        const grant = c.req.valid('json')
        if (grant.expiresAt && Date.parse(grant.expiresAt) <= Date.now()) {
          return c.json(
            validationError([{ path: 'expiresAt', message: 'Выберите срок в будущем' }]),
            400,
          )
        }
        const row = await students.grant(siteId, studentId, grant, actor.user.id)
        return row ? c.json(row, 200) : c.json(notFound('Ученик или материал курса не найден'), 404)
      },
    )
    .delete(
      '/:studentId/access/:accessId',
      validate('param', LearnAdminAccessParams),
      async (c) => {
        const { siteId, studentId, accessId } = c.req.valid('param')
        if (!(await students.revoke(siteId, studentId, accessId)))
          return c.json(notFound('Выдача доступа не найдена'), 404)
        return c.json({ ok: true }, 200)
      },
    )
}
