import {
  LearnCourse,
  LearnOverview,
  type LearnOverviewContactFilter,
  LearnOverviewQuery,
  learnCurrency,
} from '@averra/schema'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  learnAccess,
  learnAttempts,
  learnCourses,
  learnLessons,
  learnModuleAccess,
  learnPayments,
  learnProducts,
  learnProgress,
} from '../../db/schema'
import { fakePaymentProvider } from '../../payments/testing/fake-provider'
import { createTestApiForTest, type TestApi } from '../../testing'
import { importLearnCourses } from './import'
import { daysFrom, isoDay } from './overview-period'
import { learnOverview } from './overview-repo'
import { insertStudents } from './student-fixtures'

const now = new Date('2026-11-30T12:00:00Z')
const at = (days: number) => daysFrom(now, days)
const day = (days: number) => isoDay(at(days))
const names = ['=Формула', 'Борис', 'Вера', 'Дима', 'Женя']
const course = LearnCourse.parse({
  slug: 'english',
  content: {
    title: 'Английский',
    description: '',
    modules: [{ id: 'a1', title: 'A1', description: '' }],
  },
  units: [
    {
      id: 'start',
      access: 'free',
      content: { title: 'Начало', description: '', moduleId: 'a1' },
      lessons: [
        {
          id: 'trial',
          content: {
            title: 'Знакомство',
            blocks: [
              { id: 'rule', type: 'theory', props: { text: 'Правило' } },
              {
                id: 'block',
                type: 'exercise',
                props: {
                  id: 'choice',
                  type: 'choice',
                  prompt: 'Choose an answer.',
                  options: ['a', 'b'],
                  answer: 0,
                },
              },
            ],
          },
        },
        { id: 'workshop', access: 'locked', content: { title: 'Практика', blocks: [] } },
      ],
    },
    {
      id: 'advanced',
      content: { title: 'Продолжение', description: '' },
      lessons: [{ id: 'next', content: { title: 'Дальше', blocks: [] } }],
    },
  ],
})
const otherCourse: LearnCourse = {
  ...course,
  slug: 'it-english',
  content: { ...course.content, title: 'Английский для IT' },
}

async function seed(api: TestApi) {
  const { db, demoSiteId: siteId } = api
  await importLearnCourses(db, siteId, [course, otherCourse])
  const students = Array.from({ length: 14 }, (_, n) => ({
    id: crypto.randomUUID(),
    siteId,
    email: `student-${n}@example.test`,
    name: names[n] ?? `Ученик ${n}`,
    createdAt: at([-5, -20, -3, -2, -50][n] ?? -90),
    lastSeenAt: at([-1, -19, -1, -1, -40][n] ?? -90),
    consentAt: at(-90),
    consentText: 'Согласие',
    consentPolicyUrl: 'https://example.test/privacy',
  }))
  await insertStudents(db, students)
  const student = (index: number) => students[index]?.id ?? ''
  const courses = await db.select().from(learnCourses)
  const [english, itEnglish] = [course.slug, otherCourse.slug].map(
    (slug) => courses.find((row) => row.slug === slug)?.id ?? '',
  )
  if (!english || !itEnglish) throw new Error('Тестовые курсы не созданы')
  const lessons = await db.select().from(learnLessons)
  const lesson = (key: string, courseId = english) => {
    const id = lessons.find((row) => row.key === key && row.courseId === courseId)?.id
    if (!id) throw new Error(`Тестовый урок ${key} не создан`)
    return id
  }
  const progress = (index: number, lessonId: string, completed: number, score = 0.8) => ({
    studentId: student(index),
    lessonId,
    completedAt: day(completed),
    score,
  })
  await db
    .insert(learnProgress)
    .values([
      progress(0, lesson('trial'), -4),
      progress(0, lesson('workshop'), -3),
      progress(0, lesson('next'), -2, 0.4),
      progress(1, lesson('trial'), -19),
      progress(1, lesson('workshop'), -18),
      progress(2, lesson('trial'), -2),
      progress(3, lesson('trial', itEnglish), -2),
    ])
  const attempt = (index: number, lessonId: string, days: number, correct = false) => ({
    id: crypto.randomUUID(),
    studentId: student(index),
    lessonId,
    exercise: 'choice',
    answer: 0,
    correct,
    answeredAt: at(days),
  })
  await db
    .insert(learnAttempts)
    .values([
      ...[0, 2, 5, 6, 7, 8, 9, 10, 11, 12].map((index) =>
        attempt(index, lesson('trial'), -2, index === 0 || index === 5),
      ),
      attempt(2, lesson('trial'), -1, true),
      attempt(13, lesson('trial'), -40, true),
      attempt(13, lesson('trial'), -1),
      attempt(1, lesson('workshop'), -18),
      attempt(3, lesson('trial', itEnglish), -1),
    ])
  await db.insert(learnAccess).values([
    { studentId: student(0), expiresAt: at(7), courseId: english },
    { studentId: student(1), expiresAt: now, courseId: english },
    { studentId: student(3), expiresAt: at(1), courseId: itEnglish },
  ])
  await db.insert(learnModuleAccess).values({
    studentId: student(0),
    courseId: english,
    moduleId: 'a1',
    expiresAt: at(6),
  })
  const products = [english, itEnglish].map((courseId) => ({
    id: crypto.randomUUID(),
    siteId,
    courseId,
    title: 'Доступ',
    priceKopecks: 1000,
  }))
  await db.insert(learnProducts).values(products)
  const payment = (
    index: number,
    priceKopecks: number,
    created: number,
    extra: Partial<typeof learnPayments.$inferInsert> = {},
  ) => {
    const product = products[index === 3 ? 1 : 0]
    if (!product) throw new Error('Тестовый товар не создан')
    return {
      siteId,
      studentId: student(index),
      productId: product.id,
      courseId: product.courseId,
      title: product.title,
      priceKopecks,
      currency: learnCurrency,
      provider: 'yookassa',
      returnUrl: 'https://learn.example.test',
      createdAt: at(created),
      paidAt: at(created),
      status: 'succeeded' as const,
      test: false,
      ...extra,
    }
  }
  await db
    .insert(learnPayments)
    .values([
      payment(0, 1000, -2),
      payment(1, 2000, -18),
      payment(1, 2000, -2, { status: 'pending', paidAt: null }),
      payment(2, 1000, -2, { status: 'pending', paidAt: null }),
      payment(2, 1000, -1, { status: 'canceled', paidAt: null }),
      payment(3, 3000, -1),
      payment(4, 4000, -35, { status: 'refunded', refundedAt: at(-4) }),
      payment(0, 99_000, -1, { test: true }),
    ])
}

let api: TestApi
let logs: string[]
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(now)
  logs = []
  api = await createTestApiForTest({
    learnEnabled: true,
    paymentProvider: fakePaymentProvider().provider,
    log: (line) => logs.push(line),
  })
})
afterEach(() => {
  vi.useRealTimers()
})

type RequestHeaders = ConstructorParameters<typeof Headers>[0]
const request = (path: string, headers?: RequestHeaders, siteId = api.demoSiteId) =>
  api.app.request(`/api/sites/${siteId}/learn${path}`, { headers })
async function report(headers: RequestHeaders, query = '') {
  const res = await request(`/overview${query}`, headers)
  expect(res.status, await res.clone().text()).toBe(200)
  expect(res.headers.get('cache-control')).toBe('private, no-store')
  return LearnOverview.parse(await res.json())
}

it('возвращает нули на пустой базе и проверяет запрос и права обзора и выгрузки', async () => {
  const owner = await api.loginAs('owner')
  const client = await api.loginAs('client')
  const editor = await api.loginAs('editor')
  const { token } = await api.createToken(api.demoSiteId)
  expect(await report(client.headers)).toMatchObject({
    courses: [],
    activeWeek: 0,
    funnel: { registered: 0, finishedTrial: 0, startedCheckout: 0, paid: 0 },
    sales: { netKopecks: 0, previousNetKopecks: 0, paying: 0, active: 0 },
    dropOff: null,
    exercises: [],
    contacts: { expiring: 0, inactive: 0, unpaid: 0, completed: 0 },
  })
  const foreign = await api.createSite()
  for (const path of ['/overview', '/students/export?filter=expiring']) {
    expect((await request(path)).status).toBe(401)
    expect((await request(path, editor.headers)).status).toBe(403)
    expect((await request(path, { authorization: `Bearer ${token}` })).status).toBe(403)
    expect((await request(path, client.headers, foreign)).status).toBe(404)
  }
  expect((await request('/overview?period=9d', owner.headers)).status).toBe(400)
  expect((await request('/overview?course=unknown', owner.headers)).status).toBe(404)
  expect((await request('/students/export?filter=all', owner.headers)).status).toBe(400)
  expect(logs.some((line) => line.includes('Экспорт персональных данных'))).toBe(false)
})

it('считает попытки, выручку, воронку и прогресс в границах курса и периода', async () => {
  await seed(api)
  const { headers } = await api.loginAs('owner')
  const month = await report(headers, '?period=30d&course=english')
  expect(month).toMatchObject({
    activeWeek: 11,
    funnel: { registered: 4, finishedTrial: 3, startedCheckout: 3, paid: 2 },
    sales: {
      netKopecks: -1000,
      previousNetKopecks: 4000,
      paying: 2,
      active: 12,
      trialCompleted: 3,
      trialBuyers: 2,
      trialConversion: 2 / 3,
    },
    dropOff: {
      students: 3,
      units: [
        { id: 'start', reached: 3, share: 1, boundary: null },
        { id: 'advanced', reached: 1, share: 1 / 3, boundary: 'paid' },
      ],
    },
    exercises: [
      {
        course: 'english',
        lesson: 'trial',
        position: 1,
        exercise: 'choice',
        attempts: 10,
        correct: 2,
        firstTryRate: 0.2,
      },
    ],
    contacts: { expiring: 1, inactive: 1, unpaid: 1, completed: 2 },
  })
  expect(month.exercises).toHaveLength(1)
  expect(month.sales?.revenue.every(({ date }) => new Date(date).getUTCDay() === 1)).toBe(true)
  const week = await report(headers, '?period=7d&course=english')
  expect(week).toMatchObject({
    activeWeek: 11,
    funnel: { registered: 3, finishedTrial: 2, startedCheckout: 2, paid: 1 },
    sales: { netKopecks: -3000, previousNetKopecks: 0, active: 11, paying: 1 },
    dropOff: { students: 2 },
    contacts: { expiring: 1, inactive: 1, unpaid: 1, completed: 1 },
  })
  expect(week.sales?.revenue).toContainEqual({
    date: day(-4),
    netKopecks: -4000,
    paid: 0,
    refunds: 1,
  })
  const all = await report(headers)
  expect(all).toMatchObject({
    activeWeek: 12,
    funnel: { registered: 4, finishedTrial: 4, startedCheckout: 4, paid: 3 },
    sales: { netKopecks: 2000 },
    dropOff: null,
    contacts: { expiring: 2 },
  })
  const disabled = await learnOverview(
    api.db,
    api.demoSiteId,
    LearnOverviewQuery.parse({}),
    false,
    180,
    now,
  )
  expect(disabled).toMatchObject({
    sales: null,
    funnel: { registered: 4, finishedTrial: 4, startedCheckout: null, paid: null },
    contacts: { expiring: 2, inactive: null, unpaid: null },
  })
})

it('исключает тестовые оплаты и возвраты из выручки и платёжных шагов воронки', async () => {
  await seed(api)
  await api.db.update(learnPayments).set({ test: true })
  const { headers } = await api.loginAs('owner')
  const data = await report(headers, '?period=30d&course=english')
  expect(data.funnel).toEqual({ registered: 4, finishedTrial: 3, startedCheckout: 0, paid: 0 })
  expect(data.sales).toMatchObject({
    netKopecks: 0,
    previousNetKopecks: 0,
    paying: 0,
    trialBuyers: 0,
  })
  expect(data.sales?.revenue.every(({ paid, refunds }) => paid === 0 && refunds === 0)).toBe(true)
})

it('открывает те же группы в списке и CSV и журналирует выгрузку без данных учеников', async () => {
  await seed(api)
  const { headers, user } = await api.loginAs('client')
  const filters: Record<LearnOverviewContactFilter, string> = {
    expiring: 'student-0@example.test',
    inactive: 'student-1@example.test',
    unpaid: 'student-2@example.test',
    completed: 'student-0@example.test',
  }
  for (const [filter, email] of Object.entries(filters)) {
    const query = `?course=english&period=7d&filter=${filter}`
    const list = await request(`/students${query}`, headers)
    expect(list.status, await list.clone().text()).toBe(200)
    expect(await list.json()).toMatchObject({ items: [{ email }], total: 1 })
    const csv = await request(`/students/export${query}`, headers)
    expect(csv.status).toBe(200)
    expect(csv.headers.get('content-disposition')).toContain(`learn-students-${filter}`)
    expect(csv.headers.get('cache-control')).toBe('private, no-store')
    const body = await csv.text()
    expect(body.trim().split('\r\n')).toHaveLength(2)
    expect(body).toContain(email)
    if (filter === 'expiring') expect(body).toContain(`"'=Формула"`)
  }
  const audit = logs.filter((line) => line.includes('Экспорт персональных данных'))
  expect(audit).toHaveLength(4)
  expect(audit[0]).toContain(user.id)
  expect(audit[0]).toContain('фильтр expiring, период 7d, курс english')
  expect(audit.join('\n')).not.toContain('@example.test')
})
