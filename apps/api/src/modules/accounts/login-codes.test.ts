import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { mailOutbox, sites } from '../../db/schema'
import { dailyMailLimits } from '../../mail/daily-limits'
import { mailboxKey } from '../../mail/mailbox-key'
import { memoryMailer } from '../../mail/memory-mailer'
import { createTestApiForTest, type TestApi, testOrigins } from '../../testing'
import { insertStudents } from '../learn/student-fixtures'
import { requestCodeSiteLimit } from './limits'

// Пределы кодов входа общие для кабинета сайта и Learn: одни и те же проверки — в обоих местах

const known = 'known@example.test'

/** Место входа: как оттуда просят код и каким письмом он уходит */
const places = [
  {
    name: 'кабинет сайта',
    template: 'account-login',
    request: (api: TestApi, email: string, ip: string) =>
      api.app.request('/api/account/code', {
        method: 'POST',
        headers: {
          origin: testOrigins.site,
          'x-forwarded-for': ip,
          'content-type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({ email }).toString(),
      }),
  },
  {
    name: 'Learn',
    template: 'learn-login',
    request: (api: TestApi, email: string, ip: string) =>
      api.app.request('/api/learn/app/auth/request', {
        method: 'POST',
        headers: {
          origin: testOrigins.learn,
          'x-forwarded-for': ip,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ email }),
      }),
  },
] as const

describe.each(places)('пределы кодов входа: $name', ({ template, request }) => {
  let api: TestApi
  let ipCount = 0
  /** Каждый запрос — со своего IP: здесь проверяются пределы сайта, а не адреса клиента */
  const ask = (email: string) => {
    ipCount += 1
    return request(api, email, `203.0.${Math.floor(ipCount / 250)}.${(ipCount % 250) + 1}`)
  }
  const askNew = async (count: number, prefix = 'new') => {
    for (let i = 0; i < count; i++) await ask(`${prefix}-${i}@example.test`)
  }
  const codesFor = async (email?: string) =>
    (await api.db.select().from(mailOutbox).where(eq(mailOutbox.template, template))).filter(
      ({ recipient, status }) =>
        status === 'pending' && (email === undefined || recipient === email),
    ).length
  /** Письма, которые уже ушли за сутки */
  const fillOutbox = (count: number, to = (i: number) => `sent-${i}@example.test`) =>
    api.db.insert(mailOutbox).values(
      Array.from({ length: count }, (_, i) => ({
        template,
        recipient: to(i),
        recipientKey: mailboxKey(to(i)),
        siteId: api.demoSiteId,
        status: 'failed' as const,
      })),
    )
  /** Ответ без самого адреса: в остальном он не должен зависеть от того, знаком ли адрес */
  const answer = async (email: string) => {
    const response = await ask(email)
    return {
      status: response.status,
      retryAfter: response.headers.get('retry-after'),
      body: (await response.text()).replaceAll(email, '<адрес>'),
    }
  }

  beforeEach(async () => {
    api = await createTestApiForTest({ learnEnabled: true, mail: memoryMailer() })
    await api.publishPage('privacy')
    await api.db
      .update(sites)
      .set({ settings: { cabinet: { enabled: true } } })
      .where(eq(sites.id, api.demoSiteId))
    await insertStudents(api.db, [
      {
        siteId: api.demoSiteId,
        email: known,
        name: 'Анна',
        consentAt: new Date(),
        consentText: 'Согласие',
        consentPolicyUrl: '/privacy',
      },
    ])
  })

  it('новые адреса занимают только часть часа, знакомому адресу место остаётся', async () => {
    await askNew(requestCodeSiteLimit.max)
    expect(await codesFor()).toBe(requestCodeSiteLimit.newAddresses)
    expect((await ask(known)).status).toBe(200)
    expect(await codesFor(known)).toBe(1)
  })

  it('отказ по суточному пределу не занимает часовое место', async () => {
    await fillOutbox(dailyMailLimits.loginCodesNewAddresses.max)
    await askNew(requestCodeSiteLimit.max)
    expect(await codesFor()).toBe(0)
    expect((await ask(known)).status).toBe(200)
    expect(await codesFor(known)).toBe(1)
  })

  it('часть новых адресов выбрана — ответ новому и знакомому адресу одинаков', async () => {
    const usual = await answer('usual@example.test')
    await fillOutbox(dailyMailLimits.loginCodesNewAddresses.max)
    const stranger = await answer('stranger@example.test')
    expect(stranger.status).toBe(200)
    expect(await answer(known)).toEqual(stranger)
    // О том, что код может не прийти, предупреждаем всех, иначе новый человек ждал бы его зря
    expect(stranger.body).not.toBe(usual.body)

    // Предел на ящик в это время тоже не отличает знакомый адрес: у нового он не растёт
    await fillOutbox(dailyMailLimits.loginCodesPerMailbox.max, () => known)
    expect(await answer(known)).toEqual(stranger)
    expect(await codesFor(known)).toBe(1)
  })

  it('весь предел выбран — отказ всем одинаков', async () => {
    await fillOutbox(dailyMailLimits.loginCodes.max)
    const stranger = await answer('stranger@example.test')
    expect(stranger.status).toBe(429)
    const familiar = await answer(known)
    expect({ ...familiar, retryAfter: null }).toEqual({ ...stranger, retryAfter: null })
    expect(await codesFor()).toBe(0)
  })

  it('одновременные запросы не перешагивают предел', async () => {
    await fillOutbox(dailyMailLimits.loginCodesNewAddresses.max - 1)
    await Promise.all(Array.from({ length: 8 }, (_, i) => ask(`parallel-${i}@example.test`)))
    expect(await codesFor()).toBe(1)
  })
})
