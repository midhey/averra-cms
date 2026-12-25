import type { AppType } from '@averra/api'
import { createTestApi, type TestApi } from '@averra/api/testing'
import {
  type LearnLessonContent,
  type LearnPlacementBank,
  learnBlockTypes,
  learnExerciseTypes,
} from '@averra/schema'
import { hc } from 'hono/client'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { cmsTools, MailTemplateInput, missingTokenMessage } from './tools'

describe('авторинг Learn через MCP', () => {
  let api: TestApi
  beforeAll(async () => {
    api = await createTestApi({ learnEnabled: true })
  })
  afterAll(async () => api?.close())

  function toolsFor(token: string) {
    return cmsTools(
      hc<AppType>('http://cms.test', {
        fetch: async (input: string | URL | Request, init?: RequestInit) =>
          api.app.request(input, init),
        headers: { authorization: `Bearer ${token}` },
      }),
    )
  }

  it('предпросмотр принимает каждое письмо из list_mail_templates', async () => {
    const { token } = await api.createToken()
    const tools = toolsFor(token)
    const rows = (await tools.listMailTemplates()) as {
      id: string
      defaultText: { subject: string; preheader: string; body: string }
    }[]
    expect(rows.map((row) => row.id)).toContain('learn-refund')
    for (const row of rows) {
      const input = MailTemplateInput.parse({ template: row.id, ...row.defaultText })
      await expect(tools.previewMailTemplate(input)).resolves.toMatchObject({
        subject: expect.any(String),
      })
    }
  })

  it('читает состояние озвучки токеном MCP', async () => {
    const { token } = await api.createToken()
    expect(await toolsFor(token).learnAudioStatus({})).toMatchObject({
      settings: { enabled: false, voice: 'af_heart', speed: 1 },
      queued: 0,
      courses: [],
    })
  })

  it('отдаёт схемы всех блоков и упражнения с подсказками без токена', async () => {
    const tools = cmsTools(undefined)
    const catalog = tools.listLessonBlocks()
    expect(catalog.blocks.map(({ type }) => type).toSorted()).toEqual(
      Object.keys(learnBlockTypes).toSorted(),
    )
    expect(catalog.exercises.map(({ type }) => type).toSorted()).toEqual(
      Object.keys(learnExerciseTypes).toSorted(),
    )
    expect(catalog.exercises.find(({ type }) => type === 'choice')).toMatchObject({
      set: 'basic',
      description: expect.stringContaining('с 0'),
      props: { properties: { id: { type: 'string' }, answer: { type: 'integer' } } },
    })
    await expect(tools.listCourses({})).rejects.toThrow(missingTokenMessage)
  })

  it('читает статьи и сохраняет черновик через MCP', async () => {
    const { app, demoSiteId } = api
    const owner = await api.loginAs('owner')
    const { token } = await api.createToken()
    const tools = toolsFor(token)
    const slug = 'mcp-reference'
    const key = 'focus'
    const root = `/api/sites/${demoSiteId}/learn/courses`
    expect(
      (
        await app.request(root, {
          method: 'POST',
          headers: { ...owner.headers, 'content-type': 'application/json' },
          body: JSON.stringify({ slug, content: { title: 'Фотография', description: '' } }),
        })
      ).status,
    ).toBe(201)
    const content = {
      title: 'Фокус',
      description: 'Как навести фокус на телефоне.',
      level: 'Начальный',
      intro: 'Камера может фокусироваться на выбранном предмете.',
      sections: [{ heading: 'Наведение фокуса', text: 'Коснись предмета на экране.' }],
      mistakes: [
        {
          wrong: 'Фокус на заднем плане',
          right: 'Фокус на предмете',
          note: 'Выбери предмет на экране.',
        },
      ],
      quiz: [
        {
          prompt: 'Как задать точку фокуса?',
          options: ['Коснуться экрана', 'Включить вспышку'],
          answer: 0,
          explanation: 'Касание задаёт точку фокуса.',
        },
      ],
    }
    expect(await tools.listReferenceArticles({ slug })).toEqual([])
    expect(await tools.createReferenceArticleDraft({ slug, key, content })).toEqual({
      slug,
      key,
      status: 'draft',
    })
    expect(await tools.listReferenceArticles({ slug })).toMatchObject([{ key, published: false }])
    const updated = { ...content, title: 'Фокус на предмете' }
    const read = await tools.getReferenceArticle({ slug, key })
    const saved = await tools.saveReferenceArticleDraft({
      slug,
      key,
      content: updated,
      version: read.version,
    })
    expect(saved).toEqual({ slug, key, status: 'draft', version: expect.any(String) })
    expect(saved.version).not.toBe(read.version)
    expect(await tools.getReferenceArticle({ slug, key })).toEqual({
      key,
      draft: { ...updated, related: [] },
      published: null,
      version: saved.version,
    })
    // Версия до правки — черновик уже другой: агенту сказано перечитать, а не затирать
    await expect(
      tools.saveReferenceArticleDraft({
        slug,
        key,
        content: { ...content, title: 'Чужая правка' },
        version: read.version,
      }),
    ).rejects.toThrow(/Перечитай get_reference_article/)
    // Тот же черновик ещё раз со старой версией (ответ на прошлый запрос потерялся) — не конфликт
    expect(
      await tools.saveReferenceArticleDraft({
        slug,
        key,
        content: { ...updated, related: [] },
        version: read.version,
      }),
    ).toMatchObject({ status: 'draft' })
  })

  it('создаёт юнит и урок, обновляет черновик и возвращает ошибки по полям', async () => {
    const { app, demoSiteId } = api
    const owner = await api.loginAs('owner')
    const { token } = await api.createToken(demoSiteId, 'Автор курсов', {
      publish: true,
      delete: true,
    })
    const bearer = { authorization: `Bearer ${token}` }
    const tools = toolsFor(token)
    const slug = 'mcp-english'
    const root = `/api/sites/${demoSiteId}/learn`
    const body = new FormData()
    body.set(
      'file',
      new File(
        [
          '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 12 10"><rect width="12" height="10"/></svg>',
        ],
        'cover.svg',
        { type: 'image/svg+xml' },
      ),
    )
    const upload = await app.request(`/api/sites/${demoSiteId}/media`, {
      method: 'POST',
      headers: owner.headers,
      body,
    })
    expect(upload.status).toBe(201)
    const { id: coverMediaId } = (await upload.json()) as { id: string }
    expect(
      (
        await app.request(`${root}/courses`, {
          method: 'POST',
          headers: { ...owner.headers, 'content-type': 'application/json' },
          body: JSON.stringify({
            slug,
            content: {
              title: 'Английский через MCP',
              description: '',
              category: 'Для работы',
              exerciseSets: ['basic', 'language'],
              coverMediaId,
            },
          }),
        })
      ).status,
    ).toBe(201)
    expect(await tools.listCourses({})).toContainEqual(
      expect.objectContaining({
        slug,
        title: 'Английский через MCP',
        category: 'Для работы',
        coverMediaId,
        published: false,
      }),
    )
    const unitId = 'at-work'
    expect(
      await tools.createUnitDraft({
        slug,
        id: unitId,
        content: { title: 'На работе', description: '' },
      }),
    ).toMatchObject({ slug, id: unitId, status: 'draft' })
    const id = 'first-day'
    const content: LearnLessonContent = {
      title: 'Первый день',
      blocks: [{ type: 'theory', id: 'rule', props: { text: 'Правило' } }],
    }
    expect(await tools.createLessonDraft({ slug, unitId, id, content })).toMatchObject({
      id,
      unitId,
      status: 'draft',
    })
    const before = await tools.getLesson({ slug, lessonId: id })
    const saved = await tools.saveLessonDraft({
      slug,
      lessonId: id,
      content: { ...content, topic: 'Знакомство' },
      revision: before.revision ?? undefined,
    })
    expect(saved.revision).toBe((before.revision ?? 0) + 1)
    // Ревизия до сохранения — черновик уже другой: 409 с подсказкой перечитать урок
    await expect(
      tools.saveLessonDraft({
        slug,
        lessonId: id,
        content: { ...content, topic: 'Чужая правка' },
        revision: before.revision ?? undefined,
      }),
    ).rejects.toThrow(/Перечитай get_lesson/)
    expect(await tools.getCourse({ slug })).toMatchObject({
      category: 'Для работы',
      coverMediaId,
      units: [
        { id: unitId, access: 'locked', published: false, lessons: [{ id, published: false }] },
      ],
    })
    expect(await tools.getLesson({ slug, lessonId: id })).toEqual({
      slug,
      id,
      unitId,
      draft: { ...content, topic: 'Знакомство' },
      published: null,
      revision: saved.revision,
    })
    await expect(
      tools.saveLessonDraft({
        slug,
        lessonId: id,
        content: {
          ...content,
          blocks: [
            {
              id: 'choice',
              type: 'exercise',
              props: {
                id: 'choice-1',
                type: 'choice',
                prompt: 'A or B?',
                options: ['A', 'B'],
                answer: 4,
              },
            },
          ],
        },
      }),
    ).rejects.toThrow('content.blocks.0.props.answer')
    expect((await app.request(`/api/learn/app/courses/${slug}`)).status).toBe(404)
    for (const path of [
      `${root}/courses/${slug}/publish`,
      `${root}/courses/${slug}/units/${unitId}/publish`,
      `${root}/courses/${slug}/lessons/${id}/publish`,
    ]) {
      expect((await app.request(path, { method: 'POST', headers: bearer })).status).toBe(403)
    }
    expect(
      (
        await app.request(`${root}/courses/${slug}/lessons/${id}`, {
          method: 'DELETE',
          headers: bearer,
        })
      ).status,
    ).toBe(403)
    expect((await app.request(`${root}/students`, { headers: bearer })).status).toBe(403)
    // Токен — не сессия ученика: для кабинета это гость, данных ученика нет
    const state = await app.request('/api/learn/app/me/state', { headers: bearer })
    expect(state.status).toBe(200)
    expect(await state.json()).toEqual({ profile: null })
    expect((await app.request('/api/learn/app/me/access', { headers: bearer })).status).toBe(401)
  })

  it('читает и заменяет черновик теста уровня, оставляя публикацию человеку', async () => {
    const { app, demoSiteId } = api
    const owner = await api.loginAs('owner')
    const { token } = await api.createToken(demoSiteId, 'Только черновики', {
      publish: false,
      delete: false,
    })
    const tools = toolsFor(token)
    const courseSlug = 'mcp-placement'
    const coursesPath = `/api/sites/${demoSiteId}/learn/courses`
    const publishPath = `${coursesPath}/${courseSlug}/publish`
    const publicPath = `/api/learn/app/courses/${courseSlug}/placement`
    const created = await app.request(coursesPath, {
      method: 'POST',
      headers: { ...owner.headers, 'content-type': 'application/json' },
      body: JSON.stringify({
        slug: courseSlug,
        content: { title: 'Тест уровня через MCP', description: '' },
      }),
    })
    expect(created.status).toBe(201)
    await expect(tools.getPlacement({ courseSlug })).rejects.toThrow('У курса нет теста уровня')
    await expect(tools.getPlacement({ courseSlug: 'missing-course' })).rejects.toThrow(
      'Курс не найден',
    )

    const question = {
      id: 'be-1',
      level: 'A1',
      skill: 'grammar',
      prompt: 'I ___ ready.',
      options: ['am', 'is', 'are'],
      answer: 0,
    } satisfies LearnPlacementBank[number]
    const questions = [question, { ...question, id: 'be-2', prompt: 'I ___ at home.' }]
    const first = await tools.savePlacementDraft({
      courseSlug,
      placement: { questions },
      version: null,
    })
    expect(first).toEqual({
      courseSlug,
      status: 'draft',
      questions: 2,
      version: expect.any(String),
    })
    expect(await tools.getPlacement({ courseSlug })).toEqual({
      courseSlug,
      draft: questions,
      published: null,
      version: first.version,
    })
    // Банк уже есть: null больше не «создание», сохранение отклонено без записи
    await expect(
      tools.savePlacementDraft({ courseSlug, placement: { questions: [question] }, version: null }),
    ).rejects.toThrow(/прочитай get_placement и передай version/)
    expect((await tools.getPlacement({ courseSlug })).version).toBe(first.version)
    // Версия не та, что у черновика в базе, — 409 с подсказкой перечитать банк
    await expect(
      tools.savePlacementDraft({ courseSlug, placement: { questions: [question] }, version: 'x' }),
    ).rejects.toThrow(/Перечитай get_placement/)
    expect((await app.request(publicPath)).status).toBe(404)
    expect(
      (await app.request(publishPath, { method: 'POST', headers: owner.headers })).status,
    ).toBe(200)

    const draft = [{ ...question, explanation: 'После I употребляется am.' }]
    await tools.savePlacementDraft({ courseSlug, placement: { questions: draft } })
    await expect(
      tools.savePlacementDraft({
        courseSlug,
        placement: { questions: [{ ...question, answer: 4 }] },
      }),
    ).rejects.toThrow('questions.0.answer: Номер ответа выходит за пределы вариантов')

    const foreignSite = await api.createSite()
    const foreign = toolsFor((await api.createToken(foreignSite)).token)
    await expect(foreign.getPlacement({ courseSlug, siteId: demoSiteId })).rejects.toThrow(
      'API ответил 404: Сайт не найден',
    )
    await expect(
      foreign.savePlacementDraft({ courseSlug, siteId: demoSiteId, placement: { questions } }),
    ).rejects.toThrow('API ответил 404: Сайт не найден')

    expect(await tools.getPlacement({ courseSlug })).toEqual({
      courseSlug,
      draft,
      published: questions,
      version: expect.any(String),
    })
    const published = await app.request(publicPath)
    expect(published.status).toBe(200)
    expect(await published.json()).toEqual({ questions })
  })
})
