import { LearnCabinetCatalog, LearnCourseContent, learnCourseCoverPath } from '@averra/schema'
import { eq, sql } from 'drizzle-orm'
import { expect, it } from 'vitest'
import { sites } from '../../db/schema'
import { createTestApiForTest } from '../../testing'
import { importLearnCourses } from './import'

it('проверяет права и медиатеку, выдаёт только опубликованную обложку', async () => {
  const api = await createTestApiForTest({ learnEnabled: true })
  const { app, db, demoSiteId } = api
  const { headers } = await api.loginAs('owner')
  const editor = await api.loginAs('editor')
  const other = await api.createSite('Другой сайт')
  const upload = async (siteId: string) => {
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
    const response = await app.request(`/api/sites/${siteId}/media`, {
      method: 'POST',
      headers,
      body,
    })
    expect(response.status).toBe(201)
    return ((await response.json()) as { id: string }).id
  }
  const mediaId = await upload(demoSiteId)
  const foreignId = await upload(other)
  const base = `/api/sites/${demoSiteId}/learn/courses`
  const slug = 'photography'
  const route = `${base}/${slug}`
  const content = LearnCourseContent.parse({ title: 'Фотография', description: '' })
  const write = (method: 'POST' | 'PUT', coverMediaId: string | null, auth = headers) =>
    app.request(method === 'POST' ? base : route, {
      method,
      headers: { ...auth, 'content-type': 'application/json' },
      body: JSON.stringify({
        ...(method === 'POST' && { slug }),
        content: { ...content, coverMediaId },
      }),
    })
  const publish = () => app.request(`${route}/publish`, { method: 'POST', headers })
  const remove = () =>
    app.request(`/api/sites/${demoSiteId}/media/${mediaId}`, { method: 'DELETE', headers })
  const usage = async () => {
    const response = await app.request(`/api/sites/${demoSiteId}/media`, { headers })
    const { items } = (await response.json()) as { items: { id: string; usage: unknown[] }[] }
    return items.find(({ id }) => id === mediaId)?.usage
  }
  const catalog = async () =>
    LearnCabinetCatalog.parse(await (await app.request('/api/learn/app/courses')).json())
  const image = () => app.request(learnCourseCoverPath(mediaId))

  expect((await write('POST', 'not-a-uuid')).status).toBe(400)
  const foreign = await write('POST', foreignId)
  expect(foreign.status).toBe(409)
  expect(await foreign.json()).toMatchObject({
    error: { issues: [{ path: 'content.coverMediaId' }] },
  })
  expect((await write('POST', mediaId)).status).toBe(201)
  expect((await write('PUT', null, editor.headers)).status).toBe(403)
  expect((await write('PUT', foreignId)).status).toBe(409)
  expect(await catalog()).toEqual([])
  expect((await image()).status).toBe(404)
  // Медиатека называет место заранее, а не только отказом удалить
  expect(await usage()).toEqual([{ kind: 'course-cover' }])
  expect((await remove()).status).toBe(409)

  expect((await publish()).status).toBe(200)
  expect(await catalog()).toMatchObject([{ slug, coverMediaId: mediaId }])
  expect(await (await app.request(`/api/learn/app/courses/${slug}`)).json()).toMatchObject({
    coverMediaId: mediaId,
  })
  const cover = await image()
  expect(cover.status).toBe(200)
  expect(cover.headers.get('content-type')).toBe('image/svg+xml')
  expect(cover.headers.get('cache-control')).toBe('no-cache')
  // Кабинет перепроверяет обложку при каждом открытии: файл не меняется, поэтому ответ — 304
  const tag = cover.headers.get('etag')
  expect(tag).toMatch(new RegExp(`^"${mediaId}/`))
  const again = await app.request(learnCourseCoverPath(mediaId), {
    headers: { 'if-none-match': `W/${tag}` },
  })
  expect(again.status).toBe(304)
  expect(again.headers.get('etag')).toBe(tag)
  expect(await again.text()).toBe('')
  expect((await app.request(learnCourseCoverPath(foreignId))).status).toBe(404)

  expect((await write('PUT', null)).status).toBe(200)
  await importLearnCourses(db, demoSiteId, [{ slug, content, units: [] }])
  expect(await catalog()).toMatchObject([{ slug, coverMediaId: mediaId }])
  expect(await (await app.request(route, { headers })).json()).toMatchObject({
    draft: { coverMediaId: null },
  })
  expect((await remove()).status).toBe(409)
  expect((await publish()).status).toBe(200)
  expect((await image()).status).toBe(404)
  expect(await usage()).toEqual([])

  const logo = JSON.stringify({ logo: { light: mediaId } })
  await db
    .update(sites)
    .set({ settings: sql`${sites.settings} || ${logo}::jsonb` })
    .where(eq(sites.id, demoSiteId))
  expect(await usage()).toEqual([{ kind: 'cabinet-logo' }])
  expect((await remove()).status).toBe(409)
  await db
    .update(sites)
    .set({ settings: sql`${sites.settings} - 'logo'` })
    .where(eq(sites.id, demoSiteId))
  expect((await remove()).status).toBe(204)
})
