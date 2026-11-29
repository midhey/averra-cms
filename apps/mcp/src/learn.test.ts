import type { AppType } from '@averra/api'
import { createTestApi, type TestApi } from '@averra/api/testing'
import { type LearnLessonContent, learnBlockTypes, learnExerciseTypes } from '@averra/schema'
import { hc } from 'hono/client'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { cmsTools, missingTokenMessage } from './tools'

describe('авторинг Learn через MCP', () => {
  let api: TestApi
  beforeAll(async () => {
    api = await createTestApi({ learnEnabled: true })
  })
  afterAll(async () => api?.close())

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

  it('создаёт юнит и урок, обновляет черновик и возвращает ошибки по полям', async () => {
    const { app, demoSiteId } = api
    const owner = await api.loginAs('owner')
    const { token } = await api.createToken(demoSiteId, 'Автор курсов', {
      publish: true,
      delete: true,
    })
    const bearer = { authorization: `Bearer ${token}` }
    const tools = cmsTools(
      hc<AppType>('http://cms.test', {
        fetch: async (input: string | URL | Request, init?: RequestInit) =>
          app.request(input, init),
        headers: bearer,
      }),
    )
    const slug = 'mcp-english'
    const root = `/api/sites/${demoSiteId}/learn`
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
              exerciseSets: ['basic', 'language'],
            },
          }),
        })
      ).status,
    ).toBe(201)
    expect(await tools.listCourses({})).toMatchObject([
      { slug, title: 'Английский через MCP', published: false },
    ])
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
    await tools.saveLessonDraft({
      slug,
      lessonId: id,
      content: { ...content, topic: 'Знакомство' },
    })
    expect(await tools.getCourse({ slug })).toMatchObject({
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
    expect((await app.request('/api/learn/app/me/state', { headers: bearer })).status).toBe(401)
  })
})
