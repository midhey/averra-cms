import {
  defaultHeader,
  defaultLearnReferenceSeo,
  defaultTheme,
  LearnCourse,
  LearnPlacementBank,
  LearnReferenceArticle,
} from '@averra/schema'
import { eq } from 'drizzle-orm'
import { expect, it } from 'vitest'
import { z } from 'zod'
import { learnLessons, learnReferenceArticles, sites } from '../../db/schema'
import { createTestApiForTest, type TestApi, testOrigins } from '../../testing'
import { importLearnCourses } from './import'
import { referenceCatalog } from './reference-catalog'
import { referenceIndex } from './reference-index'
import { learnReferenceRoutes } from './reference-routes'

const publicRoot = '/api/learn/app/reference'
const publicArticle = `${publicRoot}/grammar/photo-aperture`
const body = {
  title: 'Диафрагма',
  description: 'Как диафрагма влияет на снимок.',
  level: 'Начальный',
  intro: '**Диафрагма** регулирует поток света. <script>лишний текст</script>',
  sections: [{ heading: 'Отверстие', text: 'Сравним значения.\n\n- f/2\n- f/8', formula: ['f/2'] }],
  mistakes: [
    {
      wrong: 'f/8 шире f/2',
      right: 'f/2 шире f/8',
      note: 'Чем меньше число, тем больше отверстие.',
    },
  ],
  quiz: [
    {
      prompt: 'Где отверстие шире?',
      options: ['f/2', 'f/8'],
      answer: 0,
      explanation: 'f/2 меньше f/8.',
    },
  ],
  related: ['shutter-speed', 'unpublished'],
}
const photo = LearnCourse.parse({
  slug: 'photo',
  content: { title: 'Фотография', description: '' },
  units: [
    {
      id: 'light',
      access: 'free',
      content: { title: 'Свет', description: '' },
      lessons: [
        {
          id: 'ref',
          content: { title: 'Урок со статьёй', grammarRef: 'photo-aperture', blocks: [] },
        },
        {
          id: 'draft-ref',
          content: { title: 'Урок с черновиком статьи', grammarRef: 'unpublished', blocks: [] },
        },
        {
          id: 'closed',
          access: 'locked',
          content: { title: 'Закрытый урок', grammarRef: 'photo-aperture', blocks: [] },
        },
      ],
    },
  ],
})
const otherCourse = { ...photo, slug: 'second' }

function admin(test: TestApi, course = 'photo') {
  return `/api/sites/${test.demoSiteId}/learn/courses/${course}/reference`
}

function request(
  test: TestApi,
  path: string,
  method: string,
  headers: Record<string, string>,
  json?: unknown,
) {
  const init = new Headers(headers)
  if (json !== undefined) init.set('Content-Type', 'application/json')
  return test.app.request(path, {
    method,
    headers: init,
    body: json === undefined ? undefined : JSON.stringify(json),
  })
}

it('SEO оглавления берётся из настроек сайта и не меняет метаданные статей', async () => {
  const api = await createTestApiForTest({ learnEnabled: true })
  const { app, db, demoSiteId } = api
  await importLearnCourses(db, demoSiteId, [
    { ...photo, articles: [LearnReferenceArticle.parse({ ...body, slug: 'photo-aperture' })] },
  ])
  const path = `${publicRoot}/grammar`
  const before = await (await app.request(path)).text()
  expect(before).toContain('<title>Справочник — ')
  expect(before).toContain(
    'Правила, формулы, примеры, частые ошибки и задания для самостоятельной проверки.',
  )

  const client = await api.loginAs('client')
  const saved = await request(api, `/api/sites/${demoSiteId}/settings`, 'PATCH', client.headers, {
    learnReferenceSeo: { title: 'Справочник «Фотография»', description: 'Теория & практика' },
  })
  expect(saved.status).toBe(200)
  const after = await (await app.request(path)).text()
  expect(after).toContain('<title>Справочник «Фотография»</title>')
  expect(after).toContain('<meta name="description" content="Теория &amp; практика"')
  expect(after).toContain(
    '<h1>Справочник <span class="title-pencil" aria-hidden="true">✎</span></h1>',
  )
  expect(after).toContain('"name":"Справочник «Фотография»"')
  const article = await (await app.request(publicArticle)).text()
  expect(article).toContain('<title>Диафрагма — ')
  expect(article).toContain('<meta name="description" content="Как диафрагма влияет на снимок."')
})

it('пятнадцать курсов помещаются в один селект, а серверный список остаётся в HTML', async () => {
  const catalog = referenceCatalog(
    Array.from({ length: 15 }, (_, index) => ({
      key: `topic-${index + 1}`,
      title: `Тема ${index + 1}`,
      description: 'Описание',
      level: 'Начальный',
      example: null,
      courseSlug: index === 14 ? 'course-1-level-1' : `course-${index + 1}`,
      courseTitle: `Курс ${index + 1}`,
    })),
  )
  const markup = String(
    await referenceIndex(
      {
        appUrl: `${testOrigins.learn}/`,
        site: { name: 'Школа', theme: defaultTheme },
        vocabulary: false,
      },
      catalog,
      defaultLearnReferenceSeo,
    ),
  )
  expect(markup.match(/<select\b/g)).toHaveLength(1)
  expect(markup.match(/<option\b/g)).toHaveLength(15)
  expect(markup.match(/<details class="disclosure catalog-course"/g)).toHaveLength(15)
  expect(markup.match(/<h1>/g)).toHaveLength(1)
  expect(markup).toContain('role="search" aria-label="Темы справочника" hidden')
  expect(markup).toContain('data-catalog-course="course-1" open')
  expect(markup).toContain('data-catalog-course="course-1-level-1">')
  expect(markup).toContain('id="course-course-1-level-1"')
  expect(markup).toContain('href="#course-course-1--level-1"')
  expect(markup).toContain('id="course-course-1--level-1"')
  expect(markup).toContain('href="/grammar/topic-15/"')
})

it('отдаёт HTML, метаданные, связанные темы и карту только для опубликованных статей', async () => {
  const api = await createTestApiForTest({ learnEnabled: true })
  const { app, db, demoSiteId } = api
  // Ссылка на политику в подвале справочника — только на опубликованную страницу
  await api.publishPage('privacy')
  await db
    .update(sites)
    .set({
      headerPublished: { ...defaultHeader, brand: 'text', logoText: 'Фотошкола', sticky: false },
      themePublished: { ...defaultTheme, fonts: { ...defaultTheme.fonts, accent: 'caveat' } },
      settings: {
        organization: {
          name: 'Фотошкола',
          phone: '+7 900 123-45-67',
          email: 'info@example.test',
          address: { city: 'Пермь', street: 'Советская, 1' },
          socials: ['https://t.me/example'],
        },
      },
    })
    .where(eq(sites.id, demoSiteId))
  const description = 'Как диафрагма влияет на снимок.'
  const headline = 'Диафрагма и свет'
  await importLearnCourses(db, demoSiteId, [
    {
      ...photo,
      placement: LearnPlacementBank.parse([
        {
          id: 'first',
          level: 'A1',
          skill: 'grammar',
          prompt: 'I ___ ready.',
          options: ['am', 'is', 'are'],
          answer: 0,
        },
      ]),
      articles: [
        LearnReferenceArticle.parse({
          ...body,
          slug: 'photo-aperture',
          title: 'Диафрагма *и свет*',
          description: 'Как *диафрагма* влияет на снимок.',
          related: ['shutter-speed', 'frame', 'unpublished'],
          sections: [
            {
              ...body.sections[0],
              examples: [
                ['Первый пример', 'Пояснение'],
                ['Второй пример', 'Пояснение'],
              ],
            },
          ],
        }),
        LearnReferenceArticle.parse({
          ...body,
          slug: 'shutter-speed',
          title: 'Выдержка',
          related: [],
        }),
        LearnReferenceArticle.parse({
          ...body,
          slug: 'depth',
          title: 'Глубина резкости',
          level: 'Продвинутый',
        }),
      ],
    },
    otherCourse,
    {
      ...photo,
      slug: 'composition',
      content: { ...photo.content, title: 'Композиция' },
      articles: [
        LearnReferenceArticle.parse({ ...body, slug: 'frame', title: 'Кадрирование' }),
        LearnReferenceArticle.parse({ ...body, slug: 'horizon', title: 'Горизонт' }),
      ],
    },
  ])
  await db
    .update(learnLessons)
    .set({ draft: { title: 'Новая привязка', grammarRef: 'depth', blocks: [] } })
    .where(eq(learnLessons.key, 'draft-ref'))
  const { headers } = await api.loginAs('editor')
  expect(
    (
      await request(api, admin(api), 'POST', headers, {
        key: 'unpublished',
        content: { ...body, title: 'Только в черновике' },
      })
    ).status,
  ).toBe(201)

  const index = await app.request(`${publicRoot}/grammar`)
  expect(index.status).toBe(200)
  const list = await index.text()
  expect(list).toContain('картотека · 5 карточек')
  expect(list).toContain('data-catalog-course="photo" open')
  expect(list).toContain('data-catalog-course="composition">')
  expect(list).toContain('data-catalog-level open')
  // Крошки оглавления — только в разметке для поисковиков, на экране их нет (макет картотеки)
  expect(list).toContain('BreadcrumbList')
  expect(list).toContain('id="course-photo"')
  expect(list).toContain('href="#course-photo-level-1"')
  expect(list).toContain('id="course-photo-level-1"')
  expect(list).toContain('id="course-composition"')
  expect(list).toContain('href="/grammar/frame/"')
  expect(list).toContain('href="/grammar/photo-aperture/"')
  // На карточке — короткое название без выделений, полное — в подсказке ссылки
  expect(list).toContain('title="Диафрагма и свет"')
  expect(list).toContain('class="hand-note card-example" data-tone="text">Первый пример</p>')
  expect(list).not.toContain('Второй пример')
  expect(list).not.toContain('Только в черновике')

  const response = await app.request(publicArticle, { headers: { Host: 'untrusted.example' } })
  expect(response.status).toBe(200)
  expect(response.headers.get('content-type')).toContain('text/html')
  expect(response.headers.get('cache-control')).toBe('public, no-cache')
  expect(response.headers.get('content-security-policy')).toMatch(/^default-src 'none'/)
  expect(response.headers.get('content-security-policy')).toContain("script-src 'self';")
  expect(response.headers.get('x-robots-tag')).toBeNull()
  const markup = await response.text()
  expect(markup).toContain(`rel="canonical" href="${testOrigins.learn}/grammar/photo-aperture/"`)
  expect(markup).toContain(`name="description" content="${description}"`)
  expect(markup).toContain(`property="og:title" content="${headline} — `)
  expect(markup).toContain(`<title>${headline} — `)
  expect(markup).toContain('<h1 id="reference-title">Диафрагма <mark>и свет</mark></h1>')
  const linkedData = markup.match(/<script type="application\/ld\+json">([^<]+)<\/script>/)?.[1]
  expect(JSON.parse(linkedData ?? 'null')).toMatchObject({
    '@graph': [
      { '@type': 'Article', headline, description },
      {
        '@type': 'BreadcrumbList',
        itemListElement: expect.arrayContaining([
          expect.objectContaining({ name: 'Справочник' }),
          expect.objectContaining({ name: headline }),
        ]),
      },
    ],
  })
  expect(markup.match(/<script[\s>]/g)).toHaveLength(2)
  expect(markup).toContain('<script src="/grammar/reference.js" defer></script>')
  expect(markup).toContain('<strong>Диафрагма</strong>')
  expect(markup).toContain('&lt;script&gt;лишний текст&lt;/script&gt;')
  expect(markup).toContain('type="radio"')
  expect(markup).toContain('<summary>Проверить ответ</summary>')
  expect(markup).toContain('<strong>Правильный ответ:</strong> f/2')
  expect(markup).toContain('class="stamp" data-tone="success" data-size="small"')
  expect(markup).toContain('<div class="paper-sheet formula" data-rule="lined"')
  expect(markup).toContain('<div class="article-sample" aria-hidden="true">')
  // Шапка и подвал — разметка миксинов learn-header и learn-footer, общих с кабинетом
  expect(markup).toContain('<header class="site-header">')
  // Шапка не липкая (sticky: false): атрибута нет у тега, хотя правило [data-sticky] есть в CSS
  expect(markup).not.toMatch(/<header class="site-header"[^>]*data-sticky/)
  expect(markup).toContain('<div class="container top" data-part="bar">')
  expect(markup).toContain('data-size="medium">')
  expect(markup).toContain('<span data-part="name">Фотошкола</span>')
  expect(markup).toContain('<div class="container" data-part="legal">')
  expect(markup).toContain('<ul data-part="contacts" role="list" aria-label="Контакты">')
  // В подвале логотип тот же, что в шапке, а не голое имя абзацем
  expect(markup).not.toContain('<p class="brand-name">')
  expect(markup).toContain(`href="${testOrigins.learn}/">Главная</a>`)
  expect(markup).toContain(`href="${testOrigins.learn}/courses">Курсы</a>`)
  // Меню то же, что в кабинете: «Прогресс» есть всегда, «Справочник» — текущий раздел
  expect(markup).toContain(`href="${testOrigins.learn}/progress">Прогресс</a>`)
  expect(markup).toContain(
    `href="${testOrigins.learn}/login" class="ref-button" data-variant="secondary">Войти</a>`,
  )
  expect(markup).toContain('href="tel:+79001234567" aria-label="Позвонить: +7 900 123-45-67"')
  expect(markup).toContain('href="mailto:info@example.test" aria-label="Написать на почту:')
  expect(markup).toContain('href="https://t.me/example" aria-label="Telegram"')
  expect(markup).toContain('<address>Пермь, Советская, 1</address>')
  expect(markup).toContain('href="https://example.test/privacy">Политика конфиденциальности</a>')
  expect(markup).toContain('href="/learn-reference-fonts.css"')
  expect(markup).toContain('--learn-note-style:normal')
  expect(markup).toContain('aria-label="Темы курса"')
  expect(markup).toContain('href="/grammar/photo-aperture/" aria-current="page"')
  expect(markup).toContain('href="/grammar/depth/"')
  expect(markup).toContain('aria-controls="reference-topics" aria-expanded="true"')
  expect(markup).toContain('aria-controls="reference-outline" aria-expanded="true"')
  expect(markup).toMatch(/href="#section-1">.*>01<\/span> Отверстие<\/a>/)
  expect(markup).toContain('<section id="section-1">')
  expect(markup).toMatch(
    /data-shape="tab">№ 02 · Начальный<\/span><\/header>\s*<div>\s*<a class="card-title" href="\/grammar\/frame\/" title="Кадрирование">Кадрирование/,
  )
  expect(markup).not.toContain('href="/grammar/horizon/"')
  expect(markup).toContain('href="/grammar/shutter-speed/"')
  expect(markup).not.toContain('href="/grammar/unpublished/"')
  expect(markup).toContain(`href="${testOrigins.learn}/courses/photo"`)
  expect(markup).toContain(`href="${testOrigins.learn}/courses/photo/lessons/ref"`)
  expect(markup).toContain('Урок по теме: «Свет»')
  expect(markup).not.toContain('/lessons/closed')
  expect(markup).toContain(`href="${testOrigins.learn}/courses/photo/test"`)

  const script = await app.request(`${publicRoot}/grammar/reference.js`)
  expect(script.status).toBe(200)
  expect(script.headers.get('content-type')).toBe('text/javascript; charset=utf-8')
  expect(script.headers.get('x-content-type-options')).toBe('nosniff')

  const depth = await app.request(`${publicRoot}/grammar/depth`)
  expect(await depth.text()).not.toContain('Урок по теме')
  const frame = await app.request(`${publicRoot}/grammar/frame`)
  expect(await frame.text()).not.toContain('Пройти тест')

  const guests = learnReferenceRoutes({
    db,
    appUrl: `${testOrigins.learn}/`,
    siteUrl: 'https://example.test',
    accountsEnabled: false,
  })
  const guestMarkup = await (await guests.request('/grammar')).text()
  expect(guestMarkup).not.toContain('>Войти</a>')
  const tag = response.headers.get('etag')
  expect(tag).toBeTruthy()
  expect(
    (await app.request(publicArticle, { headers: { 'If-None-Match': tag ?? '' } })).status,
  ).toBe(304)
  expect((await app.request(publicArticle, { method: 'HEAD' })).status).toBe(200)
  expect((await app.request(`${publicRoot}/grammar/unpublished`)).status).toBe(404)

  const sitemap = await app.request(`${publicRoot}/sitemap.xml`)
  expect(sitemap.headers.get('content-type')).toContain('application/xml')
  const xml = await sitemap.text()
  expect(xml).toContain(`<loc>${testOrigins.learn}/grammar/</loc>`)
  expect(xml).toContain(`<loc>${testOrigins.learn}/grammar/photo-aperture/</loc>`)
  expect(xml).not.toContain('unpublished')
  const robots = await app.request(`${publicRoot}/robots.txt`)
  expect(await robots.text()).toContain(`Sitemap: ${testOrigins.learn}/sitemap.xml`)

  const courses = '/api/learn/app/courses'
  expect(await (await app.request(`${courses}/photo`)).json()).toMatchObject({
    hasReference: true,
    referenceArticleCount: 3,
    placementQuestionCount: 1,
  })
  expect(await (await app.request(courses)).json()).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ slug: 'photo', referenceArticleCount: 3 }),
      expect.objectContaining({ slug: 'composition', referenceArticleCount: 2 }),
    ]),
  )
  expect(await (await app.request(`${courses}/second`)).json()).not.toHaveProperty('hasReference')
  expect(await (await app.request(`${courses}/second/lessons/ref`)).json()).toMatchObject({
    referenceSlug: 'photo-aperture',
  })
  expect(await (await app.request(`${courses}/photo/lessons/draft-ref`)).json()).not.toHaveProperty(
    'referenceSlug',
  )
  expect((await app.request(`${courses}/photo/lessons/closed`)).status).toBe(403)
})

it('разделяет права на черновик и публикацию, сохраняет черновик после снятия', async () => {
  const api = await createTestApiForTest({ learnEnabled: true })
  const { app } = api
  await importLearnCourses(api.db, api.demoSiteId, [photo, otherCourse])
  const { headers: editor } = await api.loginAs('editor')
  const { headers: client } = await api.loginAs('client')
  const { token } = await api.createToken(api.demoSiteId, 'Тестовый автор статей', {
    publish: true,
  })
  const bearer = { authorization: `Bearer ${token}` }
  const root = admin(api)
  const path = `${root}/photo-aperture`
  const payload = { key: 'photo-aperture', content: body }
  expect((await app.request(root)).status).toBe(401)
  expect(
    (await request(api, root, 'POST', { ...editor, origin: 'https://foreign.example' }, payload))
      .status,
  ).toBe(403)
  expect((await request(api, root, 'POST', bearer, payload)).status).toBe(201)
  expect((await request(api, admin(api, 'second'), 'POST', editor, payload)).status).toBe(409)
  expect((await request(api, `${admin(api, 'second')}/photo-aperture`, 'GET', editor)).status).toBe(
    404,
  )
  expect(
    (await request(api, `${admin(api, 'second')}/photo-aperture/publish`, 'POST', editor)).status,
  ).toBe(404)
  expect((await request(api, path, 'GET', bearer)).status).toBe(200)
  expect(await (await request(api, root, 'GET', editor)).json()).toMatchObject([
    { key: 'photo-aperture', published: false, updatedAt: expect.any(String) },
  ])
  expect((await request(api, `${path}/publish`, 'POST', bearer)).status).toBe(403)
  expect((await request(api, `${path}/publish`, 'POST', editor)).status).toBe(200)
  const oldPublishedAt = new Date('2026-01-02T03:04:05.000Z')
  await api.db
    .update(learnReferenceArticles)
    .set({ updatedAt: null, publishedAt: oldPublishedAt })
    .where(eq(learnReferenceArticles.key, 'photo-aperture'))
  expect(await (await request(api, root, 'GET', client)).json()).toMatchObject([
    {
      key: 'photo-aperture',
      published: true,
      changed: false,
      updatedAt: oldPublishedAt.toISOString(),
      publicUrl: `${testOrigins.learn}/grammar/photo-aperture/`,
    },
  ])
  const edit = { content: { ...body, title: 'Изменённый черновик' } }
  // Токен пишет черновик только с версией из чтения
  expect((await request(api, path, 'PUT', bearer, edit)).status).toBe(428)
  const { version } = (await (await request(api, path, 'GET', bearer)).json()) as {
    version: string
  }
  expect((await request(api, `${path}?version=${version}`, 'PUT', bearer, edit)).status).toBe(200)
  const [edited] = z
    .array(z.object({ updatedAt: z.iso.datetime() }).loose())
    .parse(await (await request(api, root, 'GET', editor)).json())
  expect(edited).toMatchObject({ published: true, changed: true })
  expect(Date.parse(edited?.updatedAt ?? '')).toBeGreaterThan(oldPublishedAt.getTime())
  expect(await (await app.request(publicArticle)).text()).not.toContain('Изменённый черновик')
  expect((await request(api, `${path}/unpublish`, 'POST', bearer)).status).toBe(403)
  expect((await request(api, `${path}/unpublish`, 'POST', client)).status).toBe(200)
  expect((await app.request(publicArticle)).status).toBe(404)
  expect(await (await request(api, path, 'GET', bearer)).json()).toMatchObject({
    draft: { title: 'Изменённый черновик' },
    published: null,
  })
  expect((await request(api, `${path}/publish`, 'POST', editor)).status).toBe(200)
  expect(await (await app.request(publicArticle)).text()).toContain('Изменённый черновик')
})

it('сверяет версию черновика статьи при сохранении и публикации', async () => {
  const api = await createTestApiForTest({ learnEnabled: true })
  await importLearnCourses(api.db, api.demoSiteId, [photo])
  const { headers: owner } = await api.loginAs('owner')
  const root = admin(api)
  const path = `${root}/photo-aperture`
  expect(
    (await request(api, root, 'POST', owner, { key: 'photo-aperture', content: body })).status,
  ).toBe(201)
  const read = async () =>
    (await (await request(api, path, 'GET', owner)).json()) as { version: string }
  const { version: opened } = await read()
  const save = (title: string, version: string) =>
    request(api, `${path}?version=${version}`, 'PUT', owner, { content: { ...body, title } })

  const first = await save('Первая вкладка', opened)
  expect(first.status).toBe(200)
  const { version: next } = (await first.json()) as { version: string }
  expect(next).toBe((await read()).version)
  // Вторая вкладка (или агент) открыла статью раньше: 409, черновик первой цел
  const stale = await save('Вторая вкладка', opened)
  expect(stale.status).toBe(409)
  expect(await stale.json()).toMatchObject({ error: { code: 'draft_changed' } })
  // Публикация с прежней версией не выпускает черновик, которого человек не видел
  expect((await request(api, `${path}/publish?version=${opened}`, 'POST', owner)).status).toBe(409)
  expect(await (await request(api, path, 'GET', owner)).json()).toMatchObject({
    draft: { title: 'Первая вкладка' },
    published: null,
  })
  expect((await request(api, `${path}/publish?version=${next}`, 'POST', owner)).status).toBe(200)
})

it('возвращает 404 на маршрутах справочника при выключенном Learn', async () => {
  const api = await createTestApiForTest({ learnEnabled: false })
  for (const path of [
    publicArticle,
    `${publicRoot}/grammar`,
    `${publicRoot}/sitemap.xml`,
    `${publicRoot}/robots.txt`,
    admin(api),
  ]) {
    expect((await api.app.request(path)).status).toBe(404)
  }
})
