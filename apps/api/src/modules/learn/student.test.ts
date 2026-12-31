import {
  defaultTheme,
  LearnCabinetAccess,
  type LearnCodeConfirmation,
  LearnCourse,
  LearnRegistrationRequired,
  LearnStudentProfile,
  LearnSyncBatch,
  learnRegistrationConsent,
  Uuid,
} from '@averra/schema'
import { eq, getTableColumns, sql } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { DEV_AUTH_SECRET } from '../../config'
import {
  learnAccess,
  learnAttempts,
  learnInvitations,
  learnLessons,
  learnModuleAccess,
  learnStats,
  learnStudents,
  learnSyncBatches,
  learnVocab,
  mailOutbox,
  siteSessions,
  sites,
  siteUsers,
  siteVerifications,
} from '../../db/schema'
import { dailyMailLimits } from '../../mail/daily-limits'
import { mailboxKey } from '../../mail/mailbox-key'
import { memoryMailer } from '../../mail/memory-mailer'
import { createTestApiForTest, sendQueue, type TestApi, testOrigins } from '../../testing'
import { createAccountAuth, deriveAccountSecret } from '../accounts/auth'
import { INVITES_PER_ADDRESS, INVITES_PER_INVITER } from '../invitations/routes'
import { sitesRepo } from '../sites/repo'
import { importLearnCourses } from './import'

/** Ответ /me/state в проверках: снимок ученика, поля — как их читают тесты */
type StudentStateBody = {
  snapshot: {
    state: {
      courses: Record<string, { lessons: Record<string, unknown> }>
      vocab: Record<string, unknown>
    }
  }
}

import { requestCodeLimits, verifyCodeLimits } from '../accounts/limits'
import {
  learnAttemptLimits,
  learnProgressRepo,
  learnStatsLimits,
  learnSyncReceipts,
  learnVocabLimits,
} from './progress-repo'
import { learnExportLimit, learnStateLimit } from './student-routes'

const root = '/api/learn/app'
const course = LearnCourse.parse({
  slug: 'english',
  content: {
    title: 'Английский',
    description: '',
    modules: [{ id: 'a1', title: 'A1', description: '', level: 'A1' }],
  },
  units: [
    {
      id: 'early',
      access: 'free',
      content: { title: 'Начало', description: '' },
      lessons: [
        { id: 'first', content: { title: 'Знакомство', blocks: [] } },
        { id: 'second', access: 'locked', content: { title: 'Диалог', blocks: [] } },
      ],
    },
    {
      id: 'advanced',
      content: { title: 'Продолжение', description: '', moduleId: 'a1' },
      lessons: [
        {
          id: 'third',
          content: {
            title: 'Разбор',
            topic: 'Разговорная практика',
            blocks: [
              { id: 'rule', type: 'theory', props: { text: 'Материал по выдаче' } },
              {
                id: 'choice',
                type: 'exercise',
                props: {
                  id: 'choice',
                  type: 'choice',
                  prompt: 'I ___ ready.',
                  options: ['am', 'is'],
                  answer: 0,
                  topic: 'to be',
                },
              },
            ],
          },
        },
      ],
    },
  ],
})

describe('Вход и данные ученика', () => {
  let api: TestApi
  let mail: ReturnType<typeof memoryMailer>
  const email = 'student@example.test'
  const other = 'another@example.test'
  beforeEach(async () => {
    mail = memoryMailer()
    api = await createTestApiForTest({ learnEnabled: true, mail })
    // Без опубликованной политики регистрация не принимает согласие: его не на что дать
    await api.publishPage('privacy')
  })

  const request = (
    path: string,
    method = 'GET',
    data?: unknown,
    cookie?: string,
    origin: string = testOrigins.learn,
  ) =>
    api.app.request(`${root}${path}`, {
      method,
      headers: {
        origin,
        ...(cookie && { cookie }),
        ...(data !== undefined && { 'content-type': 'application/json' }),
      },
      body: data === undefined ? undefined : JSON.stringify(data),
    })

  async function codeFor(address: string) {
    const result = await request('/auth/request', 'POST', { email: address })
    expect(result.status).toBe(200)
    await sendQueue(api)
    const code = mail.sent.findLast((letter) => letter.to === address)?.text.match(/^\d{6}$/m)?.[0]
    if (!code) throw new Error('Нет кода в письме')
    return code
  }

  async function login(address = email) {
    const code = await codeFor(address)
    const response = await request('/auth/verify', 'POST', { email: address, code, consent: true })
    expect(response.status, JSON.stringify(await response.clone().json())).toBe(200)
    const cookies = response.headers.getSetCookie()
    expect(cookies).toHaveLength(1)
    expect(cookies[0]).toMatch(/^__Host-averra_learn_session=/)
    expect(cookies[0]).toMatch(/; Secure/)
    expect(cookies[0]).toMatch(/; Path=\//)
    expect(cookies[0]).not.toMatch(/Domain=/i)
    const profile = LearnStudentProfile.parse(await response.json())
    return { id: profile.id, cookie: cookies[0]?.split(';')[0] ?? '' }
  }

  const verify = (json: LearnCodeConfirmation) => request('/auth/verify', 'POST', json)

  async function confirmEmail(
    address: string,
    intent: LearnCodeConfirmation['intent'] = 'register',
  ) {
    const code = await codeFor(address)
    const response = await verify({ email: address, code, intent })
    expect(response.status).toBe(200)
    expect(response.headers.get('Cache-Control')).toBe('private, no-store')
    expect(response.headers.getSetCookie()).toHaveLength(0)
    const registration = LearnRegistrationRequired.parse(await response.json())
    return {
      code,
      registration,
      input: { email: address, intent, confirmation: registration.confirmation, consent: true },
    }
  }

  it.each(['без аккаунта', 'с аккаунтом кабинета сайта'])(
    'после кода находит учёбу, записанную прежней версией, %s',
    async (state) => {
      await importLearnCourses(api.db, api.demoSiteId, [course])
      // Так записывала ученика версия до общих аккаунтов: почта в learn_students, связи нет
      const consentAt = new Date('2026-05-01T10:00:00.000Z')
      const previous = async (address: string) => {
        const [row] = await api.db
          .insert(learnStudents)
          .values({
            siteId: api.demoSiteId,
            legacyEmail: address,
            legacyName: 'Анна',
            legacyEmailVerified: true,
            consentAt,
            consentText: 'Прежнее согласие',
            consentPolicyUrl: 'https://example.test/privacy',
          })
          .returning({ id: learnStudents.id })
        if (!row) throw new Error('Ученик не записан')
        return row.id
      }
      const id = await previous(email)
      const stranger = await previous(other)
      const [third] = await api.db
        .select({ id: learnLessons.id, courseId: learnLessons.courseId })
        .from(learnLessons)
        .where(eq(learnLessons.key, 'third'))
      if (!third) throw new Error('Нет урока third')
      await api.db.insert(learnAccess).values({
        studentId: id,
        courseId: third.courseId,
        lessonId: null,
        source: 'payment',
      })
      if (state === 'с аккаунтом кабинета сайта')
        await api.db
          .insert(siteUsers)
          .values({ siteId: api.demoSiteId, email, name: 'Анна', emailVerified: true })

      // Пока почта не подтверждена кодом, запись ничья
      const code = await codeFor(email)
      const wrong = code === '000000' ? '111111' : '000000'
      expect((await verify({ email, code: wrong, intent: 'login' })).status).toBe(400)
      const links = async () =>
        Object.fromEntries(
          (await api.db.select().from(learnStudents)).map((row) => [row.id, row.userId]),
        )
      expect(await links()).toEqual({ [id]: null, [stranger]: null })

      const response = await verify({ email, code, intent: 'login' })
      expect(response.status).toBe(200)
      // Согласие он уже давал: вход сразу, без регистрации
      expect(LearnStudentProfile.parse(await response.json())).toEqual({ id, email, name: 'Анна' })
      const cookie = response.headers.getSetCookie()[0]?.split(';')[0]
      expect(
        (await request('/courses/english/lessons/third', 'GET', undefined, cookie)).status,
      ).toBe(200)
      const [user] = await api.db.select().from(siteUsers).where(eq(siteUsers.email, email))
      expect(await links()).toEqual({ [id]: user?.id, [stranger]: null })
      const [row] = await api.db.select().from(learnStudents).where(eq(learnStudents.id, id))
      expect(row).toMatchObject({ consentAt, consentText: 'Прежнее согласие' })
      expect((await login()).id).toBe(id)
    },
  )

  it.each(['login', 'register'] as const)(
    'регистрирует новый адрес после кода со сценарием %s',
    async (intent) => {
      const { code, input, registration } = await confirmEmail(email, intent)
      expect(registration.policyUrl).toBe('https://example.test/privacy')
      expect(registration.name).toBeUndefined()
      expect(await api.db.select().from(learnStudents)).toHaveLength(0)
      expect(await api.db.select().from(siteSessions)).toHaveLength(0)
      const [proof] = await api.db.select().from(siteVerifications)
      expect(proof?.identifier).toMatch(/^learn-register#/u)
      expect(proof?.value).toMatch(/^learn-confirmation#[\w-]{43}$/u)
      expect(proof?.value).not.toContain(input.confirmation)
      expect((await verify({ email, code, intent })).status).toBe(400)
      expect((await request('/auth/verify', 'POST', { email, code, consent: true })).status).toBe(
        400,
      )

      const noConsent = await request('/auth/register', 'POST', { ...input, consent: false })
      expect(noConsent.status).toBe(400)
      expect(await noConsent.json()).toMatchObject({ error: { issues: [{ path: 'consent' }] } })
      const payload = { ...input, ...(intent === 'login' && { name: 'Анна' }) }
      const results = await Promise.all([
        request('/auth/register', 'POST', payload),
        request('/auth/register', 'POST', payload),
      ])
      const [success, replay] = results.sort((a, b) => a.status - b.status)
      expect(success?.status).toBe(200)
      expect(replay?.status).toBe(400)
      expect(replay?.headers.getSetCookie()).toHaveLength(0)
      const cookie = success?.headers.getSetCookie()[0]
      expect(cookie).toMatch(
        /^__Host-averra_learn_session=.*; Path=\/.*; HttpOnly; Secure; SameSite=Strict/,
      )
      expect(cookie).not.toMatch(/Domain=/i)
      expect(success?.headers.get('X-Averra-Learn-Session')).toBe(cookie)
      expect(success?.headers.get('Cache-Control')).toBe('private, no-store')
      const profile = LearnStudentProfile.parse(await success?.json())
      expect(profile).toMatchObject({ email, name: intent === 'login' ? 'Анна' : '' })
      expect((await request('/me/state', 'GET', undefined, cookie?.split(';')[0])).status).toBe(200)
      expect(await api.db.select().from(learnStudents)).toMatchObject([
        {
          id: profile.id,
          consentPolicyUrl: registration.policyUrl,
          consentText: learnRegistrationConsent.join(''),
        },
      ])
      expect(await api.db.select().from(siteUsers)).toMatchObject([
        { siteId: api.demoSiteId, email, emailVerified: true, name: profile.name },
      ])
      // IP ученика в сессию не пишется: без хука Better Auth положил бы туда IP или пустую строку
      expect(await api.db.select().from(siteSessions)).toMatchObject([{ ipAddress: null }])
      expect(await api.db.select().from(siteVerifications)).toHaveLength(0)
    },
  )

  it('после кода входит в существующий аккаунт из обоих сценариев', async () => {
    const { id } = await login()
    const row = () =>
      api.db
        .select({ ...getTableColumns(learnStudents), name: siteUsers.name })
        .from(learnStudents)
        .innerJoin(siteUsers, eq(siteUsers.id, learnStudents.userId))
        .where(eq(learnStudents.id, id))
    const [before] = await row()
    for (const intent of ['login', 'register'] as const) {
      const code = await codeFor(email)
      const wrong = code === '000000' ? '000001' : '000000'
      const invalid = await verify({ email, code: wrong, intent })
      expect(invalid.status).toBe(400)
      expect(await invalid.json()).toMatchObject({ error: { issues: [{ path: 'code' }] } })
      expect(invalid.headers.getSetCookie()).toHaveLength(0)
      const response = await verify({ email, code, intent })
      expect(response.status).toBe(200)
      expect(await response.json()).toEqual({ id, email, name: before?.name })
      expect(response.headers.getSetCookie()).toHaveLength(1)
    }
    const [after] = await row()
    expect(after).toMatchObject({
      name: before?.name,
      consentAt: before?.consentAt,
      consentText: before?.consentText,
      consentPolicyUrl: before?.consentPolicyUrl,
    })
  })

  it('аккаунт сайта без Learn: свой код подходит, но учеником делает только согласие', async () => {
    const [account] = await api.db
      .insert(siteUsers)
      .values({ siteId: api.demoSiteId, email, name: 'Анна', emailVerified: true })
      .returning()
    // Сразу после кода — не вход, а запрос согласия Learn: сессии и записи ученика ещё нет
    const { input } = await confirmEmail(email, 'login')
    expect(await api.db.select().from(siteSessions)).toHaveLength(0)
    expect(await api.db.select().from(learnStudents)).toHaveLength(0)

    const response = await request('/auth/register', 'POST', input)
    expect(response.status).toBe(200)
    const profile = LearnStudentProfile.parse(await response.json())
    expect(profile).toMatchObject({ email, name: 'Анна' })
    // Человек тот же, второй аккаунт не появился, запись ученика ссылается на него
    expect(await api.db.select().from(siteUsers)).toHaveLength(1)
    expect(await api.db.select().from(learnStudents)).toMatchObject([
      { id: profile.id, userId: account?.id, consentText: learnRegistrationConsent.join('') },
    ])
  })

  it('сессия аккаунта без записи ученика для Learn — гость', async () => {
    const { id, cookie } = await login()
    await api.db.delete(learnStudents).where(eq(learnStudents.id, id))
    expect(await api.db.select().from(siteSessions)).toHaveLength(1)
    expect((await request('/me/state', 'GET', undefined, cookie)).status).toBe(401)
  })

  it('привязывает подтверждение к сайту, адресу, сценарию и политике', async () => {
    const { input } = await confirmEmail(email)
    const complete = (json: unknown = input, origin?: string) =>
      request('/auth/register', 'POST', json, undefined, origin)
    expect((await complete(input, testOrigins.admin)).status).toBe(403)
    expect((await complete({ ...input, email: other })).status).toBe(400)
    expect((await complete({ ...input, intent: 'login' })).status).toBe(400)

    const secondSite = await sitesRepo(api.db).createSite('Другой сайт', defaultTheme)
    // Политика есть и у другого сайта: подтверждение отклоняется из-за сайта, а не из-за неё
    await api.publishPage('privacy', secondSite.id)
    await api.db
      .update(sites)
      .set({ createdAt: new Date('2000-01-01') })
      .where(eq(sites.id, secondSite.id))
    expect((await complete()).status).toBe(400)
    await api.db.delete(sites).where(eq(sites.id, secondSite.id))

    await api.db
      .update(sites)
      .set({ settings: { cookies: { policyPage: 'data-policy' } } })
      .where(eq(sites.id, api.demoSiteId))
    // Выбранная политика ещё не опубликована: согласие с ней дать нельзя
    expect((await complete()).status).toBe(503)
    await api.publishPage('data-policy')
    expect((await complete()).status).toBe(400)
    await api.db.update(sites).set({ settings: {} }).where(eq(sites.id, api.demoSiteId))
    expect(await api.db.select().from(learnStudents)).toHaveLength(0)
    expect((await complete()).status).toBe(200)
  })

  it('отклоняет истёкшее и заменённое подтверждения и принимает новый код', async () => {
    const expired = await confirmEmail(email)
    await api.db.update(siteVerifications).set({ expiresAt: new Date('2000-01-01') })
    const result = await request('/auth/register', 'POST', expired.input)
    expect(result.status).toBe(400)
    expect(await result.json()).toMatchObject({ error: { issues: [{ path: 'confirmation' }] } })
    const replaced = await confirmEmail(email)
    const fresh = await confirmEmail(email)
    expect((await request('/auth/register', 'POST', replaced.input)).status).toBe(400)
    expect(await api.db.select().from(learnStudents)).toHaveLength(0)
    expect((await request('/auth/register', 'POST', fresh.input)).status).toBe(200)
  })

  it('ограничивает завершение регистрации по почтовому ящику и IP', async () => {
    const complete = (address: string) =>
      request('/auth/register', 'POST', {
        email: address,
        intent: 'register',
        confirmation: '0'.repeat(64),
        consent: true,
      })
    for (let i = 0; i < verifyCodeLimits.email; i++)
      expect((await complete(`student+${i}@example.test`)).status).toBe(400)
    const mailbox = await complete(email)
    expect(mailbox.status).toBe(429)
    expect(Number(mailbox.headers.get('Retry-After'))).toBeGreaterThan(0)
    for (let i = verifyCodeLimits.email + 1; i < verifyCodeLimits.ip; i++)
      expect((await complete(`other-${i}@example.test`)).status).toBe(400)
    expect((await complete(other)).status).toBe(429)
  })

  it('регистрирует после проверки кода и согласия, не выдаёт существование аккаунта', async () => {
    const code = await codeFor(email)
    expect(await api.db.select().from(learnStudents)).toHaveLength(0)
    const consent = await request('/auth/verify', 'POST', { email, code })
    expect(consent.status).toBe(400)
    expect(await consent.json()).toMatchObject({ error: { issues: [{ path: 'consent' }] } })
    const loggedIn = await request('/auth/verify', 'POST', {
      email,
      code,
      name: 'Анна',
      consent: true,
    })
    expect(loggedIn.status).toBe(200)
    expect(await loggedIn.json()).toMatchObject({ email, name: 'Анна' })
    expect(await api.db.select().from(learnStudents)).toMatchObject([
      { consentPolicyUrl: 'https://example.test/privacy', consentAt: expect.any(Date) },
    ])
    expect((await request('/auth/verify', 'POST', { email, code, consent: true })).status).toBe(400)

    const known = await request('/auth/request', 'POST', { email })
    const unknown = await request('/auth/request', 'POST', { email: other })
    expect(known.status).toBe(unknown.status)
    expect(await known.json()).toEqual(await unknown.json())
    expect(
      (await api.db.select().from(mailOutbox)).filter(({ status }) => status === 'pending'),
    ).toHaveLength(2)
  })

  it('ограничивает отправку и проверку, отклоняет просроченный код и чужой Origin', async () => {
    expect(
      (await request('/auth/request', 'POST', { email }, undefined, testOrigins.admin)).status,
    ).toBe(403)
    const code = await codeFor(email)
    await api.db.update(siteVerifications).set({ expiresAt: new Date('2000-01-01') })
    expect((await request('/auth/verify', 'POST', { email, code, consent: true })).status).toBe(400)
    for (let i = 1; i < requestCodeLimits.email; i++) {
      expect((await request('/auth/request', 'POST', { email })).status).toBe(200)
    }
    const limited = await request('/auth/request', 'POST', { email })
    expect(limited.status).toBe(429)
    expect(Number(limited.headers.get('Retry-After'))).toBeGreaterThan(0)
    const valid = await codeFor(other)
    const wrong = valid === '000000' ? '000001' : '000000'
    for (let i = 0; i < 5; i++) await request('/auth/verify', 'POST', { email: other, code: wrong })
    expect(
      (await request('/auth/verify', 'POST', { email: other, code: valid, consent: true })).status,
    ).toBe(400)
    for (let i = 6; i < verifyCodeLimits.email; i++) {
      expect((await request('/auth/verify', 'POST', { email: other, code: wrong })).status).toBe(
        400,
      )
    }
    expect((await request('/auth/verify', 'POST', { email: other, code: wrong })).status).toBe(429)
    for (let i = requestCodeLimits.email + 2; i < requestCodeLimits.ip; i++) {
      expect(
        (await request('/auth/request', 'POST', { email: `new-${i}@example.test` })).status,
      ).toBe(200)
    }
    expect((await request('/auth/request', 'POST', { email: 'send-ip@example.test' })).status).toBe(
      429,
    )
    for (let i = verifyCodeLimits.email + 2; i < verifyCodeLimits.ip; i++) {
      expect(
        (await request('/auth/verify', 'POST', { email: `new-${i}@example.test`, code: wrong }))
          .status,
      ).toBe(400)
    }
    expect(
      (await request('/auth/verify', 'POST', { email: 'verify-ip@example.test', code: wrong }))
        .status,
    ).toBe(429)
  })

  /** Письма, которые уже ушли с почты сайта за сутки: по ним считаются суточные пределы */
  const fillOutbox = (
    template: string,
    count: number,
    to = (i: number) => `sent-${i}@example.test`,
  ) =>
    api.db.insert(mailOutbox).values(
      Array.from({ length: count }, (_, i) => ({
        template,
        recipient: to(i),
        recipientKey: mailboxKey(to(i)),
        siteId: api.demoSiteId,
        status: 'failed' as const,
      })),
    )

  it('суточные пределы кодов — по очереди писем: на ящик и на весь сайт, с записью в журнал', async () => {
    // Свой API с журналом: предел сайта пишет туда строку, чтобы студия заметила
    await api.close()
    const logged: string[] = []
    api = await createTestApiForTest({ learnEnabled: true, mail, log: (line) => logged.push(line) })

    // Счёт в базе, а не в памяти: коды, ушедшие до перезапуска API, тоже в нём
    await fillOutbox('learn-login', dailyMailLimits.loginCodesPerMailbox.max, () => email)
    const mailbox = await request('/auth/request', 'POST', { email })
    expect(mailbox.status).toBe(429)
    expect(Number(mailbox.headers.get('Retry-After'))).toBeGreaterThan(0)
    expect(await mailbox.json()).toMatchObject({
      error: { code: 'rate_limited', message: expect.stringContaining('На этот адрес') },
    })
    expect((await request('/auth/request', 'POST', { email: other })).status).toBe(200)

    await fillOutbox('learn-login', dailyMailLimits.loginCodes.max)
    const site = await request('/auth/request', 'POST', { email: 'third@example.test' })
    expect(site.status).toBe(429)
    expect(await site.json()).toMatchObject({
      error: { code: 'rate_limited', message: expect.stringContaining('временно недоступен') },
    })
    expect(await request('/auth/request', 'POST', { email: 'fourth@example.test' })).toMatchObject({
      status: 429,
    })
    // Строка в журнале — одна, а не на каждый отказ
    expect(logged.filter((line) => line.includes('суточный предел кодов входа'))).toHaveLength(1)
  })

  it('коды входа: запас суточного предела — ученикам и приглашённым, владельцам письмо на 80 %', async () => {
    await api.close()
    const logged: string[] = []
    api = await createTestApiForTest({ learnEnabled: true, mail, log: (line) => logged.push(line) })
    const owner = await api.loginAs('owner')
    const warnings = async () =>
      (
        await api.db
          .select({ recipient: mailOutbox.recipient })
          .from(mailOutbox)
          .where(eq(mailOutbox.template, 'notification'))
      ).map((row) => row.recipient)

    // Новые адреса выбрали свою часть предела: чужому адресу кода нет, хотя ответ это не выдаёт
    const codesTo = async (address: string) =>
      (await api.db.select().from(mailOutbox).where(eq(mailOutbox.recipient, address))).length
    await fillOutbox('learn-login', dailyMailLimits.loginCodesNewAddresses.max)
    const stranger = await request('/auth/request', 'POST', { email: 'stranger@example.test' })
    expect(stranger.status).toBe(200)
    expect(await codesTo('stranger@example.test')).toBe(0)
    expect(logged.some((line) => line.includes('на новые адреса'))).toBe(true)

    // Приглашённый и ученик сайта получают код из запаса
    await api.db
      .insert(learnInvitations)
      .values({ siteId: api.demoSiteId, email: 'invited@example.test', name: 'Приглашённый' })
    expect((await request('/auth/request', 'POST', { email: 'invited@example.test' })).status).toBe(
      200,
    )
    expect(await codesTo('invited@example.test')).toBe(1)
    expect(await warnings()).toEqual([])

    // Дошли до 80 % предела — владельцам одно письмо, а не на каждый следующий код
    const warnAt = dailyMailLimits.loginCodes.max * 0.8
    await fillOutbox('learn-login', warnAt - dailyMailLimits.loginCodesNewAddresses.max - 1)
    expect((await request('/auth/request', 'POST', { email: 'invited@example.test' })).status).toBe(
      200,
    )
    expect(await warnings()).toEqual([owner.user.email])
    expect(logged.some((line) => line.includes('владельцам ушло предупреждение'))).toBe(true)
    await request('/auth/request', 'POST', { email: 'invited@example.test' })
    expect(await warnings()).toEqual([owner.user.email])

    // Весь предел выбран — отказ и ученикам (другой приглашённый: у первого кончился лимит
    // запросов на адрес в памяти)
    await api.db
      .insert(learnInvitations)
      .values({ siteId: api.demoSiteId, email: 'second@example.test', name: 'Второй' })
    await fillOutbox('learn-login', dailyMailLimits.loginCodes.max)
    const full = await request('/auth/request', 'POST', { email: 'second@example.test' })
    expect(full.status).toBe(429)
    expect(await full.json()).toMatchObject({
      error: { message: expect.stringContaining('временно недоступен') },
    })
  })

  it('приглашения учеников: лимит на адрес и общий с участниками суточный предел', async () => {
    const owner = await api.loginAs('owner')
    const invite = (address: string) =>
      api.app.request(`/api/sites/${api.demoSiteId}/learn/students/invite`, {
        method: 'POST',
        headers: { ...owner.headers, 'content-type': 'application/json' },
        body: JSON.stringify({ email: address }),
      })
    for (let i = 0; i < INVITES_PER_ADDRESS.max; i++) {
      expect((await invite('pupil@example.test')).status).toBe(200)
    }
    const limited = await invite('pupil@example.test')
    expect(limited.status).toBe(429)
    expect(await limited.json()).toMatchObject({
      error: { code: 'rate_limited', message: expect.stringContaining('за час') },
    })

    // Приглашения участников сайта тратят тот же суточный предел
    await fillOutbox('invitation', dailyMailLimits.invitations.max)
    const daily = await invite('fresh@example.test')
    expect(daily.status).toBe(429)
    expect(await daily.json()).toMatchObject({
      error: { code: 'rate_limited', message: expect.stringContaining('участникам и ученикам') },
    })
    // Предел — на весь файл (одна база): следующие тесты приглашений его не наследуют
    await api.db.delete(mailOutbox).where(eq(mailOutbox.template, 'invitation'))
  })

  it('отправляет код по опубликованному шаблону сайта', async () => {
    const owner = await api.loginAs('owner')
    const response = await api.app.request(
      `/api/sites/${api.demoSiteId}/mail-templates/learn-login/publish`,
      {
        method: 'POST',
        headers: { ...owner.headers, 'content-type': 'application/json' },
        body: JSON.stringify({
          subject: 'Код для уроков',
          preheader: '',
          body: 'Введите код из письма.\n\n{code}',
        }),
      },
    )
    expect(response.status).toBe(200)
    await codeFor(email)
    expect(mail.sent.at(-1)?.subject).toBe('Код для уроков')
  })

  it('гостю состояние — 200 и profile: null, истёкшей сессии — 401', async () => {
    const guest = await request('/me/state')
    expect(guest.status).toBe(200)
    expect(await guest.json()).toEqual({ profile: null })
    const { cookie } = await login()
    const name = cookie.split('=')[0]
    expect((await request('/me/state', 'GET', undefined, `${name}=forged.value`)).status).toBe(401)
    // Остальные маршруты ученика гостю по-прежнему закрыты
    expect((await request('/me/access')).status).toBe(401)
    expect((await request('/me/export')).status).toBe(401)
  })

  it.each(['ученик', 'администратор'])(
    'старые сессии не открывают новую учёбу после удаления (%s)',
    async (who) => {
      const first = await login()
      const second = await login()
      await api.db
        .update(siteUsers)
        .set({ consentAt: new Date() })
        .where(eq(siteUsers.email, email))
      const owner = await api.loginAs('owner')
      await api.db
        .update(sites)
        .set({ settings: { cabinet: { enabled: true } } })
        .where(eq(sites.id, api.demoSiteId))
      const accounts = createAccountAuth(api.db, {
        origin: testOrigins.site,
        cookieName: 'averra_account',
        secure: true,
        secret: await deriveAccountSecret(DEV_AUTH_SECRET),
        codeMinutes: 10,
      })
      const site = await api.db.transaction((tx) =>
        accounts.signIn(tx, { siteId: api.demoSiteId, email }, new Request(testOrigins.site)),
      )
      const profile = () =>
        api.app.request('/api/account/profile', {
          headers: { cookie: site.cookie.split(';')[0] ?? '' },
        })
      expect((await profile()).status).toBe(200)
      const removed =
        who === 'ученик'
          ? await request('/me/account', 'DELETE', { studentId: first.id }, first.cookie)
          : await api.app.request(`/api/sites/${api.demoSiteId}/learn/students/${first.id}`, {
              method: 'DELETE',
              headers: owner.headers,
            })
      expect(removed.status).toBe(200)
      const fresh = await login()
      expect(fresh.id).not.toBe(first.id)
      for (const { cookie } of [second, first]) {
        for (const path of ['/me/state', '/me/export'])
          expect((await request(path, 'GET', undefined, cookie)).status).toBe(401)
      }
      expect((await request('/me/state', 'GET', undefined, fresh.cookie)).status).toBe(200)
      expect((await profile()).status).toBe(200)
      expect(await api.db.select({ id: siteSessions.id }).from(siteSessions)).toHaveLength(2)
    },
  )

  it('изолирует сессии админки и кабинета, экспортирует и полностью удаляет аккаунт', async () => {
    const owner = await api.loginAs('owner')
    const { id, cookie } = await login()
    expect(
      (await api.app.request(`/api/sites/${api.demoSiteId}`, { headers: { cookie } })).status,
    ).toBe(401)
    // Cookie админки — не сессия кабинета: для кабинета это гость
    const asAdmin = await request('/me/state', 'GET', undefined, owner.headers.cookie)
    expect(asAdmin.status).toBe(200)
    expect(await asAdmin.json()).toEqual({ profile: null })
    expect((await request('/me/access', 'GET', undefined, owner.headers.cookie)).status).toBe(401)
    expect(
      (await request('/me/state', 'GET', undefined, `${owner.headers.cookie}; ${cookie}`)).status,
    ).toBe(200)
    expect(
      (await request('/me/export', 'GET', undefined, cookie)).headers.get('content-disposition'),
    ).toContain('attachment')
    expect(
      (await request('/me/account', 'DELETE', undefined, cookie, testOrigins.admin)).status,
    ).toBe(403)
    expect(
      (await request('/me/account', 'DELETE', { studentId: crypto.randomUUID() }, cookie)).status,
    ).toBe(401)
    const removed = await request('/me/account', 'DELETE', { studentId: id }, cookie)
    expect(removed.status).toBe(200)
    expect(removed.headers.getSetCookie()[0]).toContain('Max-Age=0')
    expect((await request('/me/state', 'GET', undefined, cookie)).status).toBe(401)
    expect(await api.db.select().from(learnStudents).where(eq(learnStudents.id, id))).toEqual([])
    expect(await api.db.select().from(siteUsers).where(eq(siteUsers.email, email))).toEqual([])
    expect(await api.db.select().from(mailOutbox).where(eq(mailOutbox.recipient, email))).toEqual(
      [],
    )
  })

  it('хранит день зачёта отдельно от первой попытки и сверяет с ним дату сертификата', async () => {
    const levels = structuredClone(course)
    const unit = levels.units[0]
    if (!unit) throw new Error('Нет юнита')
    unit.content.moduleId = 'a1'
    unit.lessons = unit.lessons.slice(0, 1)
    levels.units = [unit]
    await importLearnCourses(api.db, api.demoSiteId, [levels])
    const { id } = await login()
    const repo = learnProgressRepo(api.db, 180)
    const send = (score: number, completedAt: string) =>
      repo.sync(api.demoSiteId, id, {
        id: crypto.randomUUID(),
        lessons: [{ course: 'english', lesson: 'first', score, completedAt }],
      })
    await send(0.4, '2026-01-01')
    await send(1, '2026-01-10')
    await send(0.6, '2026-01-07')
    await repo.sync(api.demoSiteId, id, {
      id: crypto.randomUUID(),
      courses: [{ course: 'english', certificates: { a1: '2026-01-01' }, placement: null }],
    })
    const state = (await repo.state(api.demoSiteId, id))?.snapshot.state
    expect(state?.courses.english).toMatchObject({
      lessons: { first: { score: 1, completedAt: '2026-01-01', passedAt: '2026-01-07' } },
      certificates: { a1: '2026-01-07' },
    })
  })

  it.each([false, true])(
    'после перепубликации сохраняет ранее пройденный урок и ответ (перенос — %s)',
    async (imported) => {
      const edited = structuredClone(course)
      const unit = edited.units[1]
      const task = unit?.lessons[0]?.content.blocks[1]
      if (!unit || task?.type !== 'exercise' || task.props.type !== 'choice')
        throw new Error('Нет задания')
      unit.access = 'free'
      await importLearnCourses(api.db, api.demoSiteId, [edited])
      const { id, cookie } = await login()
      const result = { course: 'english', lesson: 'third' }
      const batch = {
        id: crypto.randomUUID(),
        ...(imported && { imported: 'file' }),
        lessons: [{ ...result, score: 1, completedAt: '2026-01-10' }],
        attempts: [
          {
            ...result,
            id: crypto.randomUUID(),
            exercise: 'choice',
            answer: 0,
            correct: true,
            answeredAt: new Date().toISOString(),
          },
        ],
      }
      task.props.answer = 1
      await importLearnCourses(api.db, api.demoSiteId, [edited])
      const response = await request('/me/sync', 'POST', { studentId: id, batch }, cookie)
      expect(response.status).toBe(200)
      expect(await response.json()).toMatchObject({ skipped: 0 })
      expect(await api.db.select().from(learnAttempts)).toHaveLength(1)
      const repo = learnProgressRepo(api.db, 180)
      expect(
        (await repo.state(api.demoSiteId, id))?.snapshot.state.courses.english?.lessons.third
          ?.score,
      ).toBe(1)
    },
  )

  it('применяет один пакет один раз, объединяет лучшие баллы и последние версии карточек', async () => {
    await importLearnCourses(api.db, api.demoSiteId, [course])
    const { id, cookie } = await login()
    const first = LearnSyncBatch.parse({
      id: crypto.randomUUID(),
      lessons: [{ course: 'english', lesson: 'first', score: 0.8, completedAt: '2026-01-05' }],
      vocab: [
        {
          key: 'word',
          updatedAt: '2026-01-05T12:00:00.000Z',
          card: {
            word: 'word',
            translation: 'слово',
            ef: 2.5,
            interval: 6,
            reps: 2,
            lapses: 0,
            due: '2026-01-11',
            addedAt: '2026-01-05',
          },
        },
      ],
      stats: {
        xp: 12,
        activity: [['2026-01-05', 12]],
        dailyGoal: { value: 45, updatedAt: '2026-01-05T12:00:00.000Z' },
      },
    })
    const send = async (batch: unknown, session = cookie) =>
      expect((await request('/me/sync', 'POST', { studentId: id, batch }, session)).status).toBe(
        200,
      )
    await send(first)
    await send(first)
    const second = await login()
    // Закрытый урок 'second' без выдачи сервер пропускает и говорит об этом кабинету
    const partial = await request(
      '/me/sync',
      'POST',
      {
        studentId: id,
        batch: {
          id: crypto.randomUUID(),
          lessons: [
            { course: 'english', lesson: 'first', score: 0.4, completedAt: '2026-01-06' },
            { course: 'english', lesson: 'second', score: 1, completedAt: '2026-01-06' },
          ],
          vocab: [{ key: 'word', updatedAt: '2026-01-01T12:00:00.000Z', card: null }],
          stats: { xp: 10, activity: [['2026-01-06', 10]] },
          attempts: [
            {
              id: crypto.randomUUID(),
              course: 'english',
              lesson: 'first',
              exercise: 'question',
              answeredAt: new Date().toISOString(),
              answer: 'Ответ',
              correct: true,
            },
          ],
        },
      },
      second.cookie,
    )
    expect(partial.status).toBe(200)
    expect(await partial.json()).toEqual({ ok: true, skipped: 1 })
    const response = await request('/me/state', 'GET', undefined, second.cookie)
    const tag = response.headers.get('etag')
    const state = (await response.json()) as StudentStateBody
    // Кабинет перепроверяет состояние меткой: без изменений — 304 без тела
    const revalidate = (session: string) =>
      api.app.request(`${root}/me/state`, {
        headers: { origin: testOrigins.learn, cookie: session, 'if-none-match': tag ?? '' },
      })
    expect(tag).toBeTruthy()
    const unchanged = await revalidate(second.cookie)
    expect(unchanged.status).toBe(304)
    expect(unchanged.headers.get('cache-control')).toBe('private, no-store')
    expect(state).toMatchObject({
      snapshot: {
        state: {
          xp: 22,
          dailyGoal: 45,
          streak: { current: 2, best: 2 },
          courses: { english: { lessons: { first: { score: 0.8 } } } },
          vocab: { word: { interval: 6 } },
        },
      },
    })
    expect(state.snapshot.state.courses.english?.lessons.second).toBeUndefined()
    const exported = await (await request('/me/export', 'GET', undefined, cookie)).json()
    expect(exported).toMatchObject({
      attempts: [{ answer: 'Ответ', course: 'english', lesson: 'first' }],
    })
    await send({
      id: crypto.randomUUID(),
      vocab: [{ key: 'word', updatedAt: '2026-01-06T12:00:00.000Z', card: null }],
    })
    await send({ id: crypto.randomUUID(), vocab: first.vocab })
    expect((await revalidate(cookie)).status).toBe(200)
    expect(await (await request('/me/state', 'GET', undefined, cookie)).json()).toMatchObject({
      snapshot: { state: { vocab: expect.not.objectContaining({ word: expect.anything() }) } },
    })
    await api.db
      .update(learnAttempts)
      .set({ answeredAt: new Date('2000-01-01') })
      .where(eq(learnAttempts.studentId, id))
    await learnProgressRepo(api.db, 180).cleanup(new Date())
    expect(await api.db.select().from(learnAttempts)).toEqual([])
  })

  it('ограничивает словарь, статистику и отметки пакетов ученика, не отклоняя пакет', async () => {
    await importLearnCourses(api.db, api.demoSiteId, [course])
    const { id } = await login()
    const repo = learnProgressRepo(api.db, 180, {
      cards: 2,
      key: 10,
      card: 400,
      bytes: learnVocabLimits.bytes,
    })
    const card = (word: string, example?: string) => ({
      word,
      translation: 'перевод',
      ...(example === undefined ? {} : { example }),
      ef: 2.5,
      interval: 1,
      reps: 1,
      lapses: 0,
      due: '2026-01-06',
      addedAt: '2026-01-05',
    })
    const change = (key: string, updatedAt: string, example?: string) => ({
      key,
      updatedAt,
      card: card(key, example),
    })
    const sync = (batch: Omit<LearnSyncBatch, 'id'>) =>
      repo.sync(api.demoSiteId, id, LearnSyncBatch.parse({ id: crypto.randomUUID(), ...batch }))
    const words = async () =>
      new Map(
        (
          await api.db
            .select({ key: learnVocab.key, card: learnVocab.card })
            .from(learnVocab)
            .where(eq(learnVocab.studentId, id))
        ).map(({ key, card }) => [key, card]),
      )
    const early = '2026-01-05T12:00:00.000Z'
    const later = '2026-01-06T12:00:00.000Z'

    // Длинный ключ и слишком большая карточка пропущены, третий новый ключ не влез — пакет принят
    expect(
      await sync({
        vocab: [
          change('one', early),
          change('k'.repeat(11), early),
          change('big', early, 'x'.repeat(500)),
          change('two', early),
          change('three', early),
        ],
        stats: { xp: 5 },
      }),
    ).toEqual({ skipped: 3 })
    expect([...(await words()).keys()].sort()).toEqual(['one', 'two'])

    // Словарь полон: прежний ключ обновляется и удаляется, новый — нет
    expect(
      await sync({
        vocab: [change('one', later, 'Обновлено'), { key: 'two', updatedAt: later, card: null }],
      }),
    ).toEqual({ skipped: 0 })
    expect(await sync({ vocab: [change('four', later)] })).toEqual({ skipped: 1 })
    const stored = await words()
    expect([...stored.keys()].sort()).toEqual(['one', 'two'])
    expect(stored.get('one')).toMatchObject({ example: 'Обновлено' })
    expect(stored.get('two')).toBeNull()

    // Слишком большая последняя правка пропущена целиком, а не уступает место старой из пакета
    expect(
      await sync({
        vocab: [
          change('one', '2026-01-07T12:00:00.000Z', 'x'.repeat(500)),
          change('one', '2026-01-06T13:00:00.000Z', 'Откат'),
        ],
      }),
    ).toEqual({ skipped: 1 })
    expect((await words()).get('one')).toMatchObject({ example: 'Обновлено' })

    // Достижения сверх предела не копятся, прежние остаются
    expect(await sync({ stats: { achievements: [['first-lesson', '2026-01-05']] } })).toEqual({
      skipped: 0,
    })
    for (let part = 0; part < 11; part++) {
      const achievements = Array.from(
        { length: 50 },
        (_, index) => [`junk-${part}-${index}`, '2026-01-06'] as [string, string],
      )
      expect(await sync({ stats: { achievements } })).toEqual({ skipped: 0 })
    }
    const [stats] = await api.db.select().from(learnStats).where(eq(learnStats.studentId, id))
    expect(Object.keys(stats?.stats.achievements ?? {})).toHaveLength(learnStatsLimits.achievements)
    expect(stats?.stats.achievements['first-lesson']).toBe('2026-01-05')

    // Отметки пакетов: старше срока и сверх числа на ученика удаляются при чистке
    const receipts = async () =>
      (await api.db.select().from(learnSyncBatches).where(eq(learnSyncBatches.studentId, id)))
        .length
    const now = new Date()
    await api.db
      .update(learnSyncBatches)
      .set({ createdAt: new Date(now.getTime() - (learnSyncReceipts.days + 1) * 86_400_000) })
      .where(eq(learnSyncBatches.studentId, id))
    await api.db.execute(sql`
      insert into ${learnSyncBatches} (student_id, id, created_at)
      select ${id}::uuid, gen_random_uuid(), now() - make_interval(secs => n)
      from generate_series(1, ${learnSyncReceipts.perStudent + 5}::int) as n
    `)
    await learnProgressRepo(api.db, 180).cleanup(now)
    expect(await receipts()).toBe(learnSyncReceipts.perStudent)
  })

  it('обрезает длинные ответы и ограничивает попытки ученика за сутки, не отклоняя пакет', async () => {
    await importLearnCourses(api.db, api.demoSiteId, [course])
    const { id } = await login()
    const repo = learnProgressRepo(api.db, 180, learnVocabLimits, {
      answer: 20,
      perDay: 3,
      total: learnAttemptLimits.total,
    })
    const now = new Date('2026-03-10T12:00:00.000Z')
    const attempt = (answeredAt: string, answer: string | number[] = 'Ответ') => ({
      id: crypto.randomUUID(),
      course: 'english',
      lesson: 'first',
      exercise: 'question',
      answeredAt,
      answer,
      correct: false,
    })
    const sync = (attempts: ReturnType<typeof attempt>[]) =>
      repo.sync(
        api.demoSiteId,
        id,
        LearnSyncBatch.parse({ id: crypto.randomUUID(), attempts }),
        now,
      )
    const today = '2026-03-10T08:00:00.000Z'
    const yesterday = '2026-03-09T08:00:00.000Z'

    expect(
      await sync([
        attempt(today, 'я'.repeat(30)),
        attempt(today, `${'a'.repeat(19)}😀`),
        attempt(today),
        attempt(today),
        attempt(yesterday),
      ]),
    ).toEqual({ skipped: 1 })
    // День уже полон: попытка за него пропущена, за другой день — сохранена, пакет принят
    expect(await sync([attempt(today), attempt(yesterday, [1, 2])])).toEqual({ skipped: 1 })
    const rows = await api.db.select().from(learnAttempts).where(eq(learnAttempts.studentId, id))
    const on = (day: string) =>
      rows.filter(({ answeredAt }) => answeredAt.toISOString().startsWith(day))
    expect(on('2026-03-10')).toHaveLength(3)
    expect(on('2026-03-09')).toHaveLength(2)
    // Обрезка не оставляет половину суррогатной пары: jsonb такую строку не примет
    expect(rows.map(({ answer }) => answer)).toEqual(
      expect.arrayContaining(['я'.repeat(20), 'a'.repeat(19), 'Ответ', [1, 2]]),
    )
  })

  it('ограничивает словарь ученика по байтам и попытки — общим потолком', async () => {
    await importLearnCourses(api.db, api.demoSiteId, [course])
    const { id } = await login()
    const budget = 1_000
    const repo = learnProgressRepo(
      api.db,
      180,
      { ...learnVocabLimits, bytes: budget },
      { ...learnAttemptLimits, total: 5 },
    )
    const now = new Date('2026-03-10T12:00:00.000Z')
    const card = (word: string, example: string) => ({
      key: word,
      updatedAt: '2026-03-01T12:00:00.000Z',
      card: {
        word,
        translation: 'перевод',
        example,
        ef: 2.5,
        interval: 1,
        reps: 1,
        lapses: 0,
        due: '2026-03-02',
        addedAt: '2026-03-01',
      },
    })
    const sync = (batch: Omit<LearnSyncBatch, 'id'>) =>
      repo.sync(
        api.demoSiteId,
        id,
        LearnSyncBatch.parse({ id: crypto.randomUUID(), ...batch }),
        now,
      )
    const vocabBytes = async () => {
      const [row] = await api.db
        .select({
          count: sql<number>`count(*)`.mapWith(Number),
          bytes:
            sql<number>`coalesce(sum(octet_length(key) + octet_length(card::text)), 0)`.mapWith(
              Number,
            ),
        })
        .from(learnVocab)
        .where(eq(learnVocab.studentId, id))
      return row ?? { count: 0, bytes: 0 }
    }

    // Двадцать карточек по ~250 байт в бюджет 1000 байт не влезают: часть пропущена, пакет принят
    const words = Array.from({ length: 20 }, (_, index) => card(`w${index}`, 'x'.repeat(100)))
    const first = await sync({ vocab: words })
    const stored = await vocabBytes()
    expect(stored.count).toBeGreaterThan(0)
    expect(stored.count).toBeLessThan(20)
    expect(stored.bytes).toBeLessThanOrEqual(budget + stored.count * 30)
    expect(first).toEqual({ skipped: 20 - stored.count })
    // Рост существующей карточки сверх бюджета пропущен, уменьшение принимается всегда
    expect(
      await sync({ vocab: [{ ...card('w0', 'y'.repeat(2_000)), updatedAt: now.toISOString() }] }),
    ).toEqual({ skipped: 1 })
    expect(
      await sync({ vocab: [{ ...card('w0', 'коротко'), updatedAt: now.toISOString() }] }),
    ).toEqual({ skipped: 0 })

    // Сверх общего потолка попыток удаляются самые старые, новые ответы сохраняются
    const attempt = (answeredAt: string) => ({
      id: crypto.randomUUID(),
      course: 'english',
      lesson: 'first',
      exercise: 'question',
      answeredAt,
      answer: 'Ответ',
      correct: true,
    })
    const early = ['01', '02', '03', '04'].map((day) => attempt(`2026-03-${day}T08:00:00.000Z`))
    expect(await sync({ attempts: early })).toEqual({ skipped: 0 })
    const late = ['07', '08', '09'].map((day) => attempt(`2026-03-${day}T08:00:00.000Z`))
    expect(await sync({ attempts: late })).toEqual({ skipped: 0 })
    const rows = await api.db.select().from(learnAttempts).where(eq(learnAttempts.studentId, id))
    expect(rows.map(({ id: attemptId }) => attemptId).sort()).toEqual(
      [...early.slice(2), ...late].map(({ id: attemptId }) => attemptId).sort(),
    )
  })

  it('чистит NUL и одиночные суррогаты в пакете вместо ошибки 500', async () => {
    await importLearnCourses(api.db, api.demoSiteId, [course])
    const { id, cookie } = await login()
    const card = (word: string) => ({
      word,
      translation: 'перевод',
      ef: 2.5,
      interval: 1,
      reps: 1,
      lapses: 0,
      due: '2026-01-06',
      addedAt: '2026-01-05',
    })
    const updatedAt = '2026-01-05T12:00:00.000Z'
    const batch = {
      id: crypto.randomUUID(),
      vocab: [
        { key: 'k\u0000', updatedAt, card: card('a\u0000b') },
        // Слово из одного NUL после чистки пустое: карточку кабинет не разобрал бы — пропуск
        { key: 'empty', updatedAt, card: card('\u0000') },
      ],
      stats: { name: { value: 'Ан\u0000на', updatedAt } },
      attempts: [
        {
          id: crypto.randomUUID(),
          course: 'english',
          lesson: 'first',
          exercise: 'question',
          answeredAt: new Date().toISOString(),
          answer: 'ok\uD83D',
          correct: false,
        },
      ],
    }
    const response = await request('/me/sync', 'POST', { studentId: id, batch }, cookie)
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ok: true, skipped: 1 })
    const state = (await (
      await request('/me/state', 'GET', undefined, cookie)
    ).json()) as StudentStateBody
    expect(state).toMatchObject({
      profile: { name: 'Анна' },
      snapshot: { state: { vocab: { k: { word: 'ab' } } } },
    })
    expect(state.snapshot.state.vocab.empty).toBeUndefined()
    expect(await api.db.select({ answer: learnAttempts.answer }).from(learnAttempts)).toEqual([
      { answer: 'ok\uFFFD' },
    ])
  })

  it('засчитывает закрытый урок, только если выдача была на момент ответа', async () => {
    await importLearnCourses(api.db, api.demoSiteId, [course])
    const { id } = await login()
    const repo = learnProgressRepo(api.db, 180)
    const now = new Date('2026-03-10T12:00:00.000Z')
    const [locked] = await api.db
      .select({ id: learnLessons.id, courseId: learnLessons.courseId })
      .from(learnLessons)
      .where(eq(learnLessons.key, 'second'))
    if (!locked) throw new Error('Нет урока second')
    const attempt = (answeredAt: string) => ({
      id: crypto.randomUUID(),
      course: 'english',
      lesson: 'second',
      exercise: 'question',
      answeredAt,
      answer: 'Ответ',
      correct: true,
    })
    const sync = (batch: Omit<LearnSyncBatch, 'id'>) =>
      repo.sync(
        api.demoSiteId,
        id,
        LearnSyncBatch.parse({ id: crypto.randomUUID(), ...batch }),
        now,
      )
    const lesson = { course: 'english', lesson: 'second', score: 1, completedAt: '2026-02-15' }
    // Без выдачи — пропуск, без ошибки
    expect(
      await sync({ lessons: [lesson], attempts: [attempt('2026-02-15T10:00:00.000Z')] }),
    ).toEqual({ skipped: 2 })
    // Выдача на урок, уже истёкшая: ответ из офлайн-очереди в её сроке засчитан, до и после — нет
    await api.db.insert(learnAccess).values({
      studentId: id,
      courseId: locked.courseId,
      lessonId: locked.id,
      grantedAt: new Date('2026-02-01T10:00:00.000Z'),
      expiresAt: new Date('2026-03-01T00:00:00.000Z'),
    })
    expect(
      await sync({
        lessons: [lesson],
        attempts: [
          attempt('2026-01-20T10:00:00.000Z'),
          attempt('2026-02-20T10:00:00.000Z'),
          attempt('2026-03-05T10:00:00.000Z'),
        ],
      }),
    ).toEqual({ skipped: 2 })
    const exported = await repo.export(api.demoSiteId, id, now)
    expect(exported?.state.courses.english?.lessons.second).toEqual({
      score: 1,
      completedAt: '2026-02-15',
    })
    expect(exported?.attempts).toHaveLength(1)
  })

  it.each([
    ['модуль', { target: 'module', module: 'a1' }],
    ['курс', { target: 'course' }],
  ])('повторная выдача на %s сохраняет начало действующей', async (_name, target) => {
    await importLearnCourses(api.db, api.demoSiteId, [course])
    const { id, cookie } = await login()
    const owner = await api.loginAs('owner')
    const grant = async (months: number) => {
      const expiresAt = new Date(Date.now() + months * 30 * 86_400_000).toISOString()
      const response = await api.app.request(
        `/api/sites/${api.demoSiteId}/learn/students/${id}/access`,
        {
          method: 'POST',
          headers: { ...owner.headers, 'content-type': 'application/json' },
          body: JSON.stringify({ course: 'english', ...target, expiresAt }),
        },
      )
      expect(response.status, await response.clone().text()).toBe(200)
      return expiresAt
    }
    const table = target.target === 'module' ? learnModuleAccess : learnAccess
    const stored = async () => {
      const [row] = await api.db
        .select({ grantedAt: table.grantedAt, expiresAt: table.expiresAt })
        .from(table)
      if (!row) throw new Error('Нет выдачи')
      return row
    }
    const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000)
    await grant(1)
    const started = daysAgo(20)
    await api.db.update(table).set({ grantedAt: started })

    // Ученик занимался без сети, преподаватель тем временем выдал доступ на новый срок
    const answeredAt = daysAgo(2).toISOString()
    const expiresAt = await grant(3)
    expect(await stored()).toEqual({ grantedAt: started, expiresAt: new Date(expiresAt) })
    const batch = {
      id: crypto.randomUUID(),
      lessons: [
        { course: 'english', lesson: 'third', score: 1, completedAt: answeredAt.slice(0, 10) },
      ],
      attempts: [
        {
          id: crypto.randomUUID(),
          course: 'english',
          lesson: 'third',
          exercise: 'choice',
          answeredAt,
          answer: 'am',
          correct: true,
        },
      ],
    }
    const response = await request('/me/sync', 'POST', { studentId: id, batch }, cookie)
    expect(await response.json()).toEqual({ ok: true, skipped: 0 })

    // Прежняя выдача истекла: перерыв доступом не считается, срок начинается заново
    await api.db.update(table).set({ expiresAt: daysAgo(1) })
    await grant(1)
    expect((await stored()).grantedAt.getTime()).toBeGreaterThan(daysAgo(1).getTime())
  })

  it('перенос прогресса засчитывает закрытый урок, если доступ есть сейчас', async () => {
    await importLearnCourses(api.db, api.demoSiteId, [course])
    const { id } = await login()
    const repo = learnProgressRepo(api.db, 180)
    const now = new Date('2026-03-10T12:00:00.000Z')
    const [locked] = await api.db
      .select({ id: learnLessons.id, courseId: learnLessons.courseId })
      .from(learnLessons)
      .where(eq(learnLessons.key, 'second'))
    if (!locked) throw new Error('Нет урока second')
    // Курс купили сегодня, а урок пройден в EnglishBook ещё в январе
    await api.db.insert(learnAccess).values({
      studentId: id,
      courseId: locked.courseId,
      grantedAt: new Date('2026-03-10T09:00:00.000Z'),
    })
    const lesson = { course: 'english', lesson: 'second', score: 1, completedAt: '2026-01-15' }
    const batch = (imported: boolean) =>
      LearnSyncBatch.parse({
        id: crypto.randomUUID(),
        lessons: [lesson],
        ...(imported ? { imported: true } : {}),
      })
    // Обычный пакет с той же датой — выдачи на день урока не было
    expect(await repo.sync(api.demoSiteId, id, batch(false), now)).toEqual({ skipped: 1 })
    // Перенос — доступ сверяется на сейчас
    expect(await repo.sync(api.demoSiteId, id, batch(true), now)).toEqual({ skipped: 0 })
    const exported = await repo.export(api.demoSiteId, id, now)
    expect(exported?.state.courses.english?.lessons.second?.completedAt).toBe('2026-01-15')
  })

  it('сертификат уровня сохраняется только по урокам, которые сервер засчитал', async () => {
    const levels = LearnCourse.parse({
      slug: 'levels',
      content: {
        title: 'Уровни',
        description: '',
        modules: [{ id: 'a1', title: 'A1', description: '', level: 'A1' }],
      },
      units: [
        {
          id: 'start',
          access: 'free',
          content: { title: 'Начало', description: '', moduleId: 'a1' },
          lessons: [
            { id: 'open', content: { title: 'Открытый', blocks: [] } },
            { id: 'closed', access: 'locked', content: { title: 'Закрытый', blocks: [] } },
          ],
        },
      ],
    })
    await importLearnCourses(api.db, api.demoSiteId, [levels])
    const { id } = await login()
    const repo = learnProgressRepo(api.db, 180)
    const now = new Date('2026-03-10T12:00:00.000Z')
    const lesson = (key: string) => ({
      course: 'levels',
      lesson: key,
      score: 1,
      completedAt: '2026-03-10',
    })
    const certificate = { course: 'levels', certificates: { a1: '2026-03-10' }, placement: null }
    const sync = (changes: object) =>
      repo.sync(
        api.demoSiteId,
        id,
        LearnSyncBatch.parse({ id: crypto.randomUUID(), ...changes }),
        now,
      )
    const certificates = async () =>
      (await repo.export(api.demoSiteId, id, now))?.state.courses.levels?.certificates

    // Гостевой прогресс: закрытый урок сервер не засчитал, а кабинет уже выдал за уровень сертификат
    expect(
      await sync({
        imported: true,
        lessons: [lesson('open'), lesson('closed')],
        courses: [certificate],
      }),
    ).toEqual({ skipped: 2 })
    expect(await certificates()).toEqual({})
    // Сертификат отдельным пакетом, как его шлёт кабинет, — тоже не за что
    expect(await sync({ courses: [certificate] })).toEqual({ skipped: 1 })
    expect(await certificates()).toEqual({})

    // Доступ появился, урок засчитан: сертификат приходит тем же пакетом, что и последний урок
    const [locked] = await api.db
      .select({ courseId: learnLessons.courseId })
      .from(learnLessons)
      .where(eq(learnLessons.key, 'closed'))
    if (!locked) throw new Error('Нет урока closed')
    await api.db.insert(learnAccess).values({
      studentId: id,
      courseId: locked.courseId,
      grantedAt: new Date('2026-03-10T09:00:00.000Z'),
    })
    expect(await sync({ lessons: [lesson('closed')], courses: [certificate] })).toEqual({
      skipped: 0,
    })
    expect(await certificates()).toEqual({ a1: '2026-03-10' })

    // В уровень добавили урок: выданный сертификат остаётся и при повторной присылке
    const wider = structuredClone(levels)
    wider.units[0]?.lessons.push({ id: 'extra', content: { title: 'Новый', blocks: [] } })
    await importLearnCourses(api.db, api.demoSiteId, [LearnCourse.parse(wider)])
    expect(await sync({ courses: [certificate] })).toEqual({ skipped: 0 })
    expect(await certificates()).toEqual({ a1: '2026-03-10' })
  })

  it('перенос одного файла с двух устройств сводит опыт и активность по большему значению', async () => {
    const { id, cookie } = await login()
    const other = await login()
    const send = async (batch: object, session = cookie) =>
      expect(
        (
          await request(
            '/me/sync',
            'POST',
            { studentId: id, batch: { id: crypto.randomUUID(), ...batch } },
            session,
          )
        ).status,
      ).toBe(200)
    const state = async () => {
      const response = await request('/me/state', 'GET', undefined, cookie)
      return ((await response.json()) as StudentStateBody).snapshot.state
    }
    await send({ stats: { xp: 20, activity: [['2026-01-05', 20]] } })
    const file = {
      imported: 'file',
      stats: {
        xp: 100,
        activity: [
          ['2026-01-05', 60],
          ['2026-01-06', 40],
        ],
      },
    }
    await Promise.all([send(file), send(file, other.cookie)])
    expect(await state()).toMatchObject({
      xp: 100,
      activity: { '2026-01-05': 60, '2026-01-06': 40 },
    })
    // Кабинет прежней версии присылает разницу, гость — новую работу: они прибавляются
    await send({ imported: true, stats: { xp: 5, activity: [['2026-01-06', 5]] } })
    expect(await state()).toMatchObject({
      xp: 105,
      activity: { '2026-01-05': 60, '2026-01-06': 45 },
    })
  })

  it('ограничивает чтение снимка и выгрузку по ученику', async () => {
    const { cookie } = await login()
    for (let index = 0; index < learnStateLimit.max; index++)
      expect((await request('/me/state', 'GET', undefined, cookie)).status).toBe(200)
    const state = await request('/me/state', 'GET', undefined, cookie)
    expect(state.status).toBe(429)
    expect(Number(state.headers.get('retry-after'))).toBeGreaterThan(0)
    for (let index = 0; index < learnExportLimit.max; index++)
      expect((await request('/me/export', 'GET', undefined, cookie)).status).toBe(200)
    const exported = await request('/me/export', 'GET', undefined, cookie)
    expect(exported.status).toBe(429)
    expect(Number(exported.headers.get('retry-after'))).toBeGreaterThan(0)
  })

  it('приглашения учеников — под лимитом на ящик и на того, кто приглашает', async () => {
    const owner = await api.loginAs('owner')
    const invite = (address: string, headers: Record<string, string> = owner.headers) =>
      api.app.request(`/api/sites/${api.demoSiteId}/learn/students/invite`, {
        method: 'POST',
        headers: { ...headers, 'content-type': 'application/json' },
        body: JSON.stringify({ email: address }),
      })
    // Ящик — по mailboxKey: метка «+» и регистр лимит не обходят
    const variants = ['learner@example.test', 'Learner+1@example.test', 'learner+2@example.test']
    expect(variants).toHaveLength(INVITES_PER_ADDRESS.max)
    for (const address of variants) expect((await invite(address)).status).toBe(200)
    const tooMany = await invite('learner+3@example.test')
    expect(tooMany.status).toBe(429)
    expect(await tooMany.json()).toMatchObject({
      error: {
        code: 'rate_limited',
        message: expect.stringMatching(/уже ушло несколько приглашений за час\. Подождите \d+ мин/),
      },
    })
    await sendQueue(api)
    expect(mail.sent.filter((letter) => /learner/i.test(letter.to))).toHaveLength(variants.length)

    // Лимит на приглашающего: отказ по ящику тоже тратит попытку (их уже variants.length + 1).
    // Другой участник этим лимитом не задет
    for (let i = variants.length + 1; i < INVITES_PER_INVITER.max; i++) {
      expect((await invite(`learner-${i}@example.test`)).status).toBe(200)
    }
    const flood = await invite('one-more@example.test')
    expect(flood.status).toBe(429)
    expect(await flood.json()).toMatchObject({
      error: { message: expect.stringMatching(/^Слишком много приглашений за час/) },
    })
    const colleague = await api.loginAs('owner')
    expect((await invite('one-more@example.test', colleague.headers)).status).toBe(200)
  })

  it('выдаёт и отзывает курс, юнит и урок, защищает данные от редактора и токена', async () => {
    await importLearnCourses(api.db, api.demoSiteId, [course])
    const { id, cookie } = await login()
    const owner = await api.loginAs('owner')
    const client = await api.loginAs('client')
    const editor = await api.loginAs('editor')
    const token = await api.createToken()
    const base = `/api/sites/${api.demoSiteId}/learn/students`
    const admin = (
      path: string,
      method = 'GET',
      data?: unknown,
      headers: NonNullable<RequestInit['headers']> = client.headers,
    ) => {
      const normalized = new Headers(headers)
      if (data !== undefined) normalized.set('content-type', 'application/json')
      return api.app.request(`${base}${path}`, {
        method,
        headers: normalized,
        body: data === undefined ? undefined : JSON.stringify(data),
      })
    }
    expect((await admin('', 'GET', undefined, editor.headers)).status).toBe(403)
    expect(
      (await admin('', 'GET', undefined, { authorization: `Bearer ${token.token}` })).status,
    ).toBe(403)
    expect(await (await admin('?q=student', 'GET', undefined, owner.headers)).json()).toMatchObject(
      { total: 1, items: [{ id, email }] },
    )
    expect(
      await (
        await api.app.request(`/api/sites/${api.demoSiteId}`, { headers: owner.headers })
      ).json(),
    ).toMatchObject({ studentCount: 1 })
    expect((await admin('/invite', 'POST', { email: other })).status).toBe(200)
    await sendQueue(api)
    expect(mail.sent.find((letter) => letter.to === other)?.text).toContain(
      `${testOrigins.learn}/register`,
    )
    expect((await admin('/invite', 'POST', { email })).status).toBe(200)
    await sendQueue(api)
    expect(mail.sent.findLast((letter) => letter.to === email)?.text).toContain(
      `${testOrigins.learn}/login`,
    )
    const locked = (key: string, session?: string) =>
      request(`/courses/english/lessons/${key}`, 'GET', undefined, session)
    const access = async () => {
      const response = await request('/me/access', 'GET', undefined, cookie)
      expect(response.status).toBe(200)
      expect(response.headers.get('Cache-Control')).toBe('private, no-store')
      return LearnCabinetAccess.parse(await response.json())
    }
    expect((await request('/me/access')).status).toBe(401)
    expect(await access()).toEqual([
      { slug: 'english', title: 'Английский', hasFreeLessons: true, grants: [] },
    ])
    expect((await locked('third', cookie)).status).toBe(403)
    const grant = async (target: object) => {
      const response = await admin(`/${id}/access`, 'POST', {
        course: 'english',
        expiresAt: null,
        ...target,
      })
      expect(response.status).toBe(200)
      const parsed = (await response.json()) as { id?: unknown }
      return Uuid().parse(parsed.id)
    }
    const revoke = async (accessId: string) =>
      expect((await admin(`/${id}/access/${accessId}`, 'DELETE')).status).toBe(200)
    const unit = await grant({ target: 'unit', unit: 'advanced' })
    const term = new Date(Date.now() + 86_400_000)
    await api.db.update(learnAccess).set({ expiresAt: term }).where(eq(learnAccess.id, unit))
    expect((await access())[0]?.grants).toEqual([
      { id: unit, module: null, unit: 'Продолжение', lesson: null, expiresAt: term.toISOString() },
    ])
    expect((await locked('third', cookie)).status).toBe(200)
    expect((await locked('third')).status).toBe(403)
    expect((await locked('second', cookie)).status).toBe(403)
    expect(
      await (await request('/courses/english', 'GET', undefined, cookie)).json(),
    ).toMatchObject({ units: [{}, { lessons: [{ id: 'third', granted: true }] }] })
    await api.db
      .update(learnAccess)
      .set({ expiresAt: new Date('2000-01-01') })
      .where(eq(learnAccess.id, unit))
    expect((await locked('third', cookie)).status).toBe(403)
    expect((await access())[0]?.grants).toEqual([])
    await revoke(unit)
    const one = await grant({ target: 'lesson', lesson: 'second' })
    expect((await locked('second', cookie)).status).toBe(200)
    await revoke(one)
    expect((await locked('second', cookie)).status).toBe(403)
    const full = await grant({ target: 'course' })
    expect((await access())[0]?.grants).toEqual([
      { id: full, module: null, unit: null, lesson: null, expiresAt: null },
    ])
    expect((await locked('second', cookie)).status).toBe(200)
    expect((await locked('third', cookie)).status).toBe(200)
    expect((await admin(`/${id}`, 'DELETE')).status).toBe(200)
    expect((await locked('third', cookie)).status).toBe(403)
  })

  it('показывает приглашение, открывает модуль после согласия и считает прогресс по попыткам', async () => {
    const photo = LearnCourse.parse({
      slug: 'photo',
      content: { title: 'Фотография', description: '' },
      units: [
        {
          id: 'basics',
          content: { title: 'Камера', description: '' },
          lessons: [{ id: 'focus', content: { title: 'Фокус', blocks: [] } }],
        },
      ],
    })
    await importLearnCourses(api.db, api.demoSiteId, [course, photo])
    const owner = await api.loginAs('owner')
    const client = await api.loginAs('client')
    const editor = await api.loginAs('editor')
    const token = await api.createToken()
    const base = `/api/sites/${api.demoSiteId}/learn/students`
    function admin(
      path: string,
      method = 'GET',
      body?: unknown,
      headers: NonNullable<RequestInit['headers']> = client.headers,
    ) {
      const normalized = new Headers(headers)
      if (body !== undefined) normalized.set('content-type', 'application/json')
      return api.app.request(`${base}${path}`, {
        method,
        headers: normalized,
        body: body === undefined ? undefined : JSON.stringify(body),
      })
    }
    const now = Date.now()
    const firstExpiry = new Date(now + 86_400_000).toISOString()
    const grant = { course: 'english', target: 'module', module: 'a1', expiresAt: firstExpiry }
    expect((await admin('/catalog', 'GET', undefined, editor.headers)).status).toBe(403)
    expect(
      (await admin('/catalog', 'GET', undefined, { authorization: `Bearer ${token.token}` }))
        .status,
    ).toBe(403)
    expect(
      (
        await admin('/invite', 'POST', {
          email,
          name: 'Анна',
          grant: { ...grant, module: 'absent' },
        })
      ).status,
    ).toBe(404)
    expect(await api.db.select().from(learnInvitations)).toHaveLength(0)
    expect(
      (await admin('/invite', 'POST', { email, name: 'Анна', grant }, owner.headers)).status,
    ).toBe(200)
    expect((await admin('/invite', 'POST', { email })).status).toBe(200)
    expect(await api.db.select().from(learnStudents)).toHaveLength(0)
    expect(await api.db.select().from(learnModuleAccess)).toHaveLength(0)
    expect(await (await admin('?filter=invited&q=Анна')).json()).toMatchObject({
      total: 1,
      items: [
        {
          email,
          name: 'Анна',
          invited: true,
          lastSeenAt: null,
          access: { module: 'A1', expiresAt: firstExpiry },
        },
      ],
    })
    expect(await (await admin('?filter=access')).json()).toMatchObject({ total: 0 })
    const { input, registration } = await confirmEmail(email)
    expect(registration.name).toBe('Анна')
    expect(await api.db.select().from(learnInvitations)).toHaveLength(1)
    expect(await api.db.select().from(learnModuleAccess)).toHaveLength(0)
    const signedIn = await request('/auth/register', 'POST', input)
    expect(signedIn.status).toBe(200)
    const profile = LearnStudentProfile.parse(await signedIn.json())
    expect(profile.name).toBe('Анна')
    const cookie = signedIn.headers.getSetCookie()[0]?.split(';')[0] ?? ''
    const { id } = profile
    expect(await api.db.select().from(learnInvitations)).toHaveLength(0)
    expect((await request('/auth/register', 'POST', input)).status).toBe(400)
    expect(await api.db.select().from(learnModuleAccess)).toHaveLength(1)
    expect((await request('/courses/english/lessons/third', 'GET', undefined, cookie)).status).toBe(
      200,
    )
    expect(
      (await request('/courses/english/lessons/second', 'GET', undefined, cookie)).status,
    ).toBe(403)

    const answeredAt = new Date(now - 1000).toISOString()
    const day = answeredAt.slice(0, 10)
    const batch = LearnSyncBatch.parse({
      id: crypto.randomUUID(),
      lessons: [{ course: 'english', lesson: 'third', score: 0.8, completedAt: day }],
      courses: [
        {
          course: 'english',
          certificates: {},
          placement: { level: 'A2', skills: {}, takenAt: day },
        },
      ],
      attempts: [true, false].map((correct) => ({
        id: crypto.randomUUID(),
        course: 'english',
        lesson: 'third',
        exercise: 'choice',
        answer: correct ? 0 : 1,
        answeredAt,
        correct,
      })),
    })
    expect((await request('/me/sync', 'POST', { studentId: id, batch }, cookie)).status).toBe(200)
    expect((await admin(`/${id}`, 'GET', undefined, editor.headers)).status).toBe(403)
    expect(
      (await admin(`/${id}`, 'GET', undefined, { authorization: `Bearer ${token.token}` })).status,
    ).toBe(403)
    expect(await (await admin('?filter=access')).json()).toMatchObject({
      total: 1,
      items: [
        {
          id,
          invited: false,
          lastSeenAt: expect.any(String),
          progress: { passed: 1, total: 4, current: { module: 'A1', unit: 'Продолжение' } },
        },
      ],
    })
    const response = await admin(`/${id}`)
    expect(response.headers.get('Cache-Control')).toBe('private, no-store')
    const detail = (await response.json()) as { grants: { id?: unknown }[] }
    expect(detail).toMatchObject({
      grants: [{ module: 'A1', expiresAt: firstExpiry }],
      courses: [
        {
          slug: 'english',
          title: 'Английский',
          started: true,
          passed: 1,
          total: 3,
          attempts: 2,
          correct: 1,
          placement: { level: 'A2' },
        },
        {
          slug: 'photo',
          title: 'Фотография',
          started: false,
          passed: 0,
          total: 1,
          attempts: 0,
          correct: 0,
          placement: null,
        },
      ],
      progress: {
        attempts: 2,
        correct: 1,
        topics: ['to be'],
        placement: [{ result: { level: 'A2' } }],
        recent: [{ title: 'Разбор', score: 0.8, date: day }],
      },
    })
    const accessId = Uuid().parse(detail.grants[0]?.id)
    const path = `/${id}/access/${accessId}`
    const expiresAt = new Date(now + 2 * 86_400_000).toISOString()
    expect((await admin(path, 'PUT', { expiresAt })).status).toBe(200)
    expect((await admin(path, 'PUT', { expiresAt: firstExpiry })).status).toBe(404)
    expect(await (await admin(`/${id}`)).json()).toMatchObject({
      grants: [{ id: accessId, expiresAt }],
    })
    expect((await admin(path, 'DELETE')).status).toBe(200)
    expect((await request('/courses/english/lessons/third', 'GET', undefined, cookie)).status).toBe(
      403,
    )
    expect(await (await admin('?filter=access')).json()).toMatchObject({ total: 0 })
  })
})
