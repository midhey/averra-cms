import { runInNewContext } from 'node:vm'
import {
  cabinetAchievements,
  defaultHeader,
  defaultTheme,
  LearnCabinetTheme,
  LearnCourse,
  LearnPlacementBank,
  learnAchievementImagePath,
  learnCabinetHomeLimits,
  legacyTheme,
  PageContent,
  themePresets,
} from '@averra/schema'
import { and, eq } from 'drizzle-orm'
import { hc } from 'hono/client'
import sharp from 'sharp'
import { describe, expect, it } from 'vitest'
import {
  learnCourses,
  learnLessons,
  learnPlacement,
  learnUnits,
  pages,
  sites,
} from '../../db/schema'
import { createTestApiForTest } from '../../testing'
import { importLearnCourses, type LearnImportCourse } from './import'

const publicCourses = '/api/learn/app/courses'
const publicTheme = '/api/learn/app/theme'
const publicThemeScript = '/api/learn/app/theme.js'
const adminCourses = (siteId: string) => `/api/sites/${siteId}/learn/courses`
const adminSettings = (siteId: string) => `/api/sites/${siteId}/learn/settings`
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
    content: {
      title: 'Английский',
      description: '',
      cabinetIntro: 'Языковая практика',
      cabinetResume: 'Возвращаемся к урокам',
    },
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

const landingPage = PageContent.parse({
  blocks: [
    { id: 'programme', type: 'course-programme', props: { courseSlug: 'english' } },
    {
      id: 'test',
      type: 'level-test',
      props: { courseSlug: 'english', text: 'Узнайте свой уровень.' },
    },
    {
      id: 'hidden-course',
      type: 'course-programme',
      props: { courseSlug: 'hidden-course' },
      hidden: true,
    },
  ],
})

describe('чтение Learn', () => {
  it('отдаёт только опубликованное, соблюдает наследование access и изолирует сайты', async () => {
    const api = await createTestApiForTest({ learnEnabled: true })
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
    await importLearnCourses(db, demoSiteId, [
      content,
      { ...content, slug: 'draft-course' },
      { ...content, slug: 'hidden-course' },
    ])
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
      .set({
        draft: {
          title: 'Новый заголовок урока',
          blocks: [
            {
              id: 'words',
              type: 'vocabulary',
              props: { items: [{ word: 'draft word', translation: 'Слово из черновика' }] },
            },
          ],
        },
      })
      .where(and(eq(learnLessons.courseId, course.id), eq(learnLessons.key, 'free')))
    await db
      .update(learnLessons)
      .set({
        published: {
          title: titleOf('locked'),
          blocks: [
            {
              id: 'words',
              type: 'vocabulary',
              props: { items: [{ word: 'secret word', translation: 'Слово закрытого урока' }] },
            },
          ],
        },
      })
      .where(and(eq(learnLessons.courseId, course.id), eq(learnLessons.key, 'locked')))
    await db
      .update(learnPlacement)
      .set({ draft: bank.map((question) => ({ ...question, id: 'draft-bank' })) })
      .where(eq(learnPlacement.courseId, course.id))

    const publicClient = hc<typeof app>('http://learn.example.test', {
      fetch: (...request: Parameters<typeof fetch>) => app.request(...request),
    }).api.learn.app
    expect(await (await publicClient.courses.$get()).json()).toMatchObject([
      {
        slug: 'english',
        title: 'Английский',
        hasPlacement: true,
        hasVocabulary: true,
        cabinetIntro: 'Языковая практика',
        cabinetResume: 'Возвращаемся к урокам',
        units: [
          {
            id: 'open-unit',
            lessons: [
              { id: 'free', access: 'free' },
              { id: 'closed', access: 'locked' },
            ],
          },
          {
            id: 'closed-unit',
            lessons: [
              { id: 'locked', access: 'locked' },
              { id: 'open', access: 'free' },
            ],
          },
        ],
      },
      { slug: 'hidden-course', title: 'Английский', hasPlacement: true, hasVocabulary: false },
    ])
    const outline = await app.request(`${publicCourses}/english`)
    expect(outline.status).toBe(200)
    const tree = await outline.json()
    expect(tree).toMatchObject({
      title: 'Английский',
      hasPlacement: true,
      hasVocabulary: true,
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
    expect(JSON.stringify(tree)).not.toMatch(
      /Новый заголовок|Тело|blocks|draft|content|secret word/,
    )
    await db.update(pages).set({ published: landingPage }).where(eq(pages.siteId, demoSiteId))
    for (const path of ['/api/site/snapshot', `/api/sites/${demoSiteId}/snapshot`]) {
      const response = await app.request(path)
      expect(response.status).toBe(200)
      expect(await response.json()).toMatchObject({
        learn: { appUrl: 'https://learn.example.test/', courses: [tree] },
      })
    }
    const landing = `/api/sites/${demoSiteId}/learn/landing`
    expect((await app.request(landing)).status).toBe(401)
    const owner = await api.loginAs('owner')
    const choices = await app.request(landing, { headers: owner.headers })
    expect(choices.status).toBe(200)
    expect(await choices.json()).toMatchObject({
      courses: [{ slug: 'english' }, { slug: 'hidden-course' }],
    })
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
    await db
      .update(learnLessons)
      .set({ published: null })
      .where(and(eq(learnLessons.courseId, course.id), eq(learnLessons.key, 'locked')))
    expect(await (await app.request(`${publicCourses}/english`)).json()).toMatchObject({
      hasVocabulary: false,
    })
    await db.update(learnCourses).set({ published: null }).where(eq(learnCourses.id, course.id))
    const takenDown = await app.request('/api/site/snapshot')
    expect(await takenDown.json()).toMatchObject({ learn: { courses: [] } })
  })

  it('отдаёт только опубликованную тему сайта установки без входа', async () => {
    const api = await createTestApiForTest({ learnEnabled: true })
    const { app, db, demoSiteId, publishPage } = api
    const theme = { ...defaultTheme, colors: { ...defaultTheme.colors, accent: '#213d32' } }
    await db
      .update(sites)
      .set({
        themePublished: theme,
        themeDraft: defaultTheme,
        settings: {
          organization: {
            name: 'Школа',
            phone: '+7 900 123-45-67',
            email: 'info@example.test',
            address: { city: 'Пермь', street: 'Советская, 1' },
            socials: ['https://t.me/example'],
            inn: '1234567890',
          },
        },
      })
      .where(eq(sites.id, demoSiteId))
    // Политика не опубликована — ссылки на неё в кабинете нет: согласие на 404 не дают
    expect(await (await app.request(publicTheme)).json()).toMatchObject({
      account: { policyUrl: null },
    })
    await publishPage('privacy')

    const response = await app.request(publicTheme)
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      name: 'Демо: ремонт квартир',
      brand: { text: 'Демо: ремонт квартир', mark: '', logoUrl: null },
      theme,
      siteUrl: 'https://example.test',
      stickyHeader: true,
      achievementIcons: {},
      achievements: cabinetAchievements(),
      contacts: {
        phone: '+7 900 123-45-67',
        email: 'info@example.test',
        address: 'Пермь, Советская, 1',
        socials: [{ href: 'https://t.me/example', label: 'Telegram', short: 'TG' }],
      },
      account: { policyUrl: 'https://example.test/privacy' },
    })
    expect((await app.request(publicTheme, { method: 'HEAD' })).status).toBe(200)
    expect((await app.request(publicTheme, { method: 'POST' })).status).toBe(401)
    await db
      .update(pages)
      .set({ published: null, publishedTitle: null, publishedAt: null })
      .where(eq(pages.siteId, demoSiteId))
    expect(await (await app.request(publicTheme)).json()).toMatchObject({ contacts: null })
  })

  it('сохраняет оформление кабинета рядом с SEO и отдаёт его в JSON и начальной теме', async () => {
    const api = await createTestApiForTest({ learnEnabled: true })
    const { app, db, demoSiteId } = api
    const client = await api.loginAs('client')
    const headers = { ...client.headers, 'content-type': 'application/json' }
    const settingsUrl = adminSettings(demoSiteId)
    const update = (input: object) =>
      app.request(settingsUrl, {
        method: 'PUT',
        headers,
        body: JSON.stringify(input),
      })

    await db
      .update(sites)
      .set({ settings: { description: 'Описание школы' } })
      .where(eq(sites.id, demoSiteId))
    expect(await (await app.request(settingsUrl, { headers })).json()).toEqual({
      achievementIcons: {},
    })
    const previous = await app.request(publicThemeScript)
    const tag = previous.headers.get('etag')
    if (!tag) throw new Error('Нет ETag темы до сохранения')

    const achievementIcons = { 'first-lesson': 'medal' }
    expect((await update({ achievementIcons })).status).toBe(200)
    const home = {
      style: 'plain',
      title: 'Физика *с нуля* </script>',
      subtitle: 'Свет и звук',
      sample: { sentence: 'Звук распространяется в *среде*.', options: ['среде', 'вакууме'] },
    }
    const settings = { achievementIcons, home }
    const saved = await update({ home })
    expect(saved.status).toBe(200)
    expect(await saved.json()).toEqual(settings)
    expect(await (await app.request(settingsUrl, { headers })).json()).toEqual(settings)
    expect(await (await app.request(publicTheme)).json()).toMatchObject(settings)
    const script = await app.request(publicThemeScript, { headers: { 'if-none-match': tag } })
    expect(script.status).toBe(200)
    expect(script.headers.get('etag')).not.toBe(tag)
    const source = await script.text()
    expect(source).toContain(`"achievementIcons":${JSON.stringify(achievementIcons)}`)
    expect(source).toContain(`"title":"${home.title.replaceAll('<', '\\u003c')}"`)
    expect(source).not.toContain('</script>')

    const invalid = await update({ achievementIcons: { 'first-lesson': 'unlisted' } })
    expect(invalid.status).toBe(400)
    expect(await invalid.json()).toMatchObject({
      error: { code: 'validation', issues: [{ path: 'achievementIcons.first-lesson' }] },
    })
    const long = await update({ home: { title: 'а'.repeat(learnCabinetHomeLimits.title + 1) } })
    expect(long.status).toBe(400)
    expect(await long.json()).toMatchObject({
      error: { code: 'validation', issues: [{ path: 'home.title' }] },
    })
    const [site] = await db
      .select({ settings: sites.settings })
      .from(sites)
      .where(eq(sites.id, demoSiteId))
    expect(site?.settings).toEqual({ description: 'Описание школы', ...settings })

    const iconsReset = await update({ achievementIcons: {} })
    expect(await iconsReset.json()).toEqual({ achievementIcons: {}, home })
    expect((await update({ home: {} })).status).toBe(200)
    expect(await (await app.request(publicTheme)).json()).toMatchObject({
      achievementIcons: {},
      home: {},
    })
  })

  it('читает и сохраняет преподавателя отдельно от других настроек кабинета', async () => {
    const api = await createTestApiForTest({ learnEnabled: true })
    const { app, db, demoSiteId } = api
    const { headers } = await api.loginAs('owner')
    const url = adminSettings(demoSiteId)
    const home = { title: 'Начало курса' }
    const tutor = { name: 'Валерия', note: 'занятия 1:1 онлайн' }
    const update = (input: object) =>
      app.request(url, {
        method: 'PUT',
        headers: { ...headers, 'content-type': 'application/json' },
        body: JSON.stringify(input),
      })
    await db
      .update(sites)
      .set({ settings: { home, tutor: { name: 42 } } })
      .where(eq(sites.id, demoSiteId))
    expect(await (await app.request(url, { headers })).json()).toEqual({
      achievementIcons: {},
      home,
    })
    expect(await (await app.request(publicTheme)).json()).not.toHaveProperty('tutor')

    const invalid = await update({ tutor: { note: 'а'.repeat(81) } })
    expect(invalid.status).toBe(400)
    expect(await invalid.json()).toMatchObject({ error: { issues: [{ path: 'tutor.note' }] } })
    const saved = await update({ tutor: { ...tutor, name: '  Валерия  ' } })
    expect(saved.status).toBe(200)
    expect(await saved.json()).toEqual({ achievementIcons: {}, home, tutor })
    expect(await (await app.request(url, { headers })).json()).toEqual({
      achievementIcons: {},
      home,
      tutor,
    })
    expect(LearnCabinetTheme.parse(await (await app.request(publicTheme)).json()).tutor).toEqual(
      tutor,
    )
    expect(await (await app.request(publicThemeScript)).text()).toContain(
      `"tutor":${JSON.stringify(tutor)}`,
    )
  })

  it('настройки кабинета доступны тому же человеку, что и настройки курсов', async () => {
    const api = await createTestApiForTest({ learnEnabled: true })
    const { app, demoSiteId } = api
    const path = adminSettings(demoSiteId)
    const requests = async (headers: Record<string, string> = {}) => {
      const read = await app.request(path, { headers })
      const write = await app.request(path, {
        method: 'PUT',
        headers: { ...headers, 'content-type': 'application/json' },
        body: JSON.stringify({
          achievements: {
            builtIn: { perfect: { disabled: true } },
            custom: [
              {
                id: 'custom-study',
                title: 'Начало',
                description: 'Пройти первый урок',
                icon: 'heart',
                condition: { type: 'lessons', threshold: 1 },
              },
            ],
          },
        }),
      })
      return [read.status, write.status]
    }
    expect(await requests()).toEqual([401, 401])
    expect(await requests((await api.loginAs('editor')).headers)).toEqual([403, 403])
    const { token } = await api.createToken(demoSiteId, 'Токен курса', { publish: true })
    expect(await requests({ authorization: `Bearer ${token}` })).toEqual([403, 403])
    expect(await requests((await api.loginAs('owner')).headers)).toEqual([200, 200])
  })

  it('показывает свои достижения и только выбранные картинки сайта', async () => {
    const api = await createTestApiForTest({ learnEnabled: true })
    const { app, demoSiteId } = api
    const other = await api.createSite('Другой сайт')
    const { headers } = await api.loginAs('owner')
    async function upload(siteId: string) {
      const body = new FormData()
      body.set(
        'file',
        new File(
          [
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><circle cx="10" cy="10" r="8"/></svg>',
          ],
          'badge.svg',
          { type: 'image/svg+xml' },
        ),
      )
      const response = await app.request(`/api/sites/${siteId}/media`, {
        method: 'POST',
        headers,
        body,
      })
      expect(response.status).toBe(201)
      return ((await response.json()) as { id: string }).id
    }
    const mediaId = await upload(demoSiteId)
    const otherId = await upload(other)
    const custom = {
      id: 'custom-practice',
      title: 'Практика каждый день',
      description: 'Заниматься три дня подряд',
      condition: { type: 'streak', threshold: 3 },
      icon: 'flame',
      mediaId,
    }
    const builtIn = { 'first-lesson': { title: 'С почином' }, perfect: { disabled: true } }
    const path = adminSettings(demoSiteId)
    const update = (item: typeof custom & { disabled?: boolean }) =>
      app.request(path, {
        method: 'PUT',
        headers: { ...headers, 'content-type': 'application/json' },
        body: JSON.stringify({ achievements: { builtIn, custom: [item] } }),
      })

    expect((await app.request(learnAchievementImagePath(mediaId))).status).toBe(404)
    const saved = await update(custom)
    expect(saved.status).toBe(200)
    expect(await saved.json()).toMatchObject({ achievements: { builtIn, custom: [custom] } })
    const foreign = await update({ ...custom, mediaId: otherId })
    expect(foreign.status).toBe(409)
    expect(await foreign.json()).toMatchObject({
      error: { issues: [{ path: 'achievements.custom.0.mediaId' }] },
    })
    const theme = LearnCabinetTheme.parse(await (await app.request(publicTheme)).json())
    expect(theme.achievements).toContainEqual(custom)
    expect(theme.achievements).toContainEqual(
      expect.objectContaining({ id: 'first-lesson', title: 'С почином' }),
    )
    expect(theme.achievements).not.toContainEqual(expect.objectContaining({ id: 'perfect' }))

    const picture = await app.request(learnAchievementImagePath(mediaId))
    expect(picture.status).toBe(200)
    expect(picture.headers.get('content-type')).toBe('image/svg+xml')
    expect(picture.headers.get('content-security-policy')).toContain('sandbox')
    expect((await app.request(learnAchievementImagePath(otherId))).status).toBe(404)
    expect((await app.request(learnAchievementImagePath(mediaId), { method: 'POST' })).status).toBe(
      401,
    )
    expect((await update({ ...custom, disabled: true })).status).toBe(200)
    expect((await app.request(learnAchievementImagePath(mediaId))).status).toBe(404)
    const remove = await app.request(`/api/sites/${demoSiteId}/media/${mediaId}`, {
      method: 'DELETE',
      headers,
    })
    expect(remove.status).toBe(409)
    expect(await remove.json()).toMatchObject({ error: { issues: [{ path: 'achievements' }] } })
  })

  it('применяет опубликованную тему до запуска кабинета и меняет ETag после публикации', async () => {
    const api = await createTestApiForTest({ learnEnabled: true })
    const { app, demoSiteId } = api
    const { headers, user } = await api.loginAs('owner')
    const themeApi = `/api/sites/${demoSiteId}/theme`
    const night = themePresets.find(({ id }) => id === 'night')?.theme
    if (!night) throw new Error('Ночная тема не найдена')
    const theme = { ...night, browserColor: 'accent' }
    const first = await app.request(publicThemeScript)
    const tag = first.headers.get('etag')
    expect(first.status).toBe(200)
    expect(tag).toBeTruthy()
    if (!tag) throw new Error('Нет ETag')
    expect(first.headers.get('content-type')).toBe('text/javascript; charset=utf-8')
    expect(first.headers.get('cache-control')).toBe('public, no-cache')
    expect(first.headers.get('x-content-type-options')).toBe('nosniff')
    expect((await app.request(publicThemeScript, { method: 'HEAD' })).status).toBe(200)
    expect((await app.request(publicThemeScript, { method: 'POST' })).status).toBe(401)

    const saved = await app.request(themeApi, {
      method: 'PUT',
      headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify(theme),
    })
    expect(saved.status).toBe(200)
    const revalidate = () => app.request(publicThemeScript, { headers: { 'if-none-match': tag } })
    expect((await revalidate()).status).toBe(304)
    expect((await app.request(`${themeApi}/publish`, { method: 'POST', headers })).status).toBe(200)

    const response = await revalidate()
    expect(response.status).toBe(200)
    expect(response.headers.get('etag')).not.toBe(tag)
    const source = await response.text()
    const withCookie = await app.request(publicThemeScript, { headers })
    expect(await withCookie.text()).toBe(source)
    expect(withCookie.headers.has('set-cookie')).toBe(false)
    expect(source).not.toContain(user.email)

    const style = { id: '', textContent: '' }
    const meta = { content: '' }
    const window: { __averraLearnTheme?: unknown } = {}
    const document = {
      title: '',
      createElement: () => style,
      querySelector: () => meta,
      head: { append: () => {} },
    }
    runInNewContext(source, { document, window })
    expect(style.id).toBe('learn-site-theme')
    expect(style.textContent).toContain(`--color-accent:${theme.colors.accent}`)
    expect(style.textContent).toContain('color-scheme:dark')
    expect(meta.content).toBe(theme.colors.accent)
    expect(document.title).toBe('Демо: ремонт квартир')
    expect(window.__averraLearnTheme).toEqual(await (await app.request(publicTheme)).json())
  })

  it('выдаёт файл логотипа только из опубликованной шапки сайта установки', async () => {
    const api = await createTestApiForTest({ learnEnabled: true })
    const { app, db, demoSiteId } = api
    const owner = await api.loginAs('owner')
    const body = new FormData()
    body.append(
      'file',
      new File(
        [
          '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 40"><rect width="120" height="40"/></svg>',
        ],
        'logo.svg',
        { type: 'image/svg+xml' },
      ),
    )
    const upload = await app.request(`/api/sites/${demoSiteId}/media`, {
      method: 'POST',
      headers: owner.headers,
      body,
    })
    expect(upload.status).toBe(201)
    const { id } = (await upload.json()) as { id: string }
    const logoUrl = `/api/learn/app/logo/${id}`
    const draft = { ...defaultHeader, brand: 'imageText' as const, logo: id, logoText: 'Школа' }
    await db.update(sites).set({ headerDraft: draft }).where(eq(sites.id, demoSiteId))
    expect((await app.request(logoUrl)).status).toBe(404)
    await db.update(sites).set({ headerPublished: draft }).where(eq(sites.id, demoSiteId))
    expect(await (await app.request(publicTheme)).json()).toMatchObject({
      brand: { text: 'Школа', mark: '', logoUrl },
    })
    const image = await app.request(logoUrl)
    expect(image.status).toBe(200)
    expect(image.headers.get('content-type')).toBe('image/svg+xml')
    expect(image.headers.get('content-security-policy')).toContain('sandbox')
    expect((await app.request(logoUrl, { method: 'POST' })).status).toBe(401)
    await db
      .update(sites)
      .set({
        headerPublished: { ...defaultHeader, brand: 'text', logoMark: 'Ш', logoText: 'Школа' },
      })
      .where(eq(sites.id, demoSiteId))
    expect(await (await app.request(publicTheme)).json()).toMatchObject({
      brand: { text: 'Школа', mark: 'Ш', logoUrl: null },
    })
    expect((await app.request(logoUrl)).status).toBe(404)
  })

  it('сохраняет SVG и PNG логотипа кабинета, выдаёт только выбранные картинки и сбрасывает логотип', async () => {
    const api = await createTestApiForTest({ learnEnabled: true })
    const { app, db, demoSiteId } = api
    const other = await api.createSite('Другой сайт')
    const { headers } = await api.loginAs('owner')
    async function upload(siteId: string, file: File) {
      const body = new FormData()
      body.set('file', file)
      const response = await app.request(`/api/sites/${siteId}/media`, {
        method: 'POST',
        headers,
        body,
      })
      expect(response.status).toBe(201)
      return ((await response.json()) as { id: string }).id
    }
    const svg = new File(
      [
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><circle cx="10" cy="10" r="8"/></svg>',
      ],
      'logo.svg',
      { type: 'image/svg+xml' },
    )
    const raster = sharp({
      create: { width: 20, height: 20, channels: 3, background: '#333333' },
    })
    const png = new Uint8Array(await raster.clone().png().toBuffer())
    const jpeg = new Uint8Array(await raster.jpeg().toBuffer())
    const light = await upload(demoSiteId, svg)
    const dark = await upload(demoSiteId, new File([png], 'logo.png', { type: 'image/png' }))
    const legacy = await upload(demoSiteId, new File([jpeg], 'old.jpg', { type: 'image/jpeg' }))
    const foreign = await upload(other, svg)
    const logo = { light, dark }
    const home = { title: 'Главная школы' }
    const header = {
      ...defaultHeader,
      brand: 'imageText' as const,
      logo: legacy,
      logoText: 'Школа',
    }
    await db
      .update(sites)
      .set({ settings: { home }, headerPublished: header })
      .where(eq(sites.id, demoSiteId))

    const logoPath = (id: string) => `/api/learn/app/logo/${id}`
    const path = adminSettings(demoSiteId)
    const update = (logo: object | null) =>
      app.request(path, {
        method: 'PUT',
        headers: { ...headers, 'content-type': 'application/json' },
        body: JSON.stringify({ logo }),
      })
    const brand = async () =>
      LearnCabinetTheme.parse(await (await app.request(publicTheme)).json()).brand
    expect((await app.request(logoPath(light))).status).toBe(404)
    const saved = await update(logo)
    expect(saved.status).toBe(200)
    expect(await saved.json()).toEqual({ achievementIcons: {}, home, logo })
    expect(await brand()).toEqual({
      logoUrl: logoPath(light),
      inverseUrl: logoPath(dark),
      imageOnly: true,
      text: 'Демо: ремонт квартир',
      mark: '',
    })
    const lightImage = await app.request(logoPath(light))
    expect(lightImage.status).toBe(200)
    expect(lightImage.headers.get('content-type')).toBe('image/svg+xml')
    expect((await app.request(logoPath(dark))).status).toBe(200)
    expect((await app.request(logoPath(legacy))).status).toBe(200)
    expect((await app.request(logoPath(foreign))).status).toBe(404)

    const invalid = await update({ light: legacy, dark: foreign })
    expect(invalid.status).toBe(409)
    expect(await invalid.json()).toMatchObject({
      error: {
        issues: [
          { path: 'logo.light', message: 'Для логотипа кабинета выберите SVG или PNG' },
          { path: 'logo.dark', message: 'Картинки нет в медиатеке сайта: выберите другую' },
        ],
      },
    })
    const remove = () =>
      app.request(`/api/sites/${demoSiteId}/media/${dark}`, { method: 'DELETE', headers })
    expect((await remove()).status).toBe(409)
    expect((await update({ light })).status).toBe(200)
    expect(await brand()).toMatchObject({ logoUrl: logoPath(light), inverseUrl: null })
    expect((await app.request(logoPath(dark))).status).toBe(404)
    expect((await remove()).status).toBe(204)
    expect(await (await update(null)).json()).toEqual({ achievementIcons: {}, home })
    expect((await app.request(logoPath(light))).status).toBe(404)
    await db
      .update(sites)
      .set({ settings: { home, logo: { light: 'битый id' } } })
      .where(eq(sites.id, demoSiteId))
    expect(await (await app.request(path, { headers })).json()).toEqual({
      achievementIcons: {},
      home,
    })
    expect(await brand()).toEqual({ logoUrl: logoPath(legacy), text: 'Школа', mark: '' })
  })

  it('передаёт кабинету росчерк и главную кнопку опубликованной шапки', async () => {
    const api = await createTestApiForTest({ learnEnabled: true, siteUrl: 'https://school.test' })
    const { app, db, demoSiteId } = api
    await db
      .update(sites)
      .set({
        headerPublished: {
          ...defaultHeader,
          brand: 'textFlourish',
          logoText: 'МояШкола',
          logoHighlight: 'Школа',
          button: { page: 'index', label: 'Записаться на занятие', mobileLabel: 'Записаться' },
        },
      })
      .where(eq(sites.id, demoSiteId))
    expect(LearnCabinetTheme.parse(await (await app.request(publicTheme)).json())).toMatchObject({
      brand: { text: 'МояШкола', mark: '', logoUrl: null, flourish: { highlight: 'Школа' } },
      siteButton: { label: 'Записаться', href: 'https://school.test/', newTab: false },
    })
  })

  it('даёт владельцу, администратору сайта и редактору читать, ограничивает токены и чужой сайт', async () => {
    const api = await createTestApiForTest({ learnEnabled: true })
    const { app, db, demoSiteId } = api
    await importLearnCourses(db, demoSiteId, [content])
    const base = `${adminCourses(demoSiteId)}/english`
    expect((await app.request(base)).status).toBe(401)
    const { token } = await api.createToken(demoSiteId)
    const bearer = { authorization: `Bearer ${token}` }
    expect((await app.request(base, { headers: bearer })).status).toBe(200)
    expect((await app.request(`${base}/revisions`, { headers: bearer })).status).toBe(403)
    // Тест уровня токен читает: через MCP нейросеть правит его черновик (get_placement)
    expect((await app.request(`${base}/placement`, { headers: bearer })).status).toBe(200)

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
    const api = await createTestApiForTest()
    await importLearnCourses(api.db, api.demoSiteId, [content])
    await api.db
      .update(pages)
      .set({ published: landingPage })
      .where(eq(pages.siteId, api.demoSiteId))
    expect(await (await api.app.request('/api/site/snapshot')).json()).toMatchObject({
      learn: null,
    })
    for (const path of [
      publicCourses,
      publicTheme,
      publicThemeScript,
      `${publicCourses}/english/placement`,
      '/api/learn/app/me/state',
      '/api/learn/app/me/access',
      '/api/learn/audio/connector.mjs',
      `/api/learn/app/audio/${'a'.repeat(64)}`,
      adminCourses(api.demoSiteId),
      adminSettings(api.demoSiteId),
      `/api/sites/${api.demoSiteId}/learn/audio`,
      `/api/sites/${api.demoSiteId}/learn/students`,
    ]) {
      expect((await api.app.request(path)).status).toBe(404)
    }
    expect((await api.app.request('/api/learn/app/auth/request', { method: 'POST' })).status).toBe(
      404,
    )
    expect((await api.app.request('/api/learn/app/auth/register', { method: 'POST' })).status).toBe(
      404,
    )
    expect((await api.app.request('/api/learn/audio/pair', { method: 'POST' })).status).toBe(404)
    expect((await api.app.request('/api/health')).status).toBe(200)
  })
})
