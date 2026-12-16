import {
  LearnAdminAccessParams,
  LearnAdminStudentParams,
  LearnExtendAccess,
  LearnGrantAccess,
  LearnInviteStudent,
  LearnSiteParams,
  LearnStudentContactQuery,
  LearnStudentListQuery,
} from '@averra/schema'
import { Hono } from 'hono'
import { type AuthEnv, forbidden, notFound, requireSite } from '../../auth/middleware'
import { csvExportStream } from '../../csv'
import { errorForLog } from '../../log-error'
import { checkDailyMail, dailyMailLimits } from '../../mail/daily-limits'
import { mailboxKey } from '../../mail/mailbox-key'
import { enqueueMail } from '../../mail/outbox'
import { toMailLine } from '../../mail/templates/line'
import { createRateLimiter } from '../../rate-limit'
import { validate, validationError } from '../../validate'
import {
  DAILY_INVITES_MESSAGE,
  INVITES_PER_ADDRESS,
  INVITES_PER_INVITER,
  tooManyInvites,
} from '../invitations/routes'
import { sitesRepo } from '../sites/repo'
import { isoDay } from './overview-period'
import { learnRepo } from './repo'
import { deleteLearnStudent } from './student-auth'
import { cancelInvitation, queueStudentInvitation } from './student-invitations'
import type { LearnStudentDeps } from './student-routes'
import { learnStudentsRepo } from './students-repo'

const badExpiry = () => validationError([{ path: 'expiresAt', message: 'Выберите срок в будущем' }])
const expired = (expiresAt: string | null | undefined) =>
  expiresAt && Date.parse(expiresAt) <= Date.now()

export function learnAdminStudentRoutes(
  { db, learnAuth, mail, attemptRetentionDays }: LearnStudentDeps,
  hasSales: (siteId: string) => Promise<boolean>,
  log: (message: string) => void,
) {
  const students = learnStudentsRepo(db, attemptRetentionDays)
  const sites = sitesRepo(db)
  // Каждое приглашение — письмо на любой адрес с ящика клиента: те же лимиты, что у приглашений
  // участников, и общий с ними суточный предел (dailyMailLimits.invitations)
  const byInviter = createRateLimiter(INVITES_PER_INVITER)
  const byAddress = createRateLimiter(INVITES_PER_ADDRESS)
  const usesSales = (filter: string | undefined) => filter === 'inactive' || filter === 'unpaid'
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
        const { siteId } = c.req.valid('param')
        const query = c.req.valid('query')
        const salesEnabled = usesSales(query.filter) && (await hasSales(siteId))
        return c.json(await students.list(siteId, query, new Date(), salesEnabled), 200)
      },
    )
    .get(
      '/export',
      validate('param', LearnSiteParams),
      validate('query', LearnStudentContactQuery),
      async (c) => {
        const actor = c.var.actor
        if (actor.kind !== 'user')
          return c.json(forbidden('Выгрузка доступна участнику сайта'), 403)
        const { siteId } = c.req.valid('param')
        const query = c.req.valid('query')
        const salesEnabled = usesSales(query.filter) && (await hasSales(siteId))
        if (usesSales(query.filter) && !salesEnabled)
          return c.json(notFound('Продажи не подключены'), 404)
        const now = new Date()
        log(
          `[${now.toISOString()}] Экспорт персональных данных учеников: участник ${actor.user.id}, ` +
            `сайт ${siteId}, фильтр ${query.filter}, период ${query.period ?? '30d'}, курс ${query.course ?? 'все'}`,
        )
        const stream = csvExportStream(
          ['Имя', 'Электронная почта'],
          (after: string | undefined) =>
            students.exportBatch(siteId, query, now, salesEnabled, after),
          ({ id }) => id,
          ({ name, email }) => [name, email],
          (error) =>
            console.error(`Выгрузка CSV учеников сайта ${siteId} оборвалась`, errorForLog(error)),
        )
        return c.body(stream, 200, {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="learn-students-${query.filter}-${isoDay(now)}.csv"`,
        })
      },
    )
    .get('/catalog', validate('param', LearnSiteParams), async (c) =>
      c.json(await learnRepo(db).publishedOutlines(c.req.valid('param').siteId), 200),
    )
    .post(
      '/invite',
      validate('param', LearnSiteParams),
      validate('json', LearnInviteStudent),
      async (c) => {
        const { siteId } = c.req.valid('param')
        const site = await sites.installationSite()
        if (!learnAuth || !site || siteId !== site.id)
          return c.json(notFound('Кабинет учеников не настроен'), 404)
        const { actor } = c.var
        if (actor.kind !== 'user') return c.json(forbidden('Приглашает участник сайта'), 403)
        const input = c.req.valid('json')
        if (expired(input.grant?.expiresAt)) return c.json(badExpiry(), 400)
        const status = mail.runtime.status()
        if (!status.enabled)
          return c.json({ error: { code: 'mail_disabled', message: status.reason } }, 503)
        const fromInviter = byInviter.take(actor.user.id)
        if (!fromInviter.allowed) {
          return c.json(
            tooManyInvites('Слишком много приглашений за час', fromInviter.retryAfterMs),
            429,
          )
        }
        const toAddress = byAddress.take(`${siteId} ${mailboxKey(input.email)}`)
        if (!toAddress.allowed) {
          return c.json(
            tooManyInvites(
              `На ${input.email} уже ушло несколько приглашений за час`,
              toAddress.retryAfterMs,
            ),
            429,
          )
        }
        const daily = await checkDailyMail(db, dailyMailLimits.invitations)
        if (!daily.allowed) {
          return c.json(tooManyInvites(DAILY_INVITES_MESSAGE, daily.retryAfterMs), 429)
        }
        const queued = await queueStudentInvitation(
          db,
          siteId,
          input,
          actor.user.id,
          (tx, existingStudent) =>
            enqueueMail(tx, {
              template: 'learn-invitation',
              siteId,
              to: input.email,
              data: {
                url: existingStudent
                  ? learnAuth.loginUrl
                  : new URL('./register', learnAuth.loginUrl).href,
                siteName: toMailLine(site.name, 80, 'Кабинет ученика'),
              },
            }),
        )
        if (!queued) return c.json(notFound('Материал курса не найден'), 404)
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
      if (
        !(await deleteLearnStudent(db, siteId, studentId)) &&
        !(await cancelInvitation(db, siteId, studentId))
      )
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
        if (expired(grant.expiresAt)) return c.json(badExpiry(), 400)
        const row = await students.grant(siteId, studentId, grant, actor.user.id)
        return row ? c.json(row, 200) : c.json(notFound('Ученик или материал курса не найден'), 404)
      },
    )
    .put(
      '/:studentId/access/:accessId',
      validate('param', LearnAdminAccessParams),
      validate('json', LearnExtendAccess),
      async (c) => {
        const { siteId, studentId, accessId } = c.req.valid('param')
        const { expiresAt } = c.req.valid('json')
        if (expired(expiresAt)) return c.json(badExpiry(), 400)
        if (!(await students.extend(siteId, studentId, accessId, expiresAt)))
          return c.json(
            notFound('Выдача для продления не найдена. Проверьте, что новый срок больше текущего'),
            404,
          )
        return c.json({ ok: true }, 200)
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
