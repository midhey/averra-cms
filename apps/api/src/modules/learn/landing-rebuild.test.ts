import { and, eq } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { pages } from '../../db/schema'
import type { SitePublisher } from '../../publish/queue'
import { createTestApi } from '../../testing'

// Курс на лендинге: блоки «Программа курса» и «Тест уровня» запекают оглавление в статику, поэтому
// публикация курса пересобирает сайт сама — с задержкой и только если курс стоит на опубликованной
// странице видимым блоком

const soon: string[] = []
const now: string[] = []
const publisher: SitePublisher = {
  request: async (siteId) => {
    now.push(siteId)
  },
  requestSoon: (siteId) => {
    soon.push(siteId)
  },
}
const api = await createTestApi({ learnEnabled: true, publisher })
afterAll(api.close)
const owner = (await api.loginAs('owner')).headers
const root = `/api/sites/${api.demoSiteId}/learn/courses`
const slug = 'landing'

function request(path: string, method = 'GET', body?: unknown) {
  const headers = new Headers(owner)
  if (body !== undefined) headers.set('content-type', 'application/json')
  return api.app.request(`${root}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}

/** Опубликованная главная с блоком программы курса — прямо в базу, мимо проверок редактора */
async function landingOnIndex(hidden: boolean) {
  const content = {
    blocks: [{ id: 'programme', type: 'course-programme', props: { courseSlug: slug }, hidden }],
  }
  await api.db
    .update(pages)
    // Форма в тесте — только то, что читает проверка: блок курса с адресом курса
    .set({ published: content as never, publishedTitle: 'Главная' })
    .where(and(eq(pages.siteId, api.demoSiteId), eq(pages.slug, 'index')))
}

const unit = { title: 'Начало', description: '' }

beforeEach(() => {
  soon.length = 0
  now.length = 0
})

describe('автосборка лендинга курса', () => {
  it('курса нет на сайте — публикация сайт не трогает', async () => {
    const course = { title: 'Английский', description: '', exerciseSets: ['basic'] }
    expect((await request('', 'POST', { slug, content: course })).status).toBe(201)
    expect((await request(`/${slug}/units`, 'POST', { id: 'first', content: unit })).status).toBe(
      201,
    )
    expect(
      (await request(`/${slug}/units/first`, 'PUT', { content: unit, access: 'free' })).status,
    ).toBe(200)
    expect((await request(`/${slug}/publish`, 'POST')).status).toBe(200)
    expect(soon).toEqual([])
    expect(now).toEqual([])
  })

  it('курс в скрытом блоке — тоже нет: на сайте его не видно', async () => {
    await landingOnIndex(true)
    expect((await request(`/${slug}/publish`, 'POST')).status).toBe(200)
    expect(soon).toEqual([])
  })

  it('курс на опубликованной странице — отложенная сборка после публикации и удаления юнита', async () => {
    await landingOnIndex(false)
    expect((await request(`/${slug}/publish`, 'POST')).status).toBe(200)
    expect(soon).toEqual([api.demoSiteId])
    // Не «сразу»: пачка публикаций — одна сборка, её склеивает очередь
    expect(now).toEqual([])

    soon.length = 0
    expect((await request(`/${slug}/units/first/publish`, 'POST')).status).toBe(200)
    expect(soon).toEqual([api.demoSiteId])

    soon.length = 0
    expect((await request(`/${slug}/units/first`, 'DELETE')).status).toBe(200)
    expect(soon).toEqual([api.demoSiteId])
  })

  it('неудачная публикация сборку не заводит', async () => {
    await landingOnIndex(false)
    expect((await request(`/${slug}/units/missing/publish`, 'POST')).status).not.toBe(200)
    expect(soon).toEqual([])
  })
})
