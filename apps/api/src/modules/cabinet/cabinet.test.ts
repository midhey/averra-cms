import { CHECKED_VALUE, CONSENT_FIELD, PageContent, SESSION_FIELD } from '@averra/schema'
import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  leads,
  learnStudents,
  pages,
  sitePasskeys,
  siteSessions,
  sites,
  siteUsers,
} from '../../db/schema'
import { whileWaiting } from '../../db/testing/while-waiting'
import { memoryMailer } from '../../mail/memory-mailer'
import { createTestApiForTest, sendQueue, type TestApi, testOrigins } from '../../testing'
import { requestCodeLimits } from '../accounts/limits'
import { insertStudents } from '../learn/student-fixtures'
import { ACCOUNT_SLOT } from './pages'
import { PASSKEYS_MAX } from './service'
import { testDevice } from './test-device'

const email = 'anna@example.test'
const form = {
  id: 'lead',
  type: 'form',
  props: {
    title: 'Пробный урок',
    fields: [
      { name: 'name', label: 'Имя', type: 'text', required: true },
      { name: 'telegram', label: 'Ник в Telegram', type: 'text', required: false },
      { name: 'mail', label: 'Почта', type: 'email', required: false },
    ],
    submitLabel: 'Отправить',
    successText: 'Спасибо',
    consentText: 'Согласен',
    policyUrl: '/privacy',
  },
}

let api: TestApi
let mail: ReturnType<typeof memoryMailer>
let frame: string | undefined

const cabinet = (settings: Record<string, unknown> = { cabinet: { enabled: true } }) =>
  api.db.update(sites).set({ settings }).where(eq(sites.id, api.demoSiteId))
const get = (path = '', cookie = '') =>
  api.app.request(`/api/account${path}`, { headers: { cookie } })
const post = (
  path: string,
  data: Record<string, string> = {},
  cookie = '',
  origin: string = testOrigins.site,
) =>
  api.app.request(`/api/account${path}`, {
    method: 'POST',
    headers: { origin, cookie, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(data).toString(),
  })
async function codeFor(address = email) {
  const response = await post('/code', { email: address })
  expect(response.status).toBe(200)
  await sendQueue(api)
  const code = mail.sent.findLast(({ to }) => to === address)?.text.match(/^\d{6}$/m)?.[0]
  if (!code) throw new Error('Нет кода в письме')
  return code
}
const cookieOf = (response: Response) => response.headers.getSetCookie()[0]?.split(';')[0] ?? ''
async function confirm(address = email) {
  const page = await post('/enter', { email: address, code: await codeFor(address) })
  const confirmation = /name="confirmation" value="([\da-f]{64})"/.exec(await page.text())?.[1]
  if (!confirmation) throw new Error('Нет шага регистрации')
  return { email: address, confirmation, name: 'Анна', consent: '1' }
}
async function register(address = email) {
  const response = await post('/register', await confirm(address))
  expect(response.status).toBe(303)
  expect(response.headers.get('location')).toBe('/account')
  return cookieOf(response)
}
const submit = (fields: Record<string, string>, cookie = '', headers = {}) =>
  api.app.request(`/api/forms/${api.demoSiteId}/index/lead`, {
    method: 'POST',
    headers: { cookie, 'content-type': 'application/x-www-form-urlencoded', ...headers },
    body: new URLSearchParams({ ...fields, [CONSENT_FIELD]: CHECKED_VALUE }).toString(),
  })

beforeEach(async () => {
  mail = memoryMailer()
  frame = undefined
  api = await createTestApiForTest({
    mail,
    learnEnabled: true,
    accountFrame: async () => frame,
  })
  await api.publishPage('privacy')
  await cabinet()
})

describe('Личный кабинет сайта: вход', () => {
  it('выключен — страниц нет, а аккаунты людей остаются', async () => {
    const cookie = await register()
    await cabinet({})
    for (const path of ['', '/profile', '/delete'])
      expect((await get(path, cookie)).status).toBe(404)
    expect((await post('/code', { email })).status).toBe(404)
    expect(await api.db.select().from(siteUsers)).toHaveLength(1)
    await cabinet()
    expect(await (await get('', cookie)).text()).toContain('Анна, здравствуйте!')
  })

  it('код, согласие, вход: аккаунт появляется только после согласия', async () => {
    const step = await confirm()
    expect(await api.db.select().from(siteUsers)).toHaveLength(0)
    const refused = await post('/register', { ...step, name: ' ', consent: '' })
    expect(refused.status).toBe(400)
    const html = await refused.text()
    expect(html).toContain('Без согласия кабинет не создать')
    expect(html).toContain('Напишите имя')
    expect(html).not.toContain('checked')

    const done = await post('/register', step)
    expect(done.headers.getSetCookie()[0]).toMatch(
      /^__Host-averra_account=.*; Path=\/.*; HttpOnly; Secure; SameSite=Strict/,
    )
    expect(await api.db.select().from(siteUsers)).toMatchObject([
      {
        email,
        name: 'Анна',
        consentText: 'Даю согласие на обработку персональных данных по политике этого сайта',
        consentPolicyUrl: 'https://example.test/privacy',
      },
    ])
    // Подтверждение одноразовое
    expect((await post('/register', step)).status).toBe(400)

    // Во второй раз — сразу внутрь
    const again = await post('/enter', { email, code: await codeFor() })
    expect(again.status).toBe(303)
    expect((await get('/profile', cookieOf(again))).status).toBe(200)
  })

  it('неверный код и адрес — ошибка у поля, введённое сохраняется и экранируется', async () => {
    const wrong = await post('/code', { email: '"><b>x' })
    expect(wrong.status).toBe(400)
    const html = await wrong.text()
    expect(html).toContain('value="&quot;&gt;&lt;b&gt;x"')
    expect(html).toContain('aria-invalid="true"')
    const code = await codeFor()
    const miss = await post('/enter', { email, code: code === '000000' ? '000001' : '000000' })
    expect(miss.status).toBe(400)
    expect(await miss.text()).toContain('Код не подошёл')
    // Код с пробелом, как его удобно читать, подходит
    expect(
      (await post('/enter', { email, code: `${code.slice(0, 3)} ${code.slice(3)}` })).status,
    ).toBe(200)
  })

  it('чужая страница не отправит форму, лимит писем на ящик действует', async () => {
    expect((await post('/code', { email }, '', 'https://evil.test')).status).toBe(403)
    expect((await post('/code', { email }, '', testOrigins.admin)).status).toBe(403)
    for (let i = 0; i < requestCodeLimits.email; i++)
      expect((await post('/code', { email })).status).toBe(200)
    const limited = await post('/code', { email })
    expect(limited.status).toBe(429)
    expect(limited.headers.get('retry-after')).toBeTruthy()
  })

  it('нет политики — вход закрыт до ввода адреса', async () => {
    await api.db.delete(pages).where(eq(pages.slug, 'privacy'))
    expect((await get()).status).toBe(503)
    expect((await post('/code', { email })).status).toBe(503)
  })

  it('выход здесь и на всех устройствах', async () => {
    const first = await register()
    const second = cookieOf(await post('/enter', { email, code: await codeFor() }))
    const out = await post('/logout', {}, first)
    expect(out.headers.getSetCookie()[0]).toContain('Max-Age=0')
    expect((await get('/profile', first)).status).toBe(303)
    expect((await get('/profile', second)).status).toBe(200)
    await post('/logout-all', {}, second)
    expect((await get('/profile', second)).status).toBe(303)
    expect(await api.db.select().from(siteSessions)).toHaveLength(0)
  })
})

describe('Личный кабинет сайта: заявки и профиль', () => {
  beforeEach(async () => {
    const content = PageContent.parse({ blocks: [form] })
    await api.db
      .insert(pages)
      .values({
        siteId: api.demoSiteId,
        slug: 'index',
        title: 'Главная',
        draft: content,
        published: content,
        publishedTitle: 'Главная',
      })
      .onConflictDoUpdate({
        target: [pages.siteId, pages.slug],
        set: { draft: content, published: content, publishedTitle: 'Главная' },
      })
  })

  it('видны отправленные после входа и с той же почтой, чужие — нет', async () => {
    const cookie = await register()
    const empty = await (await get('', cookie)).text()
    expect(empty).toContain('Заявок пока нет')
    expect(empty).toContain('href="/#lead"')
    for (const [fields, session] of [
      [{ name: 'Своя', telegram: '@anna' }, cookie],
      [{ name: 'По почте', mail: 'Anna@Example.test' }, ''],
      [{ name: 'Чужая', mail: 'other@example.test' }, ''],
      [{ name: 'Аноним', telegram: '@x' }, ''],
    ] as const)
      expect((await submit(fields, session)).status).toBeLessThan(400)
    const html = await (await get('', cookie)).text()
    expect(html).toContain('@anna')
    expect(html).toContain('По почте')
    expect(html).not.toContain('Чужая')
    expect(html).not.toContain('Аноним')
    expect(html).toContain('Получена')
    await api.db.update(leads).set({ status: 'processed', processedAt: new Date() })
    const processed = await (await get('', cookie)).text()
    expect(processed).toContain('Обработана')
    expect(processed).not.toContain('Получена')
  })

  it('заявка в чужом аккаунте не видна и по совпавшей почте', async () => {
    const cookie = await register()
    const other = await register('other@example.test')
    await submit({ name: 'От другого', mail: email }, other)
    expect(await (await get('', cookie)).text()).not.toContain('От другого')
    expect(await (await get('', other)).text()).toContain('От другого')
  })

  it('вкладка со старым скриптом вход не передаёт: её заявка не достаётся тому, чья почта в форме', async () => {
    const cookie = await register()
    const script = { accept: 'application/json' }
    expect((await submit({ name: 'Старая вкладка', mail: email }, '', script)).status).toBe(200)
    const guest = { name: 'Гость из окна', mail: email, [SESSION_FIELD]: '1' }
    expect((await submit(guest, '', script)).status).toBe(200)
    const html = await (await get('', cookie)).text()
    expect(html).not.toContain('Старая вкладка')
    expect(html).toContain('Гость из окна')
    // У владельца сайта — обе
    expect(await api.db.select().from(leads)).toHaveLength(2)
  })

  it('заявка из удалённого аккаунта заявкой гостя не становится', async () => {
    const other = await register('other@example.test')
    await submit({ name: 'От другого', mail: email }, other)
    await post('/delete', {}, other)
    expect(await api.db.select().from(leads)).toMatchObject([{ accountId: null, guest: false }])
    expect(await (await get('', await register())).text()).not.toContain('От другого')
  })

  it('имя меняется и экранируется, пустое — ошибка', async () => {
    const cookie = await register()
    expect((await post('/name', { name: '' }, cookie)).status).toBe(400)
    const saved = await post('/name', { name: '<i>$&</i>' }, cookie)
    expect(saved.headers.get('location')).toBe('/account/profile?saved=1')
    frame = `<html><head><title>Рамка</title></head><body><header>Шапка</header>${ACCOUNT_SLOT}</body></html>`
    const page = await get('', cookie)
    const html = await page.text()
    expect(html).toContain('&lt;i&gt;$&amp;&lt;/i&gt;, здравствуйте!')
    expect(html).toContain('<header>Шапка</header>')
    expect(html).toContain('<title>Мои заявки — ')
    expect(page.headers.get('content-security-policy')).toContain("default-src 'none'")
    expect(page.headers.get('cache-control')).toBe('private, no-store')
  })

  it('удаление: человек уходит, заявка остаётся у владельца сайта', async () => {
    const cookie = await register()
    await submit({ name: 'Анна' }, cookie)
    expect(await (await get('/delete', cookie)).text()).not.toContain('Вместе с аккаунтом')
    const removed = await post('/delete', {}, cookie)
    expect(await removed.text()).toContain('Аккаунт удалён')
    expect(await api.db.select().from(siteUsers)).toHaveLength(0)
    expect(await api.db.select().from(leads)).toMatchObject([{ accountId: null }])
    expect((await get('/profile', cookie)).status).toBe(303)
  })
})

describe('Кабинет сайта и Learn — один человек', () => {
  it('ученик входит в кабинет после своего согласия, удаление предупреждает об учёбе', async () => {
    await insertStudents(api.db, [
      {
        siteId: api.demoSiteId,
        email,
        name: 'Аня из Learn',
        consentAt: new Date(),
        consentText: 'Согласие',
        consentPolicyUrl: '/privacy',
      },
    ])
    const page = await post('/enter', { email, code: await codeFor() })
    const html = await page.text()
    expect(html).toContain('Последний шаг')
    expect(html).toContain('value="Аня из Learn"')

    const cookie = await register()
    expect(await api.db.select().from(siteUsers)).toHaveLength(1)
    expect(await (await get('/delete', cookie)).text()).toContain('обучение: прогресс в курсах')
    await post('/delete', {}, cookie)
    expect(await api.db.select().from(learnStudents)).toHaveLength(0)
    expect(await api.db.select().from(siteUsers)).toHaveLength(0)
  })

  it('удаление ученика в админке не трогает кабинет сайта', async () => {
    const [student] = await insertStudents(api.db, [
      {
        siteId: api.demoSiteId,
        email,
        name: 'Анна',
        consentAt: new Date(),
        consentText: 'Согласие',
        consentPolicyUrl: '/privacy',
      },
    ])
    const cookie = await register()
    const owner = await api.loginAs('owner')
    const removed = await api.app.request(
      `/api/sites/${api.demoSiteId}/learn/students/${student?.id}`,
      { method: 'DELETE', headers: { ...owner.headers, origin: testOrigins.admin } },
    )
    expect(removed.status).toBeLessThan(300)
    expect(await api.db.select().from(learnStudents)).toHaveLength(0)
    expect((await get('/profile', cookie)).status).toBe(200)
  })

  it('удаление ученика, дождавшееся регистрации в кабинете, оставляет аккаунт и вход', async () => {
    const [student] = await insertStudents(api.db, [
      {
        siteId: api.demoSiteId,
        email,
        name: 'Анна',
        consentAt: new Date(),
        consentText: 'Согласие',
        consentPolicyUrl: '/privacy',
      },
    ])
    const owner = await api.loginAs('owner')
    const cookie = await register()
    // Согласие регистрация записывает под замком адреса: удаление увидит его, только дождавшись
    const [account] = await api.db.select().from(siteUsers)
    await api.db.update(siteUsers).set({ consentAt: null })
    const registration = whileWaiting(api.db, /pg_advisory_xact_lock/, (query) =>
      query('update site_users set consent_at = $1', [account?.consentAt]),
    )
    const removed = await api.app.request(
      `/api/sites/${api.demoSiteId}/learn/students/${student?.id}`,
      { method: 'DELETE', headers: { ...owner.headers, origin: testOrigins.admin } },
    )
    expect(removed.status).toBe(200)
    expect(registration.committed()).toBe(true)
    expect(await api.db.select().from(learnStudents)).toHaveLength(0)
    expect(await api.db.select().from(siteUsers)).toEqual([account])
    expect((await get('/profile', cookie)).status).toBe(200)
  })
})

describe('Кабинет сайта в админке', () => {
  it('список людей — владельцу и администратору сайта, редактору и токену закрыт', async () => {
    await register()
    // Ученик без согласия кабинета — человек аддона, в списке его нет
    await insertStudents(api.db, [
      {
        siteId: api.demoSiteId,
        email: 'student@example.test',
        name: 'Ученик',
        consentText: 'Согласен',
        consentPolicyUrl: '/privacy',
        consentAt: new Date(),
      },
    ])
    const read = (headers: Record<string, string>) =>
      api.app.request(`/api/sites/${api.demoSiteId}/cabinet`, { headers })
    for (const role of ['owner', 'client'] as const) {
      const response = await read((await api.loginAs(role)).headers)
      expect(response.status).toBe(200)
      expect(response.headers.get('cache-control')).toBe('no-store')
      expect(await response.json()).toMatchObject({
        mailReady: true,
        policyReady: true,
        total: 1,
        fresh: 1,
        people: [{ email, name: 'Анна', requests: 0 }],
      })
    }
    expect((await read((await api.loginAs('editor')).headers)).status).toBe(403)
    const { token } = await api.createToken()
    expect((await read({ authorization: `Bearer ${token}` })).status).toBe(403)
    expect((await read({})).status).toBe(401)
  })

  it('не включается, пока адрес /account занят страницей', async () => {
    await cabinet({})
    await api.publishPage('account')
    const { headers } = await api.loginAs('owner')
    const enable = () =>
      api.app.request(`/api/sites/${api.demoSiteId}/settings`, {
        method: 'PATCH',
        headers: { ...headers, 'content-type': 'application/json' },
        body: JSON.stringify({ cabinet: { enabled: true, headerLink: true } }),
      })
    const refused = await enable()
    expect(refused.status).toBe(409)
    expect(await refused.text()).toContain('Адрес /account занят')
    await api.db.delete(pages).where(eq(pages.slug, 'account'))
    expect((await enable()).status).toBe(200)
  })
})

describe('Вход по ключу устройства', () => {
  const origin = testOrigins.site
  const send = (credential: unknown) => ({ credential: JSON.stringify(credential) })
  const joined = (...cookies: string[]) => cookies.filter(Boolean).join('; ')
  async function ask(path: 'add-options' | 'login-options', cookie = '') {
    const response = await post(`/passkey/${path}`, {}, cookie)
    expect(response.status).toBe(200)
    const { challenge } = (await response.json()) as { challenge: string }
    return { options: { origin, challenge }, cookie: joined(cookie, cookieOf(response)) }
  }
  async function add(cookie: string, device = testDevice()) {
    const { options, cookie: cookies } = await ask('add-options', cookie)
    const response = await post('/passkey/add', send(device.create(options)), cookies)
    expect(response.status).toBe(200)
    return device
  }

  it('ключ добавляется, входит без кода и удаляется вместе с правом входа', async () => {
    const session = await register()
    const device = await add(session)
    const profile = await (await get('/profile', session)).text()
    expect(profile).toContain('Отпечаток или лицо · добавлен')

    const { options, cookie } = await ask('login-options')
    const challengeCookie = (await post('/passkey/login-options')).headers.get('set-cookie')
    expect(challengeCookie).toMatch(/^__Host-averra_account_passkey=/)
    expect(challengeCookie).toMatch(/; Secure/)
    expect(challengeCookie).toMatch(/; HttpOnly/)
    const entered = await post('/passkey/login', send(device.login(options)), cookie)
    expect(entered.status).toBe(200)
    expect(entered.headers.getSetCookie()).toHaveLength(1)
    expect(await (await get('', cookieOf(entered))).text()).toContain('Анна, здравствуйте!')

    const [key] = await api.db.select().from(sitePasskeys)
    await post('/passkey/remove', { id: key?.id ?? '' }, session)
    expect(await api.db.select().from(sitePasskeys)).toHaveLength(0)
    const again = await ask('login-options')
    const refused = await post('/passkey/login', send(device.login(again.options)), again.cookie)
    expect(refused.status).toBe(401)
    expect(refused.headers.getSetCookie()).toEqual([])
  })

  it('повтор, чужая страница, чужая подпись и вход без подтверждения человека не проходят', async () => {
    const device = await add(await register())
    const login = async (make: (options: { origin: string; challenge: string }) => unknown) => {
      const { options, cookie } = await ask('login-options')
      return (await post('/passkey/login', send(make(options)), cookie)).status
    }
    expect(
      await login((options) => device.login({ ...options, origin: 'https://evil.test' })),
    ).toBe(401)
    expect(await login((options) => device.login(options, { verified: false }))).toBe(401)
    expect(
      await login((options) => ({
        ...testDevice().login(options),
        id: device.id,
        rawId: device.id,
      })),
    ).toBe(401)
    expect(await login(() => 'мусор')).toBe(401)

    const { options, cookie } = await ask('login-options')
    const body = send(device.login(options))
    // Без cookie вопроса ответ не принять: он привязан к браузеру, который спрашивал
    expect((await post('/passkey/login', body)).status).toBe(401)
    expect((await post('/passkey/login', body, cookie)).status).toBe(200)
    expect((await post('/passkey/login', body, cookie)).status).toBe(401)
    const foreign = await post('/passkey/login-options', {}, '', 'https://evil.test')
    expect(foreign.status).toBe(403)
  })

  it('чужой ключ не удалить, без входа и сверх предела не добавить', async () => {
    const anna = await register()
    await add(anna)
    const boris = await register('boris@example.test')
    const [key] = await api.db.select().from(sitePasskeys)
    await post('/passkey/remove', { id: key?.id ?? '' }, boris)
    expect(await api.db.select().from(sitePasskeys)).toHaveLength(1)

    expect((await post('/passkey/add-options')).status).toBe(401)
    await api.db.insert(sitePasskeys).values(
      Array.from({ length: PASSKEYS_MAX - 1 }, (_, index) => ({
        userId: key?.userId ?? '',
        credentialID: `key-${index}`,
        publicKey: 'key',
        counter: 0,
        deviceType: 'singleDevice',
        backedUp: false,
      })),
    )
    expect((await post('/passkey/add-options', {}, anna)).status).toBe(403)
  })

  it('вошедший давно сначала входит заново', async () => {
    const session = await register()
    await api.db.update(siteSessions).set({ createdAt: new Date(Date.now() - 2 * 86_400_000) })
    const response = await post('/passkey/add-options', {}, session)
    expect(response.status).toBe(403)
    expect(await response.text()).toContain('Вы вошли давно')
  })

  it('предложение — после входа, если устройство умеет, ключа нет и не отказались', async () => {
    const enter = async (passkey: string, cookie = '') => {
      const code = await codeFor()
      return (await post('/enter', { email, code, passkey }, cookie)).headers.get('location')
    }
    const first = await post('/register', { ...(await confirm()), passkey: '1' })
    expect(first.headers.get('location')).toBe('/account/passkey')
    const session = cookieOf(first)
    expect(await (await get('/passkey', session)).text()).toContain('Входить без кода?')
    // Без JavaScript флага нет — и предложения тоже
    expect(await enter('')).toBe('/account')
    const later = await post('/passkey/later', {}, session)
    expect(later.headers.get('location')).toBe('/account')
    expect(await enter('1', cookieOf(later))).toBe('/account')
  })

  it('удаление аккаунта удаляет и ключи', async () => {
    const session = await register()
    await add(session)
    await post('/delete', {}, session)
    expect(await api.db.select().from(sitePasskeys)).toHaveLength(0)
  })

  it('CSP разрешает только скрипт ключа, кнопки скрыты до него', async () => {
    const page = await get()
    const csp = page.headers.get('content-security-policy')
    expect(csp).toContain(`script-src ${origin}/account/passkey.js;`)
    expect(csp).toContain(`connect-src ${origin}/account/passkey/;`)
    expect(await page.text()).toMatch(/data-passkey="login" data-next="\/account" hidden/)
    const script = await get('/passkey.js')
    expect(script.headers.get('content-type')).toContain('text/javascript')
    // Строка собрана из шаблона: проверяем, что это разбираемый JavaScript
    const code = await script.text()
    expect(() => new Function(code)).not.toThrow()
  })
})
