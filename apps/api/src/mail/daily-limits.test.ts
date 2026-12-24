import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createDb, type Db } from '../db/client'
import { migrateDb } from '../db/migrate'
import { mailOutbox } from '../db/schema'
import {
  checkDailyMail,
  type DailyMailLimit,
  dailyMailLimits,
  dailyMailUsage,
} from './daily-limits'
import { enqueueMail } from './outbox'

// Суточные пределы писем на чужие адреса считаются по очереди писем: окно — последние сутки,
// предел на ящик видит один ящик за разными написаниями адреса, письма других шаблонов не в счёт

let db: Db
let close: () => Promise<void>

beforeAll(async () => {
  const created = createDb()
  db = created.db
  close = created.close
  await migrateDb(db)
})
afterAll(async () => {
  await close()
})
beforeEach(async () => {
  await db.delete(mailOutbox)
})

const T0 = new Date('2026-12-16T10:00:00.000Z')
const HOUR = 60 * 60 * 1000
const at = (ms: number) => new Date(T0.getTime() + ms)

const code = (to: string, now: Date) =>
  enqueueMail(db, { template: 'learn-login', data: { code: '123456', siteName: 'Курсы' }, to }, now)

describe('суточный предел писем', () => {
  const limit: DailyMailLimit = { templates: ['learn-login'], max: 2 }

  it('до предела можно, на пределе — нет; место освобождается через сутки после старого письма', async () => {
    expect(await checkDailyMail(db, limit, { now: T0 })).toEqual({ allowed: true })
    await code('a@example.ru', T0)
    await code('b@example.ru', at(HOUR))
    // Письмо другого шаблона в счёт не идёт
    await enqueueMail(
      db,
      { template: 'mail-test', data: { sentAt: T0.toISOString(), provider: 'тест' }, to: 'c@x.ru' },
      at(HOUR),
    )
    expect(await checkDailyMail(db, limit, { now: at(2 * HOUR) })).toEqual({
      allowed: false,
      retryAfterMs: 22 * HOUR,
    })
    // Через сутки после первого письма оно выходит из окна
    expect(await checkDailyMail(db, limit, { now: at(24 * HOUR + 1) })).toEqual({ allowed: true })
  })

  it('предел на ящик: один ящик за разными написаниями, чужой ящик не мешает', async () => {
    const perMailbox: DailyMailLimit = { templates: ['learn-login'], max: 2, perMailbox: true }
    await code('Vasya+1@Gmail.com', T0)
    await code('v.a.s.y.a@googlemail.com', T0)
    await code('other@example.ru', T0)
    const now = at(HOUR)
    expect(await checkDailyMail(db, perMailbox, { now, recipient: 'vasya@gmail.com' })).toEqual({
      allowed: false,
      retryAfterMs: 23 * HOUR,
    })
    expect(await checkDailyMail(db, perMailbox, { now, recipient: 'new@example.ru' })).toEqual({
      allowed: true,
    })
  })

  it('запросы без письма занимают место наравне с письмами', async () => {
    await code('a@example.ru', at(HOUR))
    const now = at(2 * HOUR)
    expect(await checkDailyMail(db, limit, { now })).toEqual({ allowed: true })
    // Место освободит то, что старше, — здесь запрос, а не письмо
    const unsent = { count: 1, oldest: T0 }
    expect(await checkDailyMail(db, limit, { now, unsent })).toEqual({
      allowed: false,
      retryAfterMs: 22 * HOUR,
    })
  })

  it('погашенные письма (status failed) тоже в счёте: новый код не обнуляет предел', async () => {
    const { id } = await code('a@example.ru', T0)
    await code('a@example.ru', T0)
    await db.update(mailOutbox).set({ status: 'failed', data: null }).where(eq(mailOutbox.id, id))
    expect((await checkDailyMail(db, limit, { now: at(HOUR) })).allowed).toBe(false)
  })

  it('счёт за сутки — для предупреждения до потолка: сколько и когда самое старое', async () => {
    expect(await dailyMailUsage(db, limit, { now: T0 })).toEqual({ count: 0, oldest: undefined })
    await code('a@example.ru', at(-25 * HOUR))
    await code('b@example.ru', T0)
    await code('c@example.ru', at(HOUR))
    expect(await dailyMailUsage(db, limit, { now: at(2 * HOUR) })).toEqual({ count: 2, oldest: T0 })
  })

  it('коды новым адресам упираются раньше общего предела: остаётся запас ученикам', () => {
    const { loginCodes, loginCodesNewAddresses } = dailyMailLimits
    expect(loginCodesNewAddresses.templates).toEqual(loginCodes.templates)
    expect(loginCodesNewAddresses.max).toBeLessThan(loginCodes.max)
  })
})
