import { footerContacts, MailAddress, socialLinks, telHref, visibleBlocks } from '@averra/schema'
import { getIP } from 'better-auth/api'
import { type Context, Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { z } from 'zod'
import type { Db } from '../../db/client'
import { mailboxKey } from '../../mail/mailbox-key'
import { createRateLimiter } from '../../rate-limit'
import {
  loginCodeAllowance,
  requestCodeLimits,
  requestCodeSiteLimit,
  verifyCodeLimits,
} from '../accounts/limits'
import { pagePath } from '../leads/service'
import type { MailDeps } from '../mail/routes'
import { policyUrlOf } from '../settings/policy-url'
import { readStoredSettings } from '../settings/read'
import { sitesRepo } from '../sites/repo'
import { publishedTheme } from '../theme/read'
import {
  cabinetHeaders,
  cabinetPage,
  codeBody,
  contactLinks,
  deleteBody,
  loginBody,
  messageBody,
  passkeyOfferBody,
  profileBody,
  registerBody,
  requestsBody,
} from './pages'
import { passkeyScript } from './passkey-script'
import { type Cabinet, PASSKEYS_MAX } from './service'

/** Адрес кабинета на сайте. Caddy домена сайта передаёт его сюда как /api/account */
const HOME = '/account'
const Email = z.string().trim().toLowerCase().pipe(MailAddress)
const Code = z
  .string()
  .transform((value) => value.replace(/\s/g, ''))
  .pipe(z.string().regex(/^\d{6}$/))
const Confirmation = z.string().regex(/^[\da-f]{64}$/)
const PersonName = z
  .string()
  .transform((value) => value.replace(/\s+/g, ' ').trim())
  .pipe(z.string().min(1).max(80))
const PasskeyId = z.uuid()
/** Ответ устройства: подпись и состав проверяет Better Auth, здесь — только форма */
const Credential = z
  .string()
  .transform((value, ctx) => {
    try {
      return JSON.parse(value) as unknown
    } catch {
      ctx.addIssue({ code: 'custom', message: 'Не JSON' })
      return z.NEVER
    }
  })
  .pipe(z.looseObject({ id: z.string().min(1).max(1400), response: z.looseObject({}) }))
/** «Не сейчас» помнит само устройство: на другом предложим снова */
const LATER_COOKIE = 'averra_account_no_passkey'
const LIMIT_LOG_EVERY_MS = 60 * 60_000
const TOO_MANY = 'Слишком много попыток. Подождите несколько минут'
const NAME_ERROR = 'Напишите имя: до 80 символов'

/** Название ключа в профиле: по нему человек узнает своё устройство */
function deviceName(userAgent = '') {
  const known = [
    [/iPhone/, 'iPhone'],
    [/iPad/, 'iPad'],
    [/Android/, 'Android'],
    [/Windows/, 'Компьютер с Windows'],
    [/Macintosh/, 'Mac'],
    [/CrOS/, 'Chromebook'],
    [/Linux/, 'Компьютер с Linux'],
  ] as const
  return known.find(([pattern]) => pattern.test(userAgent))?.[1] ?? 'Устройство'
}

type CabinetDeps = {
  db: Db
  cabinet: Cabinet | undefined
  siteUrl: string | undefined
  mail: MailDeps
  log: (message: string) => void
  /** Рамка кабинета из текущей версии сайта. undefined — ещё не собрана */
  frame?: (() => Promise<string | undefined>) | undefined
}

type Site = NonNullable<Awaited<ReturnType<ReturnType<typeof sitesRepo>['installationSite']>>>

/**
 * Личный кабинет сайта: страницы для браузера, JavaScript нужен только ключу входа. Открыт без входа в админку
 * (auth/middleware.ts): вход свой. Каждая запись проверяет Origin — чужая страница не отправит
 * форму за человека, хотя cookie и так SameSite=Strict
 */
export function cabinetRoutes({ db, cabinet, siteUrl, mail, log, frame }: CabinetDeps) {
  const sites = sitesRepo(db)
  const limiters = (limits: { ip: number; email: number; windowMs: number }) => ({
    ip: createRateLimiter({ max: limits.ip, windowMs: limits.windowMs }),
    email: createRateLimiter({ max: limits.email, windowMs: limits.windowMs }),
  })
  const send = limiters(requestCodeLimits)
  const sendPerSite = createRateLimiter(requestCodeSiteLimit)
  const verify = limiters(verifyCodeLimits)
  const register = limiters(verifyCodeLimits)
  const passkeyByIp = createRateLimiter({
    max: verifyCodeLimits.ip,
    windowMs: verifyCodeLimits.windowMs,
  })
  let limitLoggedAt = Number.NEGATIVE_INFINITY

  async function enabledSite() {
    const site = cabinet && (await sites.installationSite())
    return site && readStoredSettings(site.settings).cabinet.enabled ? site : undefined
  }
  async function page(
    c: Context,
    site: Site,
    title: string,
    body: Parameters<typeof cabinetPage>[0]['body'],
    status: ContentfulStatusCode = 200,
  ) {
    const content = await cabinetPage({
      frame: await frame?.(),
      theme: publishedTheme(site),
      siteName: site.name,
      title,
      body,
    })
    return c.html(content, status, cabinetHeaders(c.get('cabinet').origin))
  }
  const message = (
    c: Context,
    site: Site,
    status: ContentfulStatusCode,
    title: string,
    text: string,
  ) =>
    page(
      c,
      site,
      title,
      messageBody({ title, message: text, link: { href: HOME, label: 'В кабинет' } }),
      status,
    )
  const tooMany = (c: Context, site: Site, retryAfterMs: number, text?: string) => {
    c.header('Retry-After', String(Math.max(1, Math.ceil(retryAfterMs / 1000))))
    const minutes = Math.max(1, Math.ceil(retryAfterMs / 60_000))
    return message(
      c,
      site,
      429,
      'Слишком много попыток',
      text ?? `Попробуйте ещё раз через ${minutes} мин`,
    )
  }
  const home = (c: Context, cookie?: string, path = HOME) => {
    if (cookie) c.header('Set-Cookie', cookie)
    c.header('Cache-Control', 'private, no-store')
    return c.redirect(path, 303)
  }
  /** Почему войти нельзя: нет почты или политики. Говорим сразу, а не после ввода адреса */
  async function closedReason(site: Site) {
    if (!mail.runtime.status().enabled || !(await policyUrlOf(db, site, siteUrl)))
      return 'Вход в кабинет временно недоступен. Попробуйте позже или свяжитесь с нами другим способом'
    return undefined
  }
  const closed = (c: Context, site: Site, reason: string) =>
    page(
      c,
      site,
      'Вход недоступен',
      messageBody({
        title: 'Вход недоступен',
        message: reason,
        link: { href: '/', label: 'На сайт' },
      }),
      503,
    )
  const answer = (c: Context, data: object, cookie?: string) => {
    if (cookie) c.header('Set-Cookie', cookie)
    c.header('Cache-Control', 'private, no-store')
    return c.json(data, 200)
  }
  const refuse = (c: Context, status: 400 | 401 | 403 | 429, text: string) =>
    c.json({ error: { code: 'passkey', message: text } }, status)
  /** После входа по коду: предложить ключ, если устройство умеет, ключа нет и не отказывались */
  async function afterLogin(c: Context, cookie: string, userId: string, able: boolean) {
    const later = (c.req.header('cookie') ?? '').includes(`${LATER_COOKIE}=1`)
    const cabinet: Cabinet = c.get('cabinet')
    const offer = able && !later && (await cabinet.passkeys(userId)).length === 0
    return home(c, cookie, offer ? `${HOME}/passkey` : HOME)
  }
  /** Первая форма заявки на опубликованных страницах: туда ведёт «Новая заявка» */
  async function formHref(siteId: string) {
    for (const { slug, content } of await sites.publishedPages(siteId)) {
      const form = visibleBlocks(content.blocks).find(({ type }) => type === 'form')
      if (form) return `${pagePath(slug)}#${form.id}`
    }
    return undefined
  }

  type Env = { Variables: { site: Site; cabinet: Cabinet; form: Record<string, string> } }
  const app = new Hono<Env>().use(async (c, next) => {
    const site = await enabledSite()
    if (!site || !cabinet) {
      return c.json({ error: { code: 'not_found', message: 'Не найдено' } }, 404)
    }
    c.set('site', site)
    c.set('cabinet', cabinet)
    if (c.req.method === 'GET' || c.req.method === 'HEAD') return next()
    if (c.req.header('origin') !== cabinet.origin) {
      return message(
        c,
        site,
        403,
        'Форма не отправлена',
        'Запрос пришёл не со страницы кабинета. Откройте кабинет и попробуйте ещё раз',
      )
    }
    return next()
  })
  app.use(
    bodyLimit({
      maxSize: 8192,
      onError: (c) => c.json({ error: { code: 'too_large', message: 'Слишком длинно' } }, 413),
    }),
  )
  app.use(async (c, next) => {
    const form: Record<string, string> = {}
    if (c.req.method === 'POST') {
      for (const [key, value] of new URLSearchParams(await c.req.text())) form[key] ??= value
    }
    c.set('form', form)
    return next()
  })
  const ip = (c: Context) => getIP(c.req.raw, {}) ?? 'no-trusted-ip'

  return app
    .get('/', async (c) => {
      const { site } = c.var
      const person = await c.var.cabinet.person(c.req.raw, site.id)
      if (!person) {
        const reason = await closedReason(site)
        return reason ? closed(c, site, reason) : page(c, site, 'Вход в кабинет', loginBody())
      }
      const { organization } = readStoredSettings(site.settings)
      const contacts = footerContacts(organization)
      const [requests, href] = await Promise.all([
        c.var.cabinet.requests(site.id, person),
        formHref(site.id),
      ])
      return page(
        c,
        site,
        'Мои заявки',
        requestsBody({
          name: person.name,
          requests,
          formHref: href,
          contacts: contactLinks(contacts, socialLinks(contacts.socials), telHref),
        }),
      )
    })
    .post('/code', async (c) => {
      const { site, form } = c.var
      const reason = await closedReason(site)
      if (reason) return closed(c, site, reason)
      const byIp = send.ip.take(ip(c))
      if (!byIp.allowed) return tooMany(c, site, byIp.retryAfterMs)
      const email = Email.safeParse(form.email ?? '').data
      if (!email) {
        const body = loginBody({
          email: form.email ?? '',
          error: 'Проверьте адрес: например, anna@example.ru',
        })
        return page(c, site, 'Вход в кабинет', body, 400)
      }
      const byEmail = send.email.take(mailboxKey(email))
      if (!byEmail.allowed) return tooMany(c, site, byEmail.retryAfterMs)
      const bySite = sendPerSite.take(site.id)
      if (!bySite.allowed) return tooMany(c, site, bySite.retryAfterMs)
      const now = new Date()
      const allowance = await loginCodeAllowance(db, {
        siteId: site.id,
        email,
        known: await c.var.cabinet.known(site.id, email),
        now,
      })
      if (!allowance.allowed) {
        // Не чаще раза в час: при рассылке строка на каждый отказ забила бы журнал
        if (allowance.reason === 'site' && now.getTime() - limitLoggedAt >= LIMIT_LOG_EVERY_MS) {
          limitLoggedAt = now.getTime()
          log(
            `[${now.toISOString()}] Личный кабинет: исчерпан суточный предел кодов входа ` +
              `(${allowance.limit.max} писем). Похоже на рассылку на чужие адреса`,
          )
        }
        return tooMany(
          c,
          site,
          allowance.retryAfterMs,
          allowance.reason === 'mailbox'
            ? 'На этот адрес за сутки ушло слишком много кодов. Попробуйте завтра'
            : 'Вход по почте на сегодня недоступен. Попробуйте завтра',
        )
      }
      await c.var.cabinet.requestCode(site, email)
      mail.wake()
      return page(c, site, 'Введите код', codeBody({ email }))
    })
    .post('/enter', async (c) => {
      const { site, form } = c.var
      const byIp = verify.ip.take(ip(c))
      if (!byIp.allowed) return tooMany(c, site, byIp.retryAfterMs)
      const email = Email.safeParse(form.email ?? '').data
      if (!email) return home(c)
      const byEmail = verify.email.take(mailboxKey(email))
      if (!byEmail.allowed) return tooMany(c, site, byEmail.retryAfterMs)
      const policyUrl = await policyUrlOf(db, site, siteUrl)
      if (!policyUrl) return home(c)
      const wrong = (error: string) => page(c, site, 'Введите код', codeBody({ email, error }), 400)
      const code = Code.safeParse(form.code ?? '').data
      if (!code) return wrong('В коде шесть цифр')
      const result = await c.var.cabinet.verifyCode(site, policyUrl, { email, code }, c.req.raw)
      if (result.status === 'invalid')
        return wrong('Код не подошёл или устарел. Проверьте его или запросите новый')
      if (result.status === 'ok')
        return afterLogin(c, result.cookie, result.id, form.passkey === '1')
      const { confirmation, name } = result
      return page(c, site, 'Последний шаг', registerBody({ email, confirmation, name, policyUrl }))
    })
    .post('/register', async (c) => {
      const { site, form } = c.var
      const byIp = register.ip.take(ip(c))
      if (!byIp.allowed) return tooMany(c, site, byIp.retryAfterMs)
      const email = Email.safeParse(form.email ?? '').data
      const confirmation = Confirmation.safeParse(form.confirmation ?? '').data
      const policyUrl = await policyUrlOf(db, site, siteUrl)
      if (!email || !confirmation || !policyUrl) return home(c)
      const byEmail = register.email.take(mailboxKey(email))
      if (!byEmail.allowed) return tooMany(c, site, byEmail.retryAfterMs)
      const name = PersonName.safeParse(form.name ?? '').data
      const consent = form.consent === '1'
      if (!name || !consent) {
        const errors = {
          name: name ? undefined : NAME_ERROR,
          consent: consent ? undefined : 'Без согласия кабинет не создать',
        }
        const body = registerBody({ email, confirmation, name: form.name ?? '', policyUrl, errors })
        return page(c, site, 'Последний шаг', body, 400)
      }
      const input = { email, confirmation, name }
      const result = await c.var.cabinet.register(site, policyUrl, input, c.req.raw)
      if (result.status === 'invalid')
        return message(
          c,
          site,
          400,
          'Время вышло',
          'Подтвердите почту ещё раз: запросите новый код',
        )
      return afterLogin(c, result.cookie, result.id, form.passkey === '1')
    })
    .get('/profile', async (c) => {
      const { site } = c.var
      const person = await c.var.cabinet.person(c.req.raw, site.id)
      if (!person) return home(c)
      const saved = c.req.query('saved') === '1'
      return page(
        c,
        site,
        'Профиль',
        profileBody({ ...person, passkeys: await c.var.cabinet.passkeys(person.id), saved }),
      )
    })
    .post('/name', async (c) => {
      const { site, form } = c.var
      const person = await c.var.cabinet.person(c.req.raw, site.id)
      if (!person) return home(c)
      const name = PersonName.safeParse(form.name ?? '').data
      if (!name) {
        const body = profileBody({
          email: person.email,
          name: form.name ?? '',
          passkeys: await c.var.cabinet.passkeys(person.id),
          error: NAME_ERROR,
        })
        return page(c, site, 'Профиль', body, 400)
      }
      await c.var.cabinet.rename(person.id, name)
      return home(c, undefined, `${HOME}/profile?saved=1`)
    })
    .get('/passkey.js', (c) =>
      c.body(passkeyScript, 200, {
        'Content-Type': 'text/javascript; charset=utf-8',
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-cache',
      }),
    )
    .get('/passkey', async (c) => {
      const person = await c.var.cabinet.person(c.req.raw, c.var.site.id)
      return person ? page(c, c.var.site, 'Вход без кода', passkeyOfferBody()) : home(c)
    })
    .post('/passkey/later', (c) => {
      const secure = c.var.cabinet.origin.startsWith('https:') ? '; Secure' : ''
      const cookie = `${LATER_COOKIE}=1; Path=${HOME}; Max-Age=31536000; HttpOnly; SameSite=Lax${secure}`
      return home(c, cookie)
    })
    .post('/passkey/login-options', async (c) => {
      if (!passkeyByIp.take(ip(c)).allowed) return refuse(c, 429, TOO_MANY)
      const { options, cookie } = await c.var.cabinet.passkeyLoginOptions()
      return answer(c, options, cookie)
    })
    .post('/passkey/login', async (c) => {
      if (!passkeyByIp.take(ip(c)).allowed) return refuse(c, 429, TOO_MANY)
      const credential = Credential.safeParse(c.var.form.credential ?? '').data
      const cookie =
        credential && (await c.var.cabinet.passkeyLogin(c.var.site.id, c.req.raw, credential))
      if (!cookie) return refuse(c, 401, 'Этот ключ не подошёл. Войдите по коду из письма')
      return answer(c, { ok: true }, cookie)
    })
    .post('/passkey/add-options', async (c) => {
      const { site, cabinet } = c.var
      const person = await cabinet.person(c.req.raw, site.id)
      if (!person) return refuse(c, 401, 'Вход закончился. Войдите в кабинет ещё раз')
      if (!passkeyByIp.take(ip(c)).allowed) return refuse(c, 429, TOO_MANY)
      if ((await cabinet.passkeys(person.id)).length >= PASSKEYS_MAX)
        return refuse(c, 403, 'Устройств уже много. Удалите ненужное и попробуйте снова')
      const result = await cabinet.passkeyAddOptions(c.req.raw, site.name)
      if (!result)
        return refuse(c, 403, 'Вы вошли давно. Выйдите, войдите по коду и добавьте устройство')
      return answer(c, result.options, result.cookie)
    })
    .post('/passkey/add', async (c) => {
      const { site, cabinet, form } = c.var
      const person = await cabinet.person(c.req.raw, site.id)
      if (!person) return refuse(c, 401, 'Вход закончился. Войдите в кабинет ещё раз')
      const credential = Credential.safeParse(form.credential ?? '').data
      const name = deviceName(c.req.header('user-agent'))
      if (!credential || !(await cabinet.passkeyAdd(c.req.raw, credential, name)))
        return refuse(c, 400, 'Не получилось включить. Попробуйте ещё раз')
      return answer(c, { ok: true })
    })
    .post('/passkey/remove', async (c) => {
      const person = await c.var.cabinet.person(c.req.raw, c.var.site.id)
      if (!person) return home(c)
      const id = PasskeyId.safeParse(c.var.form.id ?? '').data
      if (id) await c.var.cabinet.passkeyRemove(person.id, id)
      return home(c, undefined, `${HOME}/profile`)
    })
    .post('/logout', async (c) => home(c, await c.var.cabinet.signOut(c.req.raw)))
    .post('/logout-all', async (c) => {
      const person = await c.var.cabinet.person(c.req.raw, c.var.site.id)
      if (person) await c.var.cabinet.signOutEverywhere(person.id)
      return home(c, await c.var.cabinet.signOut(c.req.raw))
    })
    .get('/delete', async (c) => {
      const { site } = c.var
      const person = await c.var.cabinet.person(c.req.raw, site.id)
      if (!person) return home(c)
      const losses = await c.var.cabinet.losses(person.id)
      return page(c, site, 'Удаление аккаунта', deleteBody({ losses }))
    })
    .post('/delete', async (c) => {
      const { site } = c.var
      const person = await c.var.cabinet.person(c.req.raw, site.id)
      if (!person) return home(c)
      await c.var.cabinet.remove(site.id, person)
      const cookie = await c.var.cabinet.signOut(c.req.raw)
      if (cookie) c.header('Set-Cookie', cookie)
      const body = messageBody({
        title: 'Аккаунт удалён',
        message: 'Имени, почты и доступа в кабинет больше нет.',
        link: { href: '/', label: 'На сайт' },
      })
      return page(c, site, 'Аккаунт удалён', body)
    })
}
