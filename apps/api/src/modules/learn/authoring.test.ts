import {
  draftVersion,
  LearnCabinetCatalog,
  LearnCourse,
  type LearnLessonContent,
} from '@averra/schema'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { learnAttempts, learnLessons, learnProgress } from '../../db/schema'
import { createTestApi, type TestApi } from '../../testing'
import { importLearnCourses } from './import'
import { learnProgressRepo } from './progress-repo'
import { insertStudents } from './student-fixtures'

const lesson = (title: string): LearnLessonContent => ({
  title,
  blocks: [
    {
      id: 'task',
      type: 'exercise',
      props: {
        id: 'answer',
        type: 'choice',
        prompt: 'I ___ ready.',
        options: ['am', 'is'],
        answer: 0,
      },
    },
  ],
})
const course = { title: 'Английский', description: '', exerciseSets: ['basic'] }
const unit = { title: 'Начало', description: '' }
const question = {
  id: 'q1',
  level: 'A1',
  skill: 'grammar',
  prompt: 'I ___ a student.',
  options: ['am', 'is', 'are'],
  answer: 0,
}

describe('авторинг курсов', () => {
  let api: TestApi
  let root: string
  let owner: Record<string, string>
  let editor: Record<string, string>
  let client: Record<string, string>

  beforeAll(async () => {
    api = await createTestApi({ learnEnabled: true })
    root = `/api/sites/${api.demoSiteId}/learn/courses`
    owner = (await api.loginAs('owner')).headers
    editor = (await api.loginAs('editor')).headers
    client = (await api.loginAs('client')).headers
  })

  afterAll(async () => api?.close())

  function request(path: string, method = 'GET', body?: unknown, who = owner) {
    const headers = new Headers(who)
    if (body !== undefined) headers.set('content-type', 'application/json')
    return api.app.request(`${root}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  }

  async function create(slug: string, who = owner) {
    expect((await request('', 'POST', { slug, content: course }, who)).status).toBe(201)
    expect(
      (await request(`/${slug}/units`, 'POST', { id: 'first', content: unit }, who)).status,
    ).toBe(201)
    expect(
      (await request(`/${slug}/units/first`, 'PUT', { content: unit, access: 'free' }, who)).status,
    ).toBe(200)
  }

  const publicCourse = (slug: string, subpath = '') =>
    api.app.request(`/api/learn/app/courses/${slug}${subpath}`)

  it('сохраняет категорию в черновике и отдаёт её в каталоге после публикации', async () => {
    const slug = 'categorized'
    const path = `/${slug}`
    const catalogCourse = async () => {
      const response = await api.app.request('/api/learn/app/courses')
      expect(response.status).toBe(200)
      return LearnCabinetCatalog.parse(await response.json()).find((course) => course.slug === slug)
    }
    const save = (category: string) => request(path, 'PUT', { content: { ...course, category } })
    await create(slug)
    expect((await save('  Для работы  ')).status).toBe(200)
    expect(await (await request(path)).json()).toMatchObject({
      draft: { category: 'Для работы' },
    })
    expect(await catalogCourse()).toBeUndefined()
    expect((await request(`${path}/publish`, 'POST')).status).toBe(200)
    expect(await catalogCourse()).toMatchObject({ description: '', category: 'Для работы' })

    const invalid = await save('а'.repeat(41))
    expect(invalid.status).toBe(400)
    expect(await invalid.json()).toMatchObject({
      error: { issues: [{ path: 'content.category' }] },
    })
    expect((await save('  ')).status).toBe(200)
    expect(await catalogCourse()).toMatchObject({ category: 'Для работы' })
    expect((await request(`${path}/publish`, 'POST')).status).toBe(200)
    const cleared = await catalogCourse()
    expect(cleared).toMatchObject({ slug })
    expect(cleared).not.toHaveProperty('category')
  })

  it('даёт токену сайта читать и сохранять банк с правом на черновики курса', async () => {
    const slug = 'placement-draft'
    const path = `/${slug}/placement`
    const { token } = await api.createToken()
    const bearer = { authorization: `Bearer ${token}` }
    const payload = { questions: [question] }
    await create(slug)
    expect(await (await request(`/${slug}`)).json()).toMatchObject({ hasPlacement: false })

    const missing = await request(path, 'GET', undefined, bearer)
    expect(missing.status).toBe(404)
    expect(await missing.json()).toMatchObject({ error: { message: 'У курса нет теста уровня' } })
    expect((await request(path, 'PUT', payload, editor)).status).toBe(403)
    // Токен без версии банк не пишет; нового банка ещё нет — версия «пусто»
    expect((await request(path, 'PUT', payload, bearer)).status).toBe(428)
    const empty = draftVersion(null)
    expect((await request(`${path}?version=${empty}`, 'PUT', payload, bearer)).status).toBe(200)
    // Банк появился: та же версия «пусто» уже не подходит, ничего не затёрто
    const late = await request(`${path}?version=${empty}`, 'PUT', { questions: [] }, bearer)
    expect(late.status).toBe(409)
    for (const who of [editor, bearer]) {
      const response = await request(path, 'GET', undefined, who)
      expect(response.status).toBe(200)
      expect(await response.json()).toEqual({
        draft: [question],
        published: null,
        version: expect.any(String),
      })
    }
  })

  it('отделяет черновики, публикует на трёх уровнях и возвращает исторический снимок в черновик', async () => {
    const slug = 'history'
    await create(slug)
    expect(
      (
        await request(
          `/${slug}/units/first/lessons`,
          'POST',
          { id: 'idea', content: lesson('Первая версия') },
          editor,
        )
      ).status,
    ).toBe(201)
    expect((await request(`/${slug}/placement`, 'PUT', { questions: [question] })).status).toBe(200)
    expect(await (await request(`/${slug}`)).json()).toMatchObject({
      hasPlacement: true,
      placementHasChanges: true,
    })
    expect((await request(`/${slug}/lessons/idea/publish`, 'POST', undefined, editor)).status).toBe(
      200,
    )
    expect((await publicCourse(slug)).status).toBe(404)
    expect((await request(`/${slug}/publish`, 'POST', undefined, client)).status).toBe(200)
    expect(await (await publicCourse(slug, '/lessons/idea')).json()).toMatchObject({
      title: 'Первая версия',
    })
    expect(await (await publicCourse(slug, '/placement')).json()).toEqual({ questions: [question] })
    expect(await (await request(`/${slug}`)).json()).toMatchObject({ placementHasChanges: false })

    const lessonPath = `/${slug}/lessons/idea`
    const unitPath = `/${slug}/units/first`
    async function firstRevision(path: string) {
      return (await request(`${path}/revisions`)).json() as Promise<
        { id: string; version: number; author: string | null }[]
      >
    }
    const [oldLesson] = await firstRevision(lessonPath)
    const [oldUnit] = await firstRevision(unitPath)
    const [oldCourse] = await firstRevision(`/${slug}`)
    if (!oldLesson || !oldUnit || !oldCourse) throw new Error('Нет опубликованной версии')
    expect(oldLesson).toMatchObject({ version: 1, author: 'Тестовый editor' })
    expect(await (await request(`${unitPath}/revisions/${oldUnit.id}`)).json()).toMatchObject({
      content: { type: 'unit', access: 'free' },
    })

    expect(
      (await request(lessonPath, 'PUT', { content: lesson('Вторая версия') }, editor)).status,
    ).toBe(200)
    expect(
      (
        await request(unitPath, 'PUT', {
          content: { ...unit, title: 'Изменённый юнит' },
          access: 'free',
        })
      ).status,
    ).toBe(200)
    expect(
      (await request(`/${slug}`, 'PUT', { content: { ...course, title: 'Новое название курса' } }))
        .status,
    ).toBe(200)
    expect((await request(`/${slug}/placement`, 'PUT', { questions: [] })).status).toBe(200)
    expect(await (await request(`/${slug}`)).json()).toMatchObject({
      hasPlacement: true,
      placementHasChanges: true,
    })
    expect(await (await publicCourse(slug, '/lessons/idea')).json()).toMatchObject({
      title: 'Первая версия',
    })
    expect((await request(`${unitPath}/publish`, 'POST')).status).toBe(200)
    expect(await (await publicCourse(slug)).json()).toMatchObject({
      title: course.title,
      units: [{ title: 'Изменённый юнит', lessons: [{ title: 'Вторая версия' }] }],
    })
    expect((await publicCourse(slug, '/placement')).status).toBe(200)

    expect((await request(`/${slug}/publish`, 'POST')).status).toBe(200)
    expect((await publicCourse(slug, '/placement')).status).toBe(404)
    expect(await (await request(`/${slug}`)).json()).toMatchObject({
      hasPlacement: false,
      placementHasChanges: false,
    })
    expect(
      (await request(`${lessonPath}/revisions/${oldCourse.id}/restore`, 'POST', undefined, editor))
        .status,
    ).toBe(404)
    expect(
      (await request(`${lessonPath}/revisions/${oldLesson.id}/restore`, 'POST', undefined, editor))
        .status,
    ).toBe(200)
    // Возврат курса и юнита возвращает и доступ, поэтому редактору он закрыт
    for (const path of [
      `${unitPath}/revisions/${oldUnit.id}/restore`,
      `/${slug}/revisions/${oldCourse.id}/restore`,
    ]) {
      expect((await request(path, 'POST', undefined, editor)).status).toBe(403)
    }
    expect((await request(`${unitPath}/revisions/${oldUnit.id}/restore`, 'POST')).status).toBe(200)
    // Банк из снимка возвращается только при версии банка, которую видел человек
    const { placementVersion } = (await (await request(`/${slug}`)).json()) as {
      placementVersion: string
    }
    const restoredCourse = await request(
      `/${slug}/revisions/${oldCourse.id}/restore?bankVersion=${placementVersion}`,
      'POST',
    )
    expect(restoredCourse.status).toBe(200)
    expect(await restoredCourse.json()).toMatchObject({ ok: true, placement: 'restored' })
    expect(await (await request(lessonPath, 'GET', undefined, editor)).json()).toMatchObject({
      draft: { title: 'Первая версия' },
      published: { title: 'Вторая версия' },
    })
    expect(await (await request(`/${slug}`)).json()).toMatchObject({
      draft: { title: course.title },
      published: { title: 'Новое название курса' },
      units: [{ draft: unit, published: { title: 'Изменённый юнит' } }],
    })
    expect(await (await request(`/${slug}/placement`)).json()).toEqual({
      draft: [question],
      published: null,
      version: expect.any(String),
    })
    expect((await request(`/${slug}/publish`, 'POST')).status).toBe(200)
    expect((await request(`/${slug}/publish`, 'POST')).status).toBe(200)
    expect((await firstRevision(lessonPath)).map(({ version }) => version)).toEqual([3, 2, 1])
    expect(await (await publicCourse(slug, '/placement')).json()).toEqual({ questions: [question] })
  })

  it('возвращает пути полей и проверяет наборы упражнений до публикации', async () => {
    const slug = 'validation'
    await create(slug, client)
    const createLesson = `/${slug}/units/first/lessons`
    const invalid = await request(createLesson, 'POST', {
      id: 'question',
      content: {
        title: 'Неверный вариант',
        blocks: [
          {
            id: 'q',
            type: 'exercise',
            props: { id: 'q', type: 'choice', prompt: 'Выбери', options: ['A', 'B'], answer: 2 },
          },
        ],
      },
    })
    expect(invalid.status).toBe(400)
    expect(await invalid.json()).toMatchObject({
      error: { issues: [{ path: 'content.blocks.0.props.answer' }] },
    })
    const speaking = {
      title: 'Произношение',
      blocks: [
        {
          id: 'say',
          type: 'exercise',
          props: { id: 'speak', type: 'speak', phrase: 'I am ready.' },
        },
      ],
    }
    const set = await request(createLesson, 'POST', { id: 'speaking', content: speaking })
    expect(set.status).toBe(409)
    expect(await set.json()).toMatchObject({
      error: { issues: [{ path: 'content.blocks.0.props.type' }] },
    })
    expect((await request(`/${slug}/publish`, 'POST')).status).toBe(200)
    expect(
      (
        await request(`/${slug}`, 'PUT', {
          content: { ...course, exerciseSets: ['basic', 'language'] },
        })
      ).status,
    ).toBe(200)
    expect(
      (await request(createLesson, 'POST', { id: 'speaking', content: speaking }, editor)).status,
    ).toBe(201)
    expect(
      (await request(`/${slug}/lessons/speaking/publish`, 'POST', undefined, editor)).status,
    ).toBe(409)
    expect((await request(`/${slug}/publish`, 'POST')).status).toBe(200)
    expect((await publicCourse(slug, '/lessons/speaking')).status).toBe(200)
  })

  it('держит порядок и доступ в черновике, сохраняет прогресс и историю при удалении', async () => {
    const slug = 'ordering'
    await create(slug)
    expect(
      (
        await request(`/${slug}/units`, 'POST', {
          id: 'second',
          content: { ...unit, title: 'Дальше' },
        })
      ).status,
    ).toBe(201)
    for (const id of ['one', 'two']) {
      expect(
        (await request(`/${slug}/units/first/lessons`, 'POST', { id, content: lesson(id) })).status,
      ).toBe(201)
    }
    expect((await request(`/${slug}/publish`, 'POST')).status).toBe(200)
    expect((await request(`/${slug}/unit-order`, 'PUT', { ids: ['second'] })).status).toBe(409)
    expect((await request(`/${slug}/unit-order`, 'PUT', { ids: ['second', 'first'] })).status).toBe(
      200,
    )
    expect(
      (await request(`/${slug}/units/first/lesson-order`, 'PUT', { ids: ['two', 'one'] })).status,
    ).toBe(200)
    expect(
      (await request(`/${slug}/units/first`, 'PUT', { content: unit, access: 'locked' })).status,
    ).toBe(200)
    expect(await (await request(`/${slug}`)).json()).toMatchObject({
      units: [
        { key: 'second' },
        { key: 'first', lessons: [{ id: 'two', effectiveDraftAccess: 'locked' }, { id: 'one' }] },
      ],
    })
    expect(await (await publicCourse(slug)).json()).toMatchObject({
      units: [
        { id: 'first', lessons: [{ id: 'one', access: 'free' }, { id: 'two' }] },
        { id: 'second' },
      ],
    })
    expect((await request(`/${slug}/units/first/publish`, 'POST')).status).toBe(200)
    expect(await (await publicCourse(slug)).json()).toMatchObject({
      units: [
        { id: 'first', lessons: [{ id: 'two', access: 'locked' }, { id: 'one' }] },
        { id: 'second' },
      ],
    })
    expect((await publicCourse(slug, '/lessons/one')).status).toBe(403)
    expect((await request(`/${slug}/lessons/one/access`, 'PUT', { access: 'free' })).status).toBe(
      200,
    )
    expect((await request(`/${slug}/lessons/one/publish`, 'POST')).status).toBe(200)
    expect((await publicCourse(slug, '/lessons/one')).status).toBe(200)
    expect(
      (await request(`/${slug}/lessons/one/access`, 'PUT', { access: 'inherit' })).status,
    ).toBe(200)
    expect((await request(`/${slug}/publish`, 'POST')).status).toBe(200)
    expect((await publicCourse(slug, '/lessons/one')).status).toBe(403)
    expect(await (await publicCourse(slug)).json()).toMatchObject({
      units: [{ id: 'second' }, { id: 'first' }],
    })

    const now = new Date()
    const [student] = await insertStudents(api.db, [
      {
        siteId: api.demoSiteId,
        email: 'history@example.test',
        name: 'Ученик',
        consentAt: now,
        consentText: 'Согласие',
        consentPolicyUrl: 'https://example.test/privacy',
      },
    ])
    const [stored] = await api.db.select().from(learnLessons).where(eq(learnLessons.key, 'one'))
    if (!student || !stored) throw new Error('Нет данных для проверки прогресса')
    await api.db
      .insert(learnProgress)
      .values({ studentId: student.id, lessonId: stored.id, score: 1, completedAt: '2026-11-29' })
    await api.db.insert(learnAttempts).values({
      studentId: student.id,
      lessonId: stored.id,
      id: crypto.randomUUID(),
      exercise: 'answer',
      answer: 0,
      correct: true,
      answeredAt: now,
    })

    expect((await request(`/${slug}/lessons/two`, 'DELETE')).status).toBe(200)
    expect((await request(`/${slug}/units/first`, 'DELETE')).status).toBe(200)
    expect((await request(`/${slug}/lessons/one/publish`, 'POST')).status).toBe(404)
    expect((await request(`/${slug}/units`, 'POST', { id: 'first', content: unit })).status).toBe(
      409,
    )
    await importLearnCourses(api.db, api.demoSiteId, [
      LearnCourse.parse({
        slug,
        content: course,
        units: [
          {
            id: 'first',
            content: unit,
            access: 'free',
            lessons: [{ id: 'one', content: lesson('Импорт') }],
          },
        ],
      }),
    ])
    expect((await publicCourse(slug, '/lessons/one')).status).toBe(404)
    expect(await (await request(`/${slug}`)).json()).toMatchObject({ units: [{ key: 'second' }] })
    expect(await (await request(`/${slug}/lessons/one/revisions`)).json()).toMatchObject([
      { version: 4 },
      { version: 3 },
      { version: 2 },
      { version: 1 },
    ])
    const saved = await learnProgressRepo(api.db, 30).export(api.demoSiteId, student.id, now)
    expect(saved?.state.courses[slug]?.lessons.one).toEqual({ score: 1, completedAt: '2026-11-29' })
    expect(saved?.attempts).toMatchObject([{ lesson: 'one', exercise: 'answer', correct: true }])
  })

  it('разделяет права редактора, администратора и токена с полными правами на страницы', async () => {
    const slug = 'rights'
    await create(slug)
    const { token } = await api.createToken(api.demoSiteId, 'Автор', {
      publish: true,
      delete: true,
    })
    const bearer = { authorization: `Bearer ${token}` }
    const lessonPath = `/${slug}/lessons/idea`
    expect(
      (
        await request(
          `/${slug}/units/first/lessons`,
          'POST',
          { id: 'idea', content: lesson('Черновик') },
          bearer,
        )
      ).status,
    ).toBe(201)
    expect((await request(lessonPath, 'GET', undefined, bearer)).status).toBe(200)
    // Токен пишет урок только с ревизией из чтения
    expect(
      (await request(lessonPath, 'PUT', { content: lesson('Правка токена') }, bearer)).status,
    ).toBe(428)
    const { draftRevision } = (await (
      await request(lessonPath, 'GET', undefined, bearer)
    ).json()) as { draftRevision: number }
    expect(
      (
        await request(
          lessonPath,
          'PUT',
          { content: lesson('Правка токена'), revision: draftRevision },
          bearer,
        )
      ).status,
    ).toBe(200)
    expect(
      (await request(`/${slug}/units`, 'POST', { id: 'from-token', content: unit }, bearer)).status,
    ).toBe(201)
    expect(
      (await request(`/${slug}/units`, 'POST', { id: 'no', content: unit }, editor)).status,
    ).toBe(403)
    expect((await request('', 'POST', { slug: 'no', content: course }, editor)).status).toBe(403)
    for (const who of [editor, bearer]) {
      expect((await request(`/${slug}/publish`, 'POST', undefined, who)).status).toBe(403)
      expect((await request(`/${slug}/units/first/publish`, 'POST', undefined, who)).status).toBe(
        403,
      )
      expect((await request(lessonPath, 'DELETE', undefined, who)).status).toBe(403)
      expect((await request(`${lessonPath}/access`, 'PUT', { access: 'free' }, who)).status).toBe(
        403,
      )
    }
    expect((await request(`${lessonPath}/publish`, 'POST', undefined, bearer)).status).toBe(403)
    expect((await request(`${lessonPath}/publish`, 'POST', undefined, editor)).status).toBe(200)
    expect((await request(`/${slug}/publish`, 'POST', undefined, client)).status).toBe(200)
    const learn = root.replace('/courses', '')
    expect((await api.app.request(`${learn}/students`, { headers: bearer })).status).toBe(403)
    const foreign = await api.createSite()
    expect(
      (await api.app.request(root.replace(api.demoSiteId, foreign), { headers: bearer })).status,
    ).toBe(404)
  })

  it('публикация урока редактором применяет закрытие, а открытие оставляет владельцу', async () => {
    const slug = 'access-draft'
    await create(slug)
    // Второй юнит закрыт по умолчанию, первый открыт в create()
    expect((await request(`/${slug}/units`, 'POST', { id: 'second', content: unit })).status).toBe(
      201,
    )
    for (const [unitKey, id] of [
      ['first', 'gated'],
      ['second', 'opened'],
    ] as const) {
      expect(
        (
          await request(`/${slug}/units/${unitKey}/lessons`, 'POST', {
            id,
            content: lesson('Черновик'),
          })
        ).status,
      ).toBe(201)
    }
    expect((await request(`/${slug}/publish`, 'POST')).status).toBe(200)
    const stored = async (key: string) =>
      (await api.db.select().from(learnLessons).where(eq(learnLessons.key, key)))[0]
    const editAndPublish = async (key: string) => {
      const path = `/${slug}/lessons/${key}`
      expect(
        (await request(path, 'PUT', { content: lesson('Правка редактора') }, editor)).status,
      ).toBe(200)
      expect((await request(`${path}/publish`, 'POST', undefined, editor)).status).toBe(200)
    }

    // Урок наследует открытый юнит, владелец его закрыл: правка редактора не уходит открытой
    expect(await (await publicCourse(slug, '/lessons/gated')).json()).toMatchObject({
      title: 'Черновик',
    })
    expect(
      (await request(`/${slug}/lessons/gated/access`, 'PUT', { access: 'locked' })).status,
    ).toBe(200)
    await editAndPublish('gated')
    expect(await stored('gated')).toMatchObject({
      access: 'locked',
      draftAccess: null,
      published: { title: 'Правка редактора' },
    })
    expect((await publicCourse(slug, '/lessons/gated')).status).toBe(403)
    const editorView = await request(`/${slug}/lessons/gated`, 'GET', undefined, editor)
    expect(await editorView.json()).toMatchObject({ effectiveAccess: 'locked' })

    // Открытие ждёт владельца: публикация редактора доступ не меняет
    expect(
      (await request(`/${slug}/lessons/opened/access`, 'PUT', { access: 'free' })).status,
    ).toBe(200)
    await editAndPublish('opened')
    expect(await stored('opened')).toMatchObject({
      access: null,
      draftAccess: 'free',
      published: { title: 'Правка редактора' },
    })
    expect((await publicCourse(slug, '/lessons/opened')).status).toBe(403)
    expect((await request(`/${slug}/lessons/opened/publish`, 'POST')).status).toBe(200)
    expect(await stored('opened')).toMatchObject({ access: 'free', draftAccess: null })
  })

  it('меняет доступ и публикует выбранные юниты одним действием с историей', async () => {
    const slug = 'bulk'
    const path = `/${slug}`
    await create(slug)
    for (const id of ['second', 'third']) {
      expect(
        (await request(`${path}/units`, 'POST', { id, content: { ...unit, title: id } })).status,
      ).toBe(201)
    }
    for (const id of ['first', 'second', 'third']) {
      expect(
        (
          await request(
            `${path}/units/${id}/lessons`,
            'POST',
            { id, content: lesson(`Урок ${id}`) },
            editor,
          )
        ).status,
      ).toBe(201)
    }
    expect((await request(`${path}/publish`, 'POST')).status).toBe(200)
    const { token } = await api.createToken(api.demoSiteId, 'Пакет публикаций', { publish: true })
    const ids = ['first', 'second']
    for (const who of [editor, { authorization: `Bearer ${token}` }]) {
      expect(
        (await request(`${path}/unit-access`, 'PUT', { ids, access: 'locked' }, who)).status,
      ).toBe(403)
      expect((await request(`${path}/publish-units`, 'POST', { ids }, who)).status).toBe(403)
    }
    expect(
      (await request(`${path}/unit-access`, 'PUT', { ids: [...ids, 'missing'], access: 'free' }))
        .status,
    ).toBe(404)
    expect(
      (await request(`${path}/unit-access`, 'PUT', { ids: ['first', 'first'], access: 'free' }))
        .status,
    ).toBe(400)
    expect((await request(`${path}/publish-units`, 'POST', { ids: [] })).status).toBe(400)
    expect(await (await request(path)).json()).toMatchObject({
      units: [
        { key: 'first', draftAccess: null, lessons: [{ exerciseCount: 1 }] },
        { key: 'second', draftAccess: null },
        { key: 'third', draftAccess: null },
      ],
    })
    expect(
      (await request(`${path}/unit-access`, 'PUT', { ids, access: 'free' }, client)).status,
    ).toBe(200)
    for (const id of ['first', 'second', 'third']) {
      expect(
        (
          await request(
            `${path}/lessons/${id}`,
            'PUT',
            { content: lesson(`Версия 2 ${id}`) },
            editor,
          )
        ).status,
      ).toBe(200)
    }
    expect(
      (await request(`${path}/publish-units`, 'POST', { ids: [...ids, 'missing'] })).status,
    ).toBe(404)
    expect(await (await publicCourse(slug, '/lessons/first')).json()).toMatchObject({
      title: 'Урок first',
    })
    expect((await publicCourse(slug, '/lessons/second')).status).toBe(403)
    expect((await request(`${path}/publish-units`, 'POST', { ids }, client)).status).toBe(200)
    expect((await request(`${path}/publish-units`, 'POST', { ids }, owner)).status).toBe(200)
    expect(await (await publicCourse(slug)).json()).toMatchObject({
      units: [
        { id: 'first', access: 'free', lessons: [{ title: 'Версия 2 first' }] },
        { id: 'second', access: 'free', lessons: [{ title: 'Версия 2 second' }] },
        { id: 'third', access: 'locked', lessons: [{ title: 'Урок third' }] },
      ],
    })
    for (const target of ['lessons/first', 'lessons/second', 'units/second']) {
      const revisions = await (await request(`${path}/${target}/revisions`)).json()
      expect(revisions).toMatchObject([{ version: 2, author: 'Тестовый client' }, { version: 1 }])
    }
  })

  it('сверяет ревизию черновика урока при сохранении и публикации', async () => {
    const slug = 'revisions'
    await create(slug)
    const lessonPath = `/${slug}/lessons/idea`
    expect(
      (await request(`/${slug}/units/first/lessons`, 'POST', { id: 'idea', content: lesson('А') }))
        .status,
    ).toBe(201)
    const revisionOf = async () =>
      ((await (await request(lessonPath)).json()) as { draftRevision: number }).draftRevision
    const opened = await revisionOf()

    // Первая вкладка сохраняет со своей ревизией, ревизия растёт — ответ называет новую
    const first = await request(lessonPath, 'PUT', { content: lesson('Первая'), revision: opened })
    expect(first.status).toBe(200)
    expect(await first.json()).toEqual({ ok: true, draftRevision: opened + 1 })
    expect(await revisionOf()).toBe(opened + 1)

    // Вторая вкладка открыла урок раньше: 409, черновик первой цел
    const stale = await request(lessonPath, 'PUT', { content: lesson('Вторая'), revision: opened })
    expect(stale.status).toBe(409)
    expect(await stale.json()).toMatchObject({ error: { code: 'draft_changed' } })
    expect(await (await request(lessonPath)).json()).toMatchObject({ draft: { title: 'Первая' } })

    // Публикация с прежней ревизией не выпускает непрочитанный черновик
    const publish = (revision?: number) =>
      request(`${lessonPath}/publish`, 'POST', revision === undefined ? undefined : { revision })
    const refused = await publish(opened)
    expect(refused.status).toBe(409)
    expect(await (await request(lessonPath)).json()).toMatchObject({ published: null })
    expect((await publish(opened + 1)).status).toBe(200)

    // Без ревизии (MCP) — как раньше: сохраняет и публикует текущий черновик
    expect((await request(lessonPath, 'PUT', { content: lesson('Токен') })).status).toBe(200)
    expect(await revisionOf()).toBe(opened + 2)
    expect((await publish()).status).toBe(200)

    // Возврат версии сверяет ревизию так же: свежий черновик коллеги не затирается
    const [version] = (await (await request(`${lessonPath}/revisions`)).json()) as { id: string }[]
    const restorePath = `${lessonPath}/revisions/${version?.id}/restore`
    const outdated = await request(restorePath, 'POST', { revision: opened + 1 }, editor)
    expect(outdated.status).toBe(409)
    expect(await outdated.json()).toMatchObject({ error: { code: 'draft_changed' } })
    expect(await revisionOf()).toBe(opened + 2)
    const restored = await request(restorePath, 'POST', { revision: opened + 2 }, editor)
    expect(restored.status).toBe(200)
    expect(await restored.json()).toEqual({ ok: true, draftRevision: opened + 3 })
  })

  it('сверяет версию черновика юнита и банка теста: чужое сохранение не затирается', async () => {
    const slug = 'unit-versions'
    await create(slug)
    type Outline = { units: { key: string; version: string }[] }
    const unitVersion = async () =>
      ((await (await request(`/${slug}`)).json()) as Outline).units[0]?.version ?? ''
    const opened = await unitVersion()
    const unitPath = (version: string) => `/${slug}/units/first?version=${version}`
    const saveUnit = (title: string, version: string) =>
      request(unitPath(version), 'PUT', { content: { ...unit, title }, access: 'free' })

    const first = await saveUnit('Первая вкладка', opened)
    expect(first.status).toBe(200)
    const { version: next } = (await first.json()) as { version: string }
    expect(next).toBe(await unitVersion())
    const stale = await saveUnit('Вторая вкладка', opened)
    expect(stale.status).toBe(409)
    expect(await stale.json()).toMatchObject({ error: { code: 'draft_changed' } })
    expect(await (await request(`/${slug}`)).json()).toMatchObject({
      units: [{ draft: { title: 'Первая вкладка' } }],
    })
    expect((await saveUnit('Вторая вкладка', next)).status).toBe(200)

    // Банк теста: версия из GET, а без версии — как раньше (MCP старых установок)
    const bank = `/${slug}/placement`
    expect((await request(bank, 'PUT', { questions: [question] })).status).toBe(200)
    const { version } = (await (await request(bank)).json()) as { version: string }
    const changed = { questions: [{ ...question, prompt: 'I ___ a teacher.' }] }
    expect((await request(`${bank}?version=${version}`, 'PUT', changed)).status).toBe(200)
    const outdated = await request(`${bank}?version=${version}`, 'PUT', { questions: [question] })
    expect(outdated.status).toBe(409)
    expect(await (await request(bank)).json()).toMatchObject({ draft: changed.questions })
  })

  it('возврат курса сверяет версии и не стирает банк теста, которого не было в снимке', async () => {
    const slug = 'restore-bank'
    await create(slug)
    type Outline = { draftVersion: string; placementVersion: string }
    const outline = async () => (await (await request(`/${slug}`)).json()) as Outline
    // Версия курса без банка: в снимке placement — null
    expect((await request(`/${slug}/publish`, 'POST')).status).toBe(200)
    const [withoutBank] = (await (await request(`/${slug}/revisions`)).json()) as { id: string }[]
    if (!withoutBank) throw new Error('Нет версии курса')
    const restorePath = (query: string) => `/${slug}/revisions/${withoutBank.id}/restore${query}`

    // После публикации агент сохранил черновик банка
    expect((await request(`/${slug}/placement`, 'PUT', { questions: [question] })).status).toBe(200)
    const seen = await outline()
    const restored = await request(restorePath(`?version=${seen.draftVersion}`), 'POST')
    expect(restored.status).toBe(200)
    expect(await restored.json()).toMatchObject({ ok: true, placement: 'untouched' })
    expect(await (await request(`/${slug}/placement`)).json()).toMatchObject({ draft: [question] })

    // Настройки курса сохранили в другой вкладке: возврат с версией до этого — 409, ничего не записано
    const opened = (await outline()).draftVersion
    const renamed = { content: { ...course, title: 'Другая вкладка' } }
    const saved = await request(`/${slug}?version=${opened}`, 'PUT', renamed)
    expect(saved.status).toBe(200)
    expect(((await saved.json()) as { version: string }).version).toBe(
      (await outline()).draftVersion,
    )
    const staleSave = await request(`/${slug}?version=${opened}`, 'PUT', { content: course })
    expect(staleSave.status).toBe(409)
    const stale = await request(restorePath(`?version=${opened}`), 'POST')
    expect(stale.status).toBe(409)
    expect(await stale.json()).toMatchObject({ error: { code: 'draft_changed' } })
    expect(await (await request(`/${slug}`)).json()).toMatchObject({
      draft: { title: 'Другая вкладка' },
    })

    // Снимок с банком, а банк с тех пор изменили: банк не трогаем и говорим об этом
    expect((await request(`/${slug}/publish`, 'POST')).status).toBe(200)
    const [withBank] = (await (await request(`/${slug}/revisions`)).json()) as { id: string }[]
    const bankSeen = (await outline()).placementVersion
    const changed = [{ ...question, prompt: 'I ___ a teacher.' }]
    expect((await request(`/${slug}/placement`, 'PUT', { questions: changed })).status).toBe(200)
    const kept = await request(
      `/${slug}/revisions/${withBank?.id}/restore?bankVersion=${bankSeen}`,
      'POST',
    )
    expect(kept.status).toBe(200)
    expect(await kept.json()).toMatchObject({ ok: true, placement: 'kept' })
    expect(await (await request(`/${slug}/placement`)).json()).toMatchObject({ draft: changed })

    // Юнит: версия на экране устарела — 409
    type Units = { units: { version: string }[] }
    const unitSeen = ((await (await request(`/${slug}`)).json()) as Units).units[0]?.version
    const [unitRevision] = (await (await request(`/${slug}/units/first/revisions`)).json()) as {
      id: string
    }[]
    const unitRestore = `/${slug}/units/first/revisions/${unitRevision?.id}/restore`
    expect(
      (
        await request(`/${slug}/units/first?version=${unitSeen}`, 'PUT', {
          content: { ...unit, title: 'Правка' },
          access: 'free',
        })
      ).status,
    ).toBe(200)
    expect((await request(`${unitRestore}?version=${unitSeen}`, 'POST')).status).toBe(409)
    const fresh = ((await (await request(`/${slug}`)).json()) as Units).units[0]?.version
    const unitRestored = await request(`${unitRestore}?version=${fresh}`, 'POST')
    expect(unitRestored.status).toBe(200)
    expect(await unitRestored.json()).toMatchObject({ ok: true, version: expect.any(String) })
  })

  it('«Опубликовать правки» с seen: изменённое после просмотра — 409 со списком, ничего не вышло', async () => {
    const slug = 'publish-seen'
    await create(slug)
    const lessons = `/${slug}/units/first/lessons`
    expect((await request(lessons, 'POST', { id: 'one', content: lesson('Первый') })).status).toBe(
      201,
    )
    type Outline = {
      draftVersion: string
      placementVersion: string
      units: {
        key: string
        version: string
        lessons: { id: string; version: string; draftRevision: number }[]
      }[]
    }
    const seenOf = async () => {
      const outline = (await (await request(`/${slug}`)).json()) as Outline
      return {
        course: outline.draftVersion,
        placement: outline.placementVersion,
        units: Object.fromEntries(outline.units.map(({ key, version }) => [key, version])),
        lessons: Object.fromEntries(
          outline.units.flatMap((item) => item.lessons.map(({ id, version }) => [id, version])),
        ),
      }
    }
    const seen = await seenOf()
    // После того как человек открыл оглавление, агент поправил урок и создал новый
    const { draftRevision: revision } = (await (await request(`/${slug}/lessons/one`)).json()) as {
      draftRevision: number
    }
    expect(
      (
        await request(`/${slug}/lessons/one`, 'PUT', {
          content: lesson('Сырой черновик агента'),
          revision,
        })
      ).status,
    ).toBe(200)
    expect((await request(lessons, 'POST', { id: 'two', content: lesson('Новый') })).status).toBe(
      201,
    )
    for (const path of [`/${slug}/publish`, `/${slug}/units/first/publish`]) {
      const refused = await request(path, 'POST', { seen })
      expect(refused.status).toBe(409)
      const body = (await refused.json()) as {
        error: { code: string; message: string; issues: { path: string }[] }
      }
      expect(body.error.code).toBe('draft_changed')
      expect(body.error.message).toContain('«Сырой черновик агента»')
      expect(body.error.issues.map(({ path }) => path).sort()).toEqual([
        'lessons.one',
        'lessons.two',
      ])
    }
    const units = await request(`/${slug}/publish-units`, 'POST', { ids: ['first'], seen })
    expect(units.status).toBe(409)
    expect((await publicCourse(slug)).status).toBe(404)

    // Свежий список — публикуется
    expect((await request(`/${slug}/publish`, 'POST', { seen: await seenOf() })).status).toBe(200)
    expect(await (await publicCourse(slug)).json()).toMatchObject({
      units: [{ lessons: [{ title: 'Сырой черновик агента' }, { title: 'Новый' }] }],
    })
  })

  it('«Опубликовать правки» с seen сверяет доступ и порядок уроков, а не только текст', async () => {
    const slug = 'publish-seen-state'
    await create(slug)
    const path = `/${slug}`
    for (const id of ['one', 'two'])
      expect(
        (await request(`${path}/units/first/lessons`, 'POST', { id, content: lesson(id) })).status,
      ).toBe(201)
    expect((await request(`${path}/publish`, 'POST')).status).toBe(200)
    const published = await (await publicCourse(slug)).json()
    type Lesson = { id: string; version: string; draftRevision: number }
    const seenOf = async (field: 'version' | 'draftRevision' = 'version') => {
      const outline = (await (await request(path)).json()) as {
        units: { key: string; version: string; lessons: Lesson[] }[]
      }
      const lessons = outline.units.flatMap((item) => item.lessons)
      return {
        units: Object.fromEntries(outline.units.map(({ key, version }) => [key, version])),
        lessons: Object.fromEntries(lessons.map((item) => [item.id, item[field]])),
      }
    }

    // Текст прежний: сменили только доступ одного урока, потом — только порядок
    for (const change of [
      { url: `${path}/lessons/one/access`, body: { access: 'locked' }, changed: ['lessons.one'] },
      {
        url: `${path}/units/first/lesson-order`,
        body: { ids: ['two', 'one'] },
        changed: ['lessons.one', 'lessons.two'],
      },
    ]) {
      const seen = await seenOf()
      const written = await request(change.url, 'PUT', change.body)
      expect(written.status, await written.clone().text()).toBe(200)
      for (const [url, body] of [
        [`${path}/publish`, { seen }],
        [`${path}/units/first/publish`, { seen }],
        [`${path}/publish-units`, { ids: ['first'], seen }],
      ] as const) {
        const refused = await request(url, 'POST', body)
        expect(refused.status).toBe(409)
        const { error } = (await refused.json()) as {
          error: { code: string; issues: { path: string }[] }
        }
        expect(error.code).toBe('draft_changed')
        expect(error.issues.map((issue) => issue.path).sort()).toEqual(change.changed)
      }
      expect(await (await publicCourse(slug)).json()).toEqual(published)
    }

    // Вкладка прежней версии админки присылает ревизии текста: без доступа и порядка этого недостаточно
    const old = await request(`${path}/publish`, 'POST', { seen: await seenOf('draftRevision') })
    expect(old.status).toBe(409)
    expect((await request(`${path}/publish`, 'POST', { seen: await seenOf() })).status).toBe(200)
    expect(await (await publicCourse(slug)).json()).toMatchObject({
      units: [{ lessons: [{ id: 'two' }, { id: 'one', access: 'locked' }] }],
    })
    // Публикация версию не меняет: то же состояние, что было в черновике
    expect((await request(`${path}/publish`, 'POST', { seen: await seenOf() })).status).toBe(200)
  })

  it.each(['урок', 'юнит', 'курс'])(
    'прежняя вкладка не публикует открытие урока по ревизии текста (%s)',
    async (scope) => {
      const slug = `old-${scope === 'урок' ? 'lesson' : scope === 'юнит' ? 'unit' : 'course'}`
      await create(slug)
      const path = `/${slug}`
      const one = `${path}/lessons/one`
      expect(
        (
          await request(`${path}/units/first/lessons`, 'POST', {
            id: 'one',
            content: lesson('Урок'),
          })
        ).status,
      ).toBe(201)
      expect((await request(`${one}/access`, 'PUT', { access: 'locked' })).status).toBe(200)
      expect((await request(`${path}/publish`, 'POST')).status).toBe(200)
      const {
        units: [unit],
      } = (await (await request(path)).json()) as {
        units: [{ version: string; lessons: [{ draftRevision: number }] }]
      }
      const revision = unit.lessons[0].draftRevision
      const seen = { units: { first: unit.version }, lessons: { one: revision } }
      expect((await request(`${one}/access`, 'PUT', { access: 'free' })).status).toBe(200)
      const result =
        scope === 'урок'
          ? await request(`${one}/publish`, 'POST', { revision })
          : scope === 'юнит'
            ? await request(`${path}/publish-units`, 'POST', { ids: ['first'], seen })
            : await request(`${path}/publish`, 'POST', { seen })
      expect(result.status).toBe(409)
      expect(await result.json()).toMatchObject({ error: { code: 'draft_changed' } })
      expect((await publicCourse(slug, '/lessons/one')).status).toBe(403)
    },
  )

  it('отдельная публикация сверяет наследование с опубликованным доступом юнита', async () => {
    const slug = 'lesson-inherit'
    await create(slug)
    const path = `/${slug}/lessons/one`
    const parent = `/${slug}/units/first`
    const setUnit = (access: string) => request(parent, 'PUT', { content: unit, access })
    const open = async () => (await publicCourse(slug, '/lessons/one')).status
    expect(
      (await request(`${parent}/lessons`, 'POST', { id: 'one', content: lesson('Урок') })).status,
    ).toBe(201)
    expect((await request(`${path}/access`, 'PUT', { access: 'locked' })).status).toBe(200)
    expect((await request(`/${slug}/publish`, 'POST')).status).toBe(200)
    expect(await open()).toBe(403)
    expect((await setUnit('locked')).status).toBe(200)
    const seen = { access: 'inherit', unitAccess: 'locked' }
    expect((await request(`${path}/access`, 'PUT', seen)).status).toBe(200)
    const publish = (body: object) => request(`${path}/publish`, 'POST', body)
    expect((await publish(seen)).status).toBe(409)
    expect((await publish({ access: 'inherit' })).status).toBe(409)
    expect(await open()).toBe(403)
    expect((await request(`${parent}/publish`, 'POST')).status).toBe(200)
    expect((await publish({ ...seen, unitAccess: 'free' })).status).toBe(409)
    expect((await publish(seen)).status).toBe(200)
    expect(await open()).toBe(403)
  })

  it('публикация урока не выпускает чужую смену доступа, публикация курса — чужой порядок юнитов', async () => {
    const slug = 'publish-seen-others'
    await create(slug)
    const path = `/${slug}`
    const one = `${path}/lessons/one`
    const created = [
      await request(`${path}/units/first/lessons`, 'POST', { id: 'one', content: lesson('Один') }),
      await request(`${path}/units`, 'POST', {
        id: 'second',
        content: { title: 'Второй', description: '' },
      }),
    ]
    expect(created.map(({ status }) => status)).toEqual([201, 201])
    expect((await request(`${path}/publish`, 'POST')).status).toBe(200)
    expect((await request(`${one}/access`, 'PUT', { access: 'locked' })).status).toBe(200)
    expect((await request(`${one}/publish`, 'POST', { access: 'locked' })).status).toBe(200)

    const { draftRevision: revision } = (await (await request(one)).json()) as {
      draftRevision: number
    }
    expect((await request(`${one}/access`, 'PUT', { access: 'free' })).status).toBe(200)
    // Редактор доступ не меняет и не публикует: сверять ему нечего
    const seen = { revision, access: 'locked' }
    expect((await request(`${one}/publish`, 'POST', seen, editor)).status).toBe(200)
    const refused = await request(`${one}/publish`, 'POST', seen)
    expect(refused.status).toBe(409)
    expect(await refused.json()).toMatchObject({ error: { code: 'draft_changed' } })
    expect(await (await publicCourse(slug)).json()).toMatchObject({
      units: [{ lessons: [{ id: 'one', access: 'locked' }] }, {}],
    })

    type Outline = {
      units: { key: string; version: string; lessons: { id: string; version: string }[] }[]
    }
    const { units } = (await (await request(path)).json()) as Outline
    const outline = {
      order: units.map(({ key }) => key),
      units: Object.fromEntries(units.map(({ key, version }) => [key, version])),
      lessons: Object.fromEntries(
        units.flatMap(({ lessons }) => lessons.map(({ id, version }) => [id, version])),
      ),
    }
    const ids = outline.order.toReversed()
    expect((await request(`${path}/unit-order`, 'PUT', { ids })).status).toBe(200)
    expect(
      (await request(`${path}/publish`, 'POST', { seen: { ...outline, order: undefined } })).status,
    ).toBe(409)
    const late = await request(`${path}/publish`, 'POST', { seen: outline })
    expect(late.status).toBe(409)
    expect(await late.json()).toMatchObject({ error: { issues: [{ path: 'order' }] } })
    // Одному юниту порядок остальных не важен
    expect((await request(`${path}/units/first/publish`, 'POST', { seen: outline })).status).toBe(
      200,
    )
    const fresh = { ...outline, order: ids }
    const { lessons } = ((await (await request(path)).json()) as Outline).units.flatMap((unit) =>
      unit.key === 'first' ? [unit] : [],
    )[0] ?? { lessons: [] }
    for (const { id, version } of lessons) fresh.lessons[id] = version
    expect((await request(`${path}/publish`, 'POST', { seen: fresh })).status).toBe(200)
  })

  it('отдаёт историю уроков по праву learn.history: участникам сайта да, токену нет', async () => {
    const slug = 'history-rights'
    await create(slug)
    const lessonPath = `/${slug}/lessons/idea`
    expect(
      (await request(`/${slug}/units/first/lessons`, 'POST', { id: 'idea', content: lesson('А') }))
        .status,
    ).toBe(201)
    expect((await request(`${lessonPath}/publish`, 'POST')).status).toBe(200)
    const { token } = await api.createToken(api.demoSiteId, 'История', {
      publish: true,
      delete: true,
    })
    const bearer = { authorization: `Bearer ${token}` }
    for (const who of [owner, client, editor]) {
      expect((await request(`${lessonPath}/revisions`, 'GET', undefined, who)).status).toBe(200)
    }
    const [version] = (await (await request(`${lessonPath}/revisions`)).json()) as { id: string }[]
    for (const path of [`${lessonPath}/revisions`, `/${slug}/revisions`]) {
      const denied = await request(path, 'GET', undefined, bearer)
      expect(denied.status).toBe(403)
      expect(await denied.json()).toMatchObject({
        error: { message: 'Историю курсов смотрит и возвращает человек в админке' },
      })
    }
    const restorePath = `${lessonPath}/revisions/${version?.id}/restore`
    expect((await request(restorePath, 'POST', undefined, bearer)).status).toBe(403)
    expect((await request(restorePath, 'POST', undefined, editor)).status).toBe(200)
  })
})
