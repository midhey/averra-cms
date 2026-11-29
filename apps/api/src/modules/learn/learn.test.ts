import { defaultTheme, LearnCourse, LearnPlacementBank, legacyTheme } from '@averra/schema'
import { and, eq } from 'drizzle-orm'
import { hc } from 'hono/client'
import { afterEach, describe, expect, it } from 'vitest'
import { learnCourses, learnLessons, learnPlacement, learnUnits, sites } from '../../db/schema'
import { createTestApi } from '../../testing'
import { importLearnCourses, type LearnImportCourse } from './import'

const publicCourses = '/api/learn/app/courses'
const publicTheme = '/api/learn/app/theme'
const adminCourses = (siteId: string) => `/api/sites/${siteId}/learn/courses`
const titleOf = (id: string) => `Урок ${id}`
const lesson = (id: string, access?: 'free' | 'locked') => ({
  id,
  access,
  content: {
    title: titleOf(id),
    topic: 'Present Simple',
    blocks: [{ id: 'rule', type: 'theory', props: { text: `Тело ${id}` } }],
  },
})
const bank = LearnPlacementBank.parse([
  {
    id: 'grammar-1',
    level: 'A1',
    skill: 'grammar',
    prompt: 'I ___ a student.',
    options: ['am', 'is', 'are'],
    answer: 0,
  },
])
const content: LearnImportCourse = {
  ...LearnCourse.parse({
    slug: 'english',
    content: { title: 'Английский', description: '' },
    units: [
      {
        id: 'open-unit',
        access: 'free',
        content: { title: 'Открытый юнит', description: '' },
        lessons: [lesson('free'), lesson('closed', 'locked'), lesson('draft')],
      },
      {
        id: 'closed-unit',
        content: { title: 'Закрытый юнит', description: '' },
        lessons: [lesson('locked'), lesson('open', 'free')],
      },
      {
        id: 'draft-unit',
        access: 'free',
        content: { title: 'Черновик юнита', description: '' },
        lessons: [lesson('in-draft-unit')],
      },
    ],
  }),
  placement: bank,
}

describe('чтение Learn', () => {
  let api: Awaited<ReturnType<typeof createTestApi>> | undefined
  afterEach(async () => {
    await api?.close()
  })

  it('отдаёт только опубликованное, соблюдает наследование access и изолирует сайты', async () => {
    api = await createTestApi({ learnEnabled: true })
    const { app, db, demoSiteId } = api
    const [other] = await db
      .insert(sites)
      .values({
        name: 'Другой сайт',
        theme: legacyTheme(defaultTheme),
        createdAt: new Date('2100-01-01'),
      })
      .returning()
    if (!other) throw new Error('Нет второго сайта')
    await importLearnCourses(db, demoSiteId, [content, { ...content, slug: 'draft-course' }])
    await importLearnCourses(db, other.id, [{ ...content, slug: 'other' }])

    const [course] = await db
      .update(learnCourses)
      .set({ draft: { ...content.content, title: 'Новый заголовок курса' } })
      .where(and(eq(learnCourses.siteId, demoSiteId), eq(learnCourses.slug, 'english')))
      .returning()
    if (!course) throw new Error('Нет курса')
    await db
      .update(learnCourses)
      .set({ published: null })
      .where(eq(learnCourses.slug, 'draft-course'))
    await db
      .update(learnUnits)
      .set({ published: null })
      .where(and(eq(learnUnits.courseId, course.id), eq(learnUnits.key, 'draft-unit')))
    await db
      .update(learnLessons)
      .set({ published: null })
      .where(and(eq(learnLessons.courseId, course.id), eq(learnLessons.key, 'draft')))
    await db
      .update(learnLessons)
      .set({ draft: { title: 'Новый заголовок урока', blocks: [] } })
      .where(and(eq(learnLessons.courseId, course.id), eq(learnLessons.key, 'free')))
    await db
      .update(learnPlacement)
      .set({ draft: bank.map((question) => ({ ...question, id: 'draft-bank' })) })
      .where(eq(learnPlacement.courseId, course.id))

    const publicClient = hc<typeof app>('http://learn.example.test', {
      fetch: (...request: Parameters<typeof fetch>) => app.request(...request),
    }).api.learn.app
    expect(await (await publicClient.courses.$get()).json()).toMatchObject([
      { slug: 'english', title: 'Английский', hasPlacement: true },
    ])
    const outline = await app.request(`${publicCourses}/english`)
    expect(outline.status).toBe(200)
    const tree = await outline.json()
    expect(tree).toMatchObject({
      title: 'Английский',
      hasPlacement: true,
      units: [
        {
          id: 'open-unit',
          access: 'free',
          lessons: [
            { id: 'free', title: titleOf('free'), access: 'free' },
            { id: 'closed', access: 'locked' },
          ],
        },
        {
          id: 'closed-unit',
          access: 'locked',
          lessons: [
            { id: 'locked', access: 'locked' },
            { id: 'open', access: 'free' },
          ],
        },
      ],
    })
    expect(JSON.stringify(tree)).not.toMatch(/Новый заголовок|Тело|blocks|draft|content/)
    for (const id of ['free', 'open']) {
      const response = await app.request(`${publicCourses}/english/lessons/${id}`)
      expect(response.status).toBe(200)
      expect(await response.json()).toMatchObject({
        id,
        title: titleOf(id),
        access: 'free',
        blocks: [lesson(id).content.blocks[0]],
      })
    }
    for (const id of ['closed', 'locked']) {
      const response = await app.request(`${publicCourses}/english/lessons/${id}`)
      expect(response.status).toBe(403)
      expect(await response.json()).toEqual({
        error: { code: 'forbidden', message: expect.stringContaining('Урок закрыт') },
      })
    }
    for (const suffix of [
      '/english/lessons/draft',
      '/english/lessons/in-draft-unit',
      '/draft-course',
      '/draft-course/placement',
      '/other',
    ]) {
      expect((await app.request(publicCourses + suffix)).status).toBe(404)
    }
    expect(await (await app.request(`${publicCourses}/english/placement`)).json()).toEqual({
      questions: bank,
    })
    expect((await app.request(`${publicCourses}/english`, { method: 'HEAD' })).status).toBe(200)
    expect((await app.request(`${publicCourses}/english`, { method: 'POST' })).status).toBe(401)
    expect((await app.request(`${publicCourses.replace('/courses', '')}/other`)).status).toBe(401)
  })

  it('отдаёт только опубликованную тему сайта установки без входа', async () => {
    api = await createTestApi({ learnEnabled: true })
    const { app, db, demoSiteId } = api
    const theme = { ...defaultTheme, colors: { ...defaultTheme.colors, accent: '#213d32' } }
    await db
      .update(sites)
      .set({ themePublished: theme, themeDraft: defaultTheme })
      .where(eq(sites.id, demoSiteId))

    const response = await app.request(publicTheme)
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      name: 'Демо: ремонт квартир',
      theme,
      account: { policyUrl: 'https://example.test/privacy' },
    })
    expect((await app.request(publicTheme, { method: 'HEAD' })).status).toBe(200)
    expect((await app.request(publicTheme, { method: 'POST' })).status).toBe(401)
  })

  it('даёт владельцу, администратору сайта и редактору читать, ограничивает токены и чужой сайт', async () => {
    api = await createTestApi({ learnEnabled: true })
    const { app, db, demoSiteId } = api
    await importLearnCourses(db, demoSiteId, [content])
    const base = `${adminCourses(demoSiteId)}/english`
    expect((await app.request(base)).status).toBe(401)
    const { token } = await api.createToken(demoSiteId)
    const bearer = { authorization: `Bearer ${token}` }
    expect((await app.request(base, { headers: bearer })).status).toBe(200)
    expect((await app.request(`${base}/revisions`, { headers: bearer })).status).toBe(403)
    expect((await app.request(`${base}/placement`, { headers: bearer })).status).toBe(403)

    for (const role of ['owner', 'client', 'editor'] as const) {
      const { headers } = await api.loginAs(role)
      expect((await app.request(base, { headers })).status).toBe(200)
      const response = await app.request(`${base}/lessons/free`, { headers })
      expect(response.status).toBe(200)
      expect(await response.json()).toMatchObject({
        key: 'free',
        draft: { title: titleOf('free') },
        effectiveAccess: 'free',
      })
    }
    const { headers } = await api.loginAs('editor')
    const revisionList = (await (
      await app.request(`${base}/lessons/free/revisions`, { headers })
    ).json()) as { id: string }[]
    expect(revisionList).toMatchObject([{ version: 1, title: titleOf('free'), author: null }])
    const [listed] = revisionList
    if (!listed) throw new Error('Нет версии урока')
    const revision = await app.request(`${base}/revisions/${listed.id}`, { headers })
    expect(await revision.json()).toMatchObject({
      content: { type: 'lesson', unitId: 'open-unit' },
    })
    const [other] = await db
      .insert(sites)
      .values({ name: 'Другой сайт', theme: legacyTheme(defaultTheme) })
      .returning({ id: sites.id })
    if (!other) throw new Error('Нет второго сайта')
    await importLearnCourses(db, other.id, [content])
    expect((await app.request(`${adminCourses(other.id)}/english`, { headers })).status).toBe(404)
    expect((await app.request(base, { method: 'PATCH', headers })).status).toBe(404)
  })

  it('отвечает 404 по обоим префиксам при выключенном модуле', async () => {
    api = await createTestApi()
    await importLearnCourses(api.db, api.demoSiteId, [content])
    for (const path of [
      publicCourses,
      publicTheme,
      `${publicCourses}/english/placement`,
      '/api/learn/app/me/state',
      adminCourses(api.demoSiteId),
      `/api/sites/${api.demoSiteId}/learn/students`,
    ]) {
      expect((await api.app.request(path)).status).toBe(404)
    }
    expect((await api.app.request('/api/learn/app/auth/request', { method: 'POST' })).status).toBe(
      404,
    )
    expect((await api.app.request('/api/health')).status).toBe(200)
  })
})
