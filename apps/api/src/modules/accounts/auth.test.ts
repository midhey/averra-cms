import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { siteSessions, siteUsers } from '../../db/schema'
import { createTestApiForTest } from '../../testing'
import { createAccountAuth, deriveAccountSecret } from './auth'
import { dropCode } from './repo'

const email = 'visitor@example.test'

/** Два места входа на одном механизме: сайт и аддон на своём поддомене */
async function setup() {
  const api = await createTestApiForTest()
  const secret = await deriveAccountSecret('test-secret-test-secret-test-secret')
  const place = (origin: string, cookieName: string) =>
    createAccountAuth(api.db, { origin, cookieName, secure: true, secret, codeMinutes: 10 })
  return {
    api,
    site: place('https://example.test', 'site_session'),
    addon: place('https://addon.example.test', 'addon_session'),
  }
}
const guest = new Request('https://example.test')
const withCookie = (cookie: string) =>
  new Request('https://example.test', { headers: { cookie: cookie.split(';')[0] ?? '' } })

it('сайт и аддон узнают одного человека, а сессия каждого — в своей cookie', async () => {
  const { api, site, addon } = await setup()
  const siteId = api.demoSiteId
  const signIn = (place: typeof site, name?: string) =>
    api.db.transaction((tx) => place.signIn(tx, { siteId, email, name }, guest))
  const first = await signIn(site, 'Анна')
  const second = await signIn(addon, 'Другое имя')
  expect(second.user).toEqual({ ...first.user, email, name: 'Анна' })
  expect(await api.db.select().from(siteUsers)).toHaveLength(1)
  expect(await api.db.select().from(siteSessions)).toMatchObject([
    { userId: first.user.id, ipAddress: null },
    { userId: first.user.id, ipAddress: null },
  ])
  expect(first.cookie).toMatch(/^__Host-site_session=/)
  expect(second.cookie).toMatch(/^__Host-addon_session=/)

  expect(await site.session(withCookie(first.cookie), siteId)).toEqual(first.user)
  expect(await addon.session(withCookie(first.cookie), siteId)).toBeUndefined()
  // Сессия действует только на своём сайте
  expect(await site.session(withCookie(first.cookie), crypto.randomUUID())).toBeUndefined()

  // Выход в одном месте не выводит из другого
  await site.signOut(withCookie(first.cookie))
  expect(await site.session(withCookie(first.cookie), siteId)).toBeUndefined()
  expect(await addon.session(withCookie(second.cookie), siteId)).toEqual(first.user)
})

it('верный код действует, пока его не погасят, неверный тратит попытки', async () => {
  const { api, site } = await setup()
  const check = (code: string) => api.db.transaction((tx) => site.checkCode(tx, email, code))
  const issue = () => api.db.transaction((tx) => site.issueCode(tx, email))
  const wrongFor = (code: string) => (code === '000000' ? '000001' : '000000')

  const code = await issue()
  // Проверка сама никого не заводит: человека может ещё не быть
  expect(await check(code)).toBe(true)
  expect(await check(code)).toBe(true)
  expect(await api.db.select().from(siteUsers)).toHaveLength(0)
  await api.db.transaction((tx) => dropCode(tx, email))
  expect(await check(code)).toBe(false)

  const replaced = await issue()
  const fresh = await issue()
  if (replaced !== fresh) expect(await check(replaced)).toBe(false)
  for (let attempt = 0; attempt < 5; attempt++) expect(await check(wrongFor(fresh))).toBe(false)
  expect(await check(fresh)).toBe(false)
})

// Общий механизм не должен знать, кто им пользуется: иначе без Learn его не включить
it('модуль аккаунтов не зависит от аддонов', () => {
  const sources = readdirSync(import.meta.dirname).filter((file) => !file.includes('.test.'))
  for (const file of sources)
    expect(readFileSync(join(import.meta.dirname, file), 'utf8'), file).not.toMatch(
      /from '\.\.\/(?!\.\.)|\blearn[A-Z]\w*/,
    )
})
