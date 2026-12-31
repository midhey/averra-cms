import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mailOutbox, sites } from '../../db/schema'
import { whileWaiting } from '../../db/testing/while-waiting'
import { dailyMailLimits } from '../../mail/daily-limits'
import { mailboxKey } from '../../mail/mailbox-key'
import { memoryMailer } from '../../mail/memory-mailer'
import { outboxRepo } from '../../mail/outbox'
import { processOutbox } from '../../mail/worker'
import { createTestApiForTest, type TestApi, testOrigins } from '../../testing'
import { insertStudents } from '../learn/student-fixtures'
import { requestCodeLimits, requestCodeSiteLimit } from './limits'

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
  const ask = (email: string, send: (typeof places)[number]['request'] = request) => {
    ipCount += 1
    return send(api, email, `203.0.${Math.floor(ipCount / 250)}.${(ipCount % 250) + 1}`)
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
  const answer = async (email: string, send = request) => {
    const response = await ask(email, send)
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

  afterEach(() => {
    vi.useRealTimers()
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
  })

  it('предел на ящик исчерпан, пока новым коды не уходили, — ответы одинаковы и потом', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const start = Date.now()
    const minutes = (count: number) => vi.setSystemTime(start + count * 60_000)
    const stranger = 'stranger@example.test'
    await askNew(requestCodeSiteLimit.newAddresses)

    const statuses: number[] = []
    for (const time of [0, 15, 30, 45]) {
      minutes(time)
      for (let i = 0; i < requestCodeLimits.email; i++) {
        const familiar = await answer(known)
        expect(await answer(stranger)).toEqual(familiar)
        statuses.push(familiar.status)
      }
    }
    const { max } = dailyMailLimits.loginCodesPerMailbox
    expect(statuses).toEqual([...Array(max).fill(200), ...Array(statuses.length - max).fill(429)])
    expect(await codesFor(stranger)).toBe(0)

    // Час прошёл, новым адресам коды снова уходят. Суточный счёт на ящик у мест входа общий
    minutes(61)
    expect((await ask('usual@example.test')).status).toBe(200)
    expect(await codesFor('usual@example.test')).toBe(1)
    for (const place of places) {
      const familiar = await answer(known, place.request)
      expect(familiar).toMatchObject({ status: 429, retryAfter: String(23 * 3600 - 60) })
      expect(await answer(stranger, place.request)).toEqual(familiar)
    }

    // Сутки с первых запросов: место освободилось обоим
    minutes(24 * 60 + 1)
    const familiar = await answer(known)
    expect(familiar.status).toBe(200)
    expect(await answer(stranger)).toEqual(familiar)
    expect(await codesFor(stranger)).toBe(1)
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

describe('пределы кодов входа: кабинет сайта и Learn вместе', () => {
  const [site, learn] = places
  let api: TestApi
  let ipCount = 0
  const ask = (place: (typeof places)[number], email: string) => {
    ipCount += 1
    return place.request(api, email, `198.51.100.${ipCount}`)
  }
  beforeEach(async () => {
    api = await createTestApiForTest({ learnEnabled: true, mail: memoryMailer() })
    await api.publishPage('privacy')
    await api.db
      .update(sites)
      .set({ settings: { cabinet: { enabled: true } } })
      .where(eq(sites.id, api.demoSiteId))
  })

  it('частые запросы на ящик считаются вместе: второе место входа не даёт второй порции', async () => {
    for (let i = 0; i < requestCodeLimits.email; i++)
      expect((await ask(i % 2 ? learn : site, known)).status).toBe(200)
    expect((await ask(site, known)).status).toBe(429)
    expect((await ask(learn, known)).status).toBe(429)
  })

  it('код из другого места гасит прежнее письмо: он у адреса один', async () => {
    expect((await ask(learn, known)).status).toBe(200)
    expect((await ask(site, known)).status).toBe(200)
    const mails = await api.db.select().from(mailOutbox).where(eq(mailOutbox.recipient, known))
    expect(mails.map(({ template, status, data }) => [template, status, data !== null])).toEqual(
      expect.arrayContaining([
        ['learn-login', 'failed', false],
        ['account-login', 'pending', true],
      ]),
    )
    expect(mails).toHaveLength(2)
  })

  it('письмо с прежним кодом, забранное в пачку, но ещё не отправленное, не уходит', async () => {
    expect((await ask(learn, known)).status).toBe(200)
    const repo = outboxRepo(api.db)
    const [old] = await repo.claimDue({ now: new Date(), limit: 10, maxAttempts: 3 })
    if (!old) throw new Error('письмо с кодом не поставлено в очередь')

    expect((await ask(site, known)).status).toBe(200)
    expect(await repo.startAttempt(old, new Date())).toBeUndefined()
  })

  it('начало отправки во время замены кода не оставляет старое письмо на повтор', async () => {
    expect((await ask(learn, known)).status).toBe(200)
    const repo = outboxRepo(api.db)
    const [old] = await repo.claimDue({ now: new Date(), limit: 1, maxAttempts: 3 })
    if (!old) throw new Error('Нет письма с прежним кодом')

    // PGlite держит одно соединение. Воспроизводим начало попытки с действующей
    // арендой сразу после первого изменения очереди при замене кода.
    const race = whileWaiting(api.db, /update "mail_outbox" set/i, (query) =>
      query(
        `update mail_outbox set attempts = attempts + 1, last_attempt_at = now(),
        locked_until = now() + interval '5 minutes'
        where id = $1 and claim_id = $2 and status = 'sending'`,
        [old.id, old.claimId],
      ),
    )
    expect((await ask(site, known)).status).toBe(200)
    expect(race.committed()).toBe(true)
    await repo.markFailedAttempt(
      { ...old, attempts: 1 },
      {
        now: new Date(),
        error: 'Временный отказ',
        permanent: false,
        maxAttempts: 3,
      },
    )
    const mailer = memoryMailer()
    const send = (offset: number) =>
      processOutbox({
        db: api.db,
        mailer,
        maxAttempts: 3,
        retentionDays: 30,
        now: () => new Date(Date.now() + offset),
        secretBox: api.secretBox,
      })
    expect((await send(0)).sent).toBe(1)
    expect((await send(65_000)).sent).toBe(0)
    expect(mailer.sent).toHaveLength(1)
    const [row] = await api.db.select().from(mailOutbox).where(eq(mailOutbox.id, old.id))
    expect(row).toMatchObject({ status: 'failed', data: null })
  })

  it('прежний код, чья отправка уже шла и не удалась, повторно не уходит', async () => {
    expect((await ask(learn, known)).status).toBe(200)
    const repo = outboxRepo(api.db)
    const [claimed] = await repo.claimDue({ now: new Date(), limit: 10, maxAttempts: 3 })
    const old = claimed && (await repo.startAttempt(claimed, new Date(Date.now() + 1)))
    if (!old) throw new Error('отправка письма с кодом не началась')

    expect((await ask(site, known)).status).toBe(200)
    await repo.markFailedAttempt(old, {
      now: new Date(),
      error: 'сбой',
      permanent: false,
      maxAttempts: 3,
    })
    const mailer = memoryMailer()
    await processOutbox({
      db: api.db,
      mailer,
      maxAttempts: 3,
      retentionDays: 30,
      now: () => new Date(Date.now() + 5 * 60_000),
      secretBox: api.secretBox,
    })
    const [mail] = await api.db.select().from(mailOutbox).where(eq(mailOutbox.id, old.id))
    expect(mail).toMatchObject({ status: 'failed', data: null })
  })

  it('одновременные запросы из двух мест не перешагивают предел', async () => {
    await api.db.insert(mailOutbox).values(
      Array.from({ length: dailyMailLimits.loginCodesNewAddresses.max - 1 }, (_, i) => ({
        template: 'learn-login',
        recipient: `sent-${i}@example.test`,
        recipientKey: mailboxKey(`sent-${i}@example.test`),
        siteId: api.demoSiteId,
        status: 'failed' as const,
      })),
    )
    await Promise.all(
      Array.from({ length: 8 }, (_, i) => ask(i % 2 ? learn : site, `both-${i}@example.test`)),
    )
    const queued = await api.db.select().from(mailOutbox).where(eq(mailOutbox.status, 'pending'))
    expect(queued).toHaveLength(1)
  })
})
