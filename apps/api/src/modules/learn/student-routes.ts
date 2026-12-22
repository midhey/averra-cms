import {
  LearnEmailRequest,
  LearnRegistration,
  LearnSessionAction,
  type LearnStudentProfile,
  LearnSyncRequest,
  LearnVerifyRequest,
  learnBatchBytes,
  legalPages,
} from '@averra/schema'
import { getIP } from 'better-auth/api'
import { and, eq, isNull, sql } from 'drizzle-orm'
import { type Context, Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { etag } from 'hono/etag'
import { createMiddleware } from 'hono/factory'
import { forbidden, notFound, unauthorized } from '../../auth/middleware'
import type { Db } from '../../db/client'
import { learnInvitations, learnStudents, siteUsers, users } from '../../db/schema'
import {
  checkDailyMail,
  dailyMailLimits,
  dailyMailUsage,
  LOGIN_CODES_WARN_SHARE,
} from '../../mail/daily-limits'
import { mailboxKey } from '../../mail/mailbox-key'
import { enqueueMail } from '../../mail/outbox'
import { toMailLine } from '../../mail/templates/line'
import { createRateLimiter, type RateLimiter } from '../../rate-limit'
import { validate, validationError } from '../../validate'
import type { MailDeps } from '../mail/routes'
import { readStoredSettings } from '../settings/read'
import { effectiveSiteUrl } from '../settings/repo'
import { sitesRepo } from '../sites/repo'
import { learnProgressRepo } from './progress-repo'
import { deleteLearnStudent, type LearnAuth } from './student-auth'
import { cabinetAccess } from './student-grants'

/**
 * Адрес политики, с которой ученик соглашается на обработку данных. Только опубликованная
 * страница: согласие со ссылкой на черновик или 404 по 152-ФЗ не согласие. null — политики
 * на сайте нет, регистрация отвечает policy_missing, а кабинет не показывает ссылку
 */
export async function learnPolicyUrl(
  db: Db,
  site: { id: string; settings: unknown },
  siteUrl: string | undefined,
) {
  const settings = readStoredSettings(site.settings)
  const url = effectiveSiteUrl(settings, siteUrl)
  if (!url) return null
  const slug = settings.cookies.policyPage || legalPages.privacy.slug
  const page = await sitesRepo(db).findPage(site.id, slug)
  return page?.published ? new URL(`/${slug}`, url).href : null
}

export type LearnStudentDeps = {
  db: Db
  learnAuth?: LearnAuth
  attemptRetentionDays: number
  siteUrl?: string
  mail: MailDeps
  /** Журнал API: туда — исчерпанный суточный предел писем, чтобы студия заметила */
  log?: (message: string) => void
}

type StudentEnv = { Variables: { student: LearnStudentProfile; siteId: string } }

export const learnRequestCodeLimits = { ip: 10, email: 3, windowMs: 15 * 60_000 } as const
export const learnVerifyCodeLimits = { ip: 30, email: 15, windowMs: 10 * 60_000 } as const
/**
 * Коды входа на весь сайт за час — как общий лимит приёма заявок. Тратят его только запросы,
 * прошедшие лимиты IP и ящика: с разных IP аноним не разошлёт больше. Сутки — dailyMailLimits
 */
export const learnRequestCodeSiteLimit = { max: 100, windowMs: 60 * 60_000 } as const
/**
 * Чтение своих данных — по ученику. Кабинет сверяет снимок при открытии, входе, возврате во
 * вкладку и раз в 5 минут, так что 60 в минуту с запасом. Без лимита поток параллельных запросов
 * держал бы в памяти API весь словарь и журнал ответов и занимал пул соединений базы
 */
export const learnStateLimit = { max: 60, windowMs: 60_000 } as const
/**
 * Выгрузка — самый тяжёлый ответ кабинета: по ученику не чаще 5 в минуту и не больше двух
 * одновременно на весь процесс, чтобы несколько аккаунтов вместе не исчерпали память
 */
export const learnExportLimit = { max: 5, windowMs: 60_000, concurrent: 2 } as const
const policyMissing = () => ({
  error: {
    code: 'policy_missing',
    message: 'На сайте пока недоступна политика обработки персональных данных',
  },
})

function otpLimits(options: { ip: number; email: number; windowMs: number }) {
  return {
    ip: createRateLimiter({ max: options.ip, windowMs: options.windowMs }),
    email: createRateLimiter({ max: options.email, windowMs: options.windowMs }),
  }
}

function tooMany(
  c: Context,
  retryAfterMs: number,
  message = 'Слишком много запросов. Повторите попытку позже',
) {
  c.header('Retry-After', String(Math.max(1, Math.ceil(retryAfterMs / 1000))))
  return c.json({ error: { code: 'rate_limited', message } }, 429)
}

function rateLimited(c: Context, limiter: RateLimiter, key: string) {
  const result = limiter.take(key)
  return result.allowed ? undefined : tooMany(c, result.retryAfterMs)
}

/** Журнал о пределе — не чаще раза в час: при атаке каждая строка о каждом отказе забила бы его */
const LIMIT_LOG_EVERY_MS = 60 * 60_000

/** Предупреждение владельцам о кодах входа — не чаще раза в сутки */
const WARN_EVERY_MS = 24 * 60 * 60_000

/**
 * Адрес уже учится на сайте или приглашён: ему код положен и из запаса суточного предела, когда
 * новых адресов набралось слишком много (dailyMailLimits.loginCodesNewAddresses)
 */
async function knownLearner(db: Db, siteId: string, email: string) {
  const address = email.toLowerCase()
  const [student] = await db
    .select({ id: learnStudents.id })
    .from(learnStudents)
    .innerJoin(siteUsers, eq(siteUsers.id, learnStudents.userId))
    .where(and(eq(learnStudents.siteId, siteId), sql`lower(${siteUsers.email}) = ${address}`))
    .limit(1)
  if (student) return true
  const [invited] = await db
    .select({ id: learnInvitations.id })
    .from(learnInvitations)
    .where(
      and(eq(learnInvitations.siteId, siteId), sql`lower(${learnInvitations.email}) = ${address}`),
    )
    .limit(1)
  return invited !== undefined
}

/**
 * Письмо владельцам: коды входа подходят к суточному потолку. Общим шаблоном «Уведомление»
 * прямо в очередь писем, а не через подписки модуля уведомлений: это защита ящика клиента,
 * владелец должен узнать о ней, даже если служебных получателей не завёл
 */
async function warnOwnersAboutCodes(db: Db, siteName: string, used: number) {
  const owners = await db
    .select({ email: users.email })
    .from(users)
    .where(and(eq(users.role, 'owner'), isNull(users.disabledAt)))
  const { max } = dailyMailLimits.loginCodes
  const reserve = max - dailyMailLimits.loginCodesNewAddresses.max
  await db.transaction(async (tx) => {
    for (const owner of owners) {
      await enqueueMail(tx, {
        template: 'notification',
        to: owner.email,
        data: {
          title: toMailLine(
            `${siteName}: коды входа в кабинет подходят к суточному пределу`,
            200,
            'Коды входа подходят к суточному пределу',
          ),
          lines: [
            `За сутки отправлено ${used} кодов входа из ${max}. Если столько учеников не входило, похоже, что форму входа используют для рассылки на чужие адреса.`,
            `Новым адресам коды перестанут уходить на ${max - reserve}-м письме, последние ${reserve} — запас для тех, кто уже учится или приглашён. Счёт — за последние 24 часа.`,
          ],
          fields: [],
        },
      })
    }
  })
}

export function learnStudentRoutes({
  db,
  learnAuth,
  siteUrl,
  attemptRetentionDays,
  mail,
  log = () => {},
}: LearnStudentDeps) {
  const sites = sitesRepo(db)
  const progress = learnProgressRepo(db, attemptRetentionDays)
  const send = otpLimits(learnRequestCodeLimits)
  const sendPerSite = createRateLimiter(learnRequestCodeSiteLimit)
  let limitLoggedAt = Number.NEGATIVE_INFINITY
  // В памяти: после перезапуска API предупреждение может прийти ещё раз, если счёт всё ещё высок
  let warnedAt = Number.NEGATIVE_INFINITY
  const verify = otpLimits(learnVerifyCodeLimits)
  const register = otpLimits(learnVerifyCodeLimits)
  const sync = createRateLimiter({ max: 240, windowMs: 60_000 })
  const stateReads = createRateLimiter(learnStateLimit)
  const exports = createRateLimiter(learnExportLimit)
  let exporting = 0
  const limitBody = (maxSize: number) =>
    bodyLimit({
      maxSize,
      onError: (c) =>
        c.json({ error: { code: 'too_large', message: 'Пакет данных слишком большой' } }, 413),
    })
  // Для записи проверяем точный Origin, чтобы соседний поддомен тоже не мог действовать за ученика.
  const origin = createMiddleware<StudentEnv>(async (c, next) => {
    if (!learnAuth) return c.json(notFound('Вход в кабинет недоступен'), 404)
    if (c.req.header('origin') !== learnAuth.origin) {
      return c.json(forbidden('Запрос пришёл не из кабинета ученика'), 403)
    }
    return next()
  })
  const ipLimit = (limit: RateLimiter) =>
    createMiddleware<StudentEnv>(
      async (c, next) => rateLimited(c, limit, getIP(c.req.raw, {}) ?? 'no-trusted-ip') ?? next(),
    )
  const privateResponse = createMiddleware<StudentEnv>((c, next) => {
    c.header('Cache-Control', 'private, no-store')
    return next()
  })
  /**
   * Коды входа дошли до LOGIN_CODES_WARN_SHARE суточного предела — письмо владельцам, раз в
   * сутки. Сбой письма не мешает коду: он уже в очереди
   */
  async function warnIfNearLimit(siteName: string, now: Date) {
    if (now.getTime() - warnedAt < WARN_EVERY_MS) return
    try {
      const { count } = await dailyMailUsage(db, dailyMailLimits.loginCodes, { now })
      if (count < Math.ceil(dailyMailLimits.loginCodes.max * LOGIN_CODES_WARN_SHARE)) return
      warnedAt = now.getTime()
      await warnOwnersAboutCodes(db, toMailLine(siteName, 80, 'Кабинет ученика'), count)
      mail.wake()
      log(
        `[${now.toISOString()}] Кабинет учеников: за сутки ${count} кодов входа из ` +
          `${dailyMailLimits.loginCodes.max}, владельцам ушло предупреждение`,
      )
    } catch (error) {
      log(
        `Кабинет учеников: предупреждение о кодах входа не поставлено: ${error instanceof Error ? error.message : String(error)}`,
      )
    }
  }

  function setStudentCookie(c: Context, cookie?: string) {
    if (!cookie) return
    c.header('Set-Cookie', cookie)
    // Caddy восстанавливает только эту cookie, отбрасывая Set-Cookie апстрима.
    if (cookie.startsWith('__Host-')) c.header('X-Averra-Learn-Session', cookie)
  }

  return (
    new Hono<StudentEnv>()
      .use('/auth/*', privateResponse)
      .use('/me/*', privateResponse)
      .post(
        '/auth/request',
        origin,
        ipLimit(send.ip),
        limitBody(8192),
        validate('json', LearnEmailRequest),
        async (c) => {
          if (!learnAuth) return c.json(notFound('Вход в кабинет недоступен'), 404)
          const { email } = c.req.valid('json')
          const limited = rateLimited(c, send.email, mailboxKey(email))
          if (limited) return limited
          const site = await sites.installationSite()
          if (!site) return c.json(notFound('Сайт не найден'), 404)
          const perSite = rateLimited(c, sendPerSite, site.id)
          if (perSite) return perSite
          if (!mail.runtime.status().enabled) {
            return c.json(
              { error: { code: 'mail_disabled', message: 'Вход по почте временно недоступен' } },
              503,
            )
          }
          // Суточные пределы — по очереди писем, они переживают перезапуск API: на ящик (перебор
          // кода) и на весь сайт (почта клиента не уходит в лимит провайдера и спам)
          const now = new Date()
          const mailbox = await checkDailyMail(db, dailyMailLimits.loginCodesPerMailbox, {
            now,
            recipient: email,
            siteId: site.id,
          })
          if (!mailbox.allowed) {
            return tooMany(
              c,
              mailbox.retryAfterMs,
              'На этот адрес за сутки ушло слишком много кодов. Попробуйте позже',
            )
          }
          // Знакомым адресам — весь предел, новым — без запаса: рассылка на чужие адреса не
          // запирает кабинет тем, кто уже учится
          const limit = (await knownLearner(db, site.id, email))
            ? dailyMailLimits.loginCodes
            : dailyMailLimits.loginCodesNewAddresses
          const daily = await checkDailyMail(db, limit, { now })
          if (!daily.allowed) {
            if (now.getTime() - limitLoggedAt >= LIMIT_LOG_EVERY_MS) {
              limitLoggedAt = now.getTime()
              log(
                `[${now.toISOString()}] Кабинет учеников: исчерпан суточный предел кодов входа ` +
                  `(${limit.max} писем${limit === dailyMailLimits.loginCodes ? '' : ' на новые адреса'}), ` +
                  'новые коды не отправляются. ' +
                  'Похоже на рассылку на чужие адреса: проверьте запросы /api/learn/app/auth/request',
              )
            }
            return tooMany(
              c,
              daily.retryAfterMs,
              'Вход по почте на сегодня временно недоступен. Попробуйте позже',
            )
          }
          await learnAuth.requestCode(site, email)
          mail.wake()
          await warnIfNearLimit(site.name, now)
          return c.json({ ok: true }, 200)
        },
      )
      .post(
        '/auth/verify',
        origin,
        ipLimit(verify.ip),
        limitBody(8192),
        validate('json', LearnVerifyRequest),
        async (c) => {
          if (!learnAuth) return c.json(notFound('Вход в кабинет недоступен'), 404)
          const input = c.req.valid('json')
          const limited = rateLimited(c, verify.email, mailboxKey(input.email))
          if (limited) return limited
          const site = await sites.installationSite()
          if (!site) return c.json(notFound('Сайт не найден'), 404)
          const policy = await learnPolicyUrl(db, site, siteUrl)
          const result = await learnAuth.verifyCode(site, policy, input, c.req.raw)
          if (result.status === 'invalid')
            return c.json(
              validationError([
                {
                  path: 'code',
                  message: 'Код неверен или истёк. Запросите новый код при необходимости',
                },
              ]),
              400,
            )
          if (result.status === 'consent') {
            if (!policy) return c.json(policyMissing(), 503)
            return c.json(
              validationError([
                {
                  path: 'consent',
                  message: 'Для первого входа нужно согласие на обработку персональных данных',
                },
              ]),
              400,
            )
          }
          if (result.status === 'registration_required') return c.json(result, 200)
          setStudentCookie(c, result.cookie)
          return c.json(result.profile, 200)
        },
      )
      .post(
        '/auth/register',
        origin,
        ipLimit(register.ip),
        limitBody(8192),
        validate('json', LearnRegistration),
        async (c) => {
          if (!learnAuth) return c.json(notFound('Вход в кабинет недоступен'), 404)
          const input = c.req.valid('json')
          const limited = rateLimited(c, register.email, mailboxKey(input.email))
          if (limited) return limited
          const site = await sites.installationSite()
          if (!site) return c.json(notFound('Сайт не найден'), 404)
          const policy = await learnPolicyUrl(db, site, siteUrl)
          if (!policy) return c.json(policyMissing(), 503)
          const result = await learnAuth.register(site, policy, input, c.req.raw)
          if (result.status === 'invalid')
            return c.json(
              validationError([
                {
                  path: 'confirmation',
                  message: 'Подтверждение недействительно. Запросите новый код',
                },
              ]),
              400,
            )
          setStudentCookie(c, result.cookie)
          return c.json(result.profile, 200)
        },
      )
      .use('/me/*', async (c, next) => {
        if (!learnAuth) return c.json(unauthorized(), 401)
        // Кабинет спрашивает состояние на каждой странице, и у гостя 401 оставлял красную ошибку в
        // консоли — среди неё не видно настоящих. Гость (cookie кабинета нет) получает 200 и
        // profile: null; истёкшая или чужая сессия — по-прежнему 401
        if (
          (c.req.method === 'GET' || c.req.method === 'HEAD') &&
          c.req.path.endsWith('/me/state') &&
          !learnAuth.hasSession(c.req.raw)
        )
          return c.json({ profile: null }, 200)
        const site = await sites.installationSite()
        const student = site && (await learnAuth.student(c.req.raw, site.id))
        if (!site || !student) return c.json(unauthorized(), 401)
        c.set('student', student)
        c.set('siteId', site.id)
        return next()
      })
      // Кабинет перепроверяет состояние при возврате во вкладку: на 304 он не скачивает, не разбирает
      // и не перезаписывает снимок ученика. no-store не мешает — копию держит сам кабинет
      .get('/me/state', etag(), async (c) => {
        const limited = rateLimited(c, stateReads, c.var.student.id)
        if (limited) return limited
        const state = await progress.state(c.var.siteId, c.var.student.id)
        return state ? c.json(state, 200) : c.json(unauthorized(), 401)
      })
      .get('/me/access', etag(), async (c) =>
        c.json(await cabinetAccess(db, c.var.siteId, c.var.student.id), 200),
      )
      .post(
        '/me/sync',
        origin,
        limitBody(learnBatchBytes),
        validate('json', LearnSyncRequest),
        async (c) => {
          const { studentId, batch } = c.req.valid('json')
          if (studentId !== c.var.student.id)
            return c.json(unauthorized('Войдите в нужный аккаунт ученика'), 401)
          const limited = rateLimited(c, sync, c.var.student.id)
          if (limited) return limited
          const stored = await progress.sync(c.var.siteId, studentId, batch)
          return stored
            ? c.json({ ok: true as const, skipped: stored.skipped }, 200)
            : c.json(unauthorized(), 401)
        },
      )
      .get('/me/export', async (c) => {
        const limited = rateLimited(c, exports, c.var.student.id)
        if (limited) return limited
        if (exporting >= learnExportLimit.concurrent)
          return tooMany(c, 5_000, 'Выгрузка сейчас занята. Повторите через несколько секунд')
        exporting += 1
        try {
          const data = await progress.export(c.var.siteId, c.var.student.id)
          if (!data) return c.json(unauthorized(), 401)
          c.header('Content-Disposition', 'attachment; filename="averra-learn.json"')
          return c.json(data, 200)
        } finally {
          exporting -= 1
        }
      })
      .post(
        '/me/logout',
        origin,
        limitBody(8192),
        validate('json', LearnSessionAction),
        async (c) => {
          if (c.req.valid('json').studentId !== c.var.student.id) return c.json(unauthorized(), 401)
          setStudentCookie(c, await learnAuth?.signOut(c.req.raw))
          return c.json({ ok: true }, 200)
        },
      )
      .delete(
        '/me/account',
        origin,
        limitBody(8192),
        validate('json', LearnSessionAction),
        async (c) => {
          if (c.req.valid('json').studentId !== c.var.student.id) return c.json(unauthorized(), 401)
          if (!(await deleteLearnStudent(db, c.var.siteId, c.var.student.id)))
            return c.json(unauthorized(), 401)
          setStudentCookie(c, await learnAuth?.signOut(c.req.raw))
          return c.json({ ok: true }, 200)
        },
      )
  )
}
