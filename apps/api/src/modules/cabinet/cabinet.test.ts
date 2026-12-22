import { CHECKED_VALUE, CONSENT_FIELD, PageContent } from '@averra/schema'
import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { leads, learnStudents, pages, siteSessions, sites, siteUsers } from '../../db/schema'
import { memoryMailer } from '../../mail/memory-mailer'
import { createTestApiForTest, sendQueue, type TestApi, testOrigins } from '../../testing'
import { requestCodeLimits } from '../accounts/limits'
import { insertStudents } from '../learn/student-fixtures'
import { ACCOUNT_SLOT } from './pages'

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
const submit = (fields: Record<string, string>, cookie = '') =>
  api.app.request(`/api/forms/${api.demoSiteId}/index/lead`, {
    method: 'POST',
    headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' },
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
