import { and, eq, ne } from 'drizzle-orm'
import { expect } from 'vitest'
import { pages, records, recordTypes, sites } from '../../db/schema'
import type { SitePublisher } from '../../publish/queue'
import { createTestApi } from '../../testing'
import type { RecordTypeView } from './types-repo'

// Общее для тестов записей: сайт с типами из предустановок, запросы и чистое состояние между тестами

type Headers = Record<string, string>
type CreatedType = { type: RecordTypeView; section: { slug: string; created: boolean } | null }
export type TestRecord = {
  id: string
  type: string
  slug: string
  address: string | null
  title: string
  content: { values: Record<string, unknown>; seo?: Record<string, unknown> }
  published: { title: string; content: { values: Record<string, unknown> } } | null
  publishedAt: string | null
  updatedAt: string
  hasUnpublishedChanges: boolean
  pageGaps: string[] | null
}

export async function recordsApi() {
  const requested: string[] = []
  const publisher: SitePublisher = { request: async (siteId) => void requested.push(siteId) }
  const api = await createTestApi({ publisher, siteUrl: 'https://example.ru' })
  const { app, db, demoSiteId } = api
  const owner = await api.loginAs('owner')
  const base = `/api/sites/${demoSiteId}`
  const pageUrl = (slug: string) => `${base}/pages/${encodeURIComponent(slug)}`

  const send = (method: string, url: string, body?: unknown, headers: Headers = owner.headers) =>
    app.request(url, {
      method,
      headers: body === undefined ? headers : { ...headers, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  async function ok<T = Record<string, unknown>>(res: Response, status = 200) {
    expect(res.status, await res.clone().text()).toBe(status)
    return (status === 204 ? undefined : await res.json()) as T
  }
  /** Отказ: код и слова для человека */
  async function refusal(res: Response) {
    const { error } = (await res.json()) as {
      error: { code: string; message: string; issues?: { path: string; message: string }[] }
    }
    return { status: res.status, ...error }
  }

  const type = async (body: Record<string, unknown>) =>
    ok<CreatedType>(await send('POST', `${base}/record-types`, body), 201)
  const pageId = async (slug: string) =>
    (await ok<{ id: string }>(await send('GET', pageUrl(slug)))).id
  const removePage = async (slug: string) =>
    send('DELETE', `${pageUrl(slug)}?page=${await pageId(slug)}`)
  const readType = async (key: string) =>
    ok<RecordTypeView>(await send('GET', `${base}/record-types/${key}`))
  /** Настройки типа с изменениями: остальное — как сейчас */
  const saveType = async (key: string, changes: Record<string, unknown>) => {
    const { title, accusative, section, ownPages, fields } = await readType(key)
    return send('PUT', `${base}/record-types/${key}`, {
      title,
      accusative,
      section: section?.slug ?? null,
      ownPages,
      fields,
      ...(typeof changes.section === 'string' &&
        changes.section !== section?.slug && { sectionPage: await pageId(changes.section) }),
      ...changes,
    })
  }
  const publishPage = async (slug: string) =>
    ok(await send('POST', `${pageUrl(slug)}/publish`, undefined))
  const savePage = async (
    slug: string,
    { title = slug, blocks = [] as unknown[], publish = true, seo = undefined as unknown } = {},
  ) => {
    await ok(await send('PUT', pageUrl(slug), { title, content: { blocks, seo } }))
    if (publish) await publishPage(slug)
  }
  const add = async (
    key: string,
    slug: string,
    {
      title = slug,
      values = {} as Record<string, unknown>,
      publish = true,
      seo = undefined as unknown,
    } = {},
  ) => {
    const record = await ok<TestRecord>(
      await send('POST', `${base}/record-types/${key}/records`, {
        slug,
        title,
        content: { values, ...(seo !== undefined && { seo }) },
      }),
      201,
    )
    return publish
      ? ok<TestRecord>(await send('POST', `${base}/records/${record.id}/publish`))
      : record
  }
  const read = async (id: string) => ok<TestRecord>(await send('GET', `${base}/records/${id}`))

  const clean = (await db.select().from(sites).where(eq(sites.id, demoSiteId)))[0]
  if (!clean) throw new Error('Нет демо-сайта')

  return {
    ...api,
    owner,
    requested,
    base,
    pageUrl,
    removePage,
    send,
    ok,
    refusal,
    type,
    readType,
    saveType,
    savePage,
    publishPage,
    add,
    read,
    /** Токен с правами из окна «Подключения» */
    async token(rights: Parameters<typeof api.createToken>[2] = {}) {
      const { token } = await api.createToken(demoSiteId, 'записи', rights)
      return { headers: { authorization: `Bearer ${token}` } as Headers }
    },
    /** «Услуги» с опубликованным разделом и шаблоном: страницы записей открываются */
    async services() {
      const created = await type({ preset: 'services' })
      await publishPage('uslugi')
      await publishPage('-uslugi')
      requested.length = 0
      return created
    },
    async reset() {
      await db.delete(records).where(eq(records.siteId, demoSiteId))
      await db.delete(recordTypes).where(eq(recordTypes.siteId, demoSiteId))
      await db.delete(pages).where(and(eq(pages.siteId, demoSiteId), ne(pages.slug, 'index')))
      await db
        .update(sites)
        .set({
          settings: clean.settings,
          headerDraft: null,
          headerPublished: null,
          footerDraft: null,
          footerPublished: null,
        })
        .where(eq(sites.id, demoSiteId))
      requested.length = 0
    },
    /** Куда ведёт адрес домена сайта, которого нет в статике: 301 — адрес, иначе код */
    async locationOf(path: string) {
      const res = await app.request(`/api/site/fallback${path}`)
      return res.status === 301 ? res.headers.get('location') : res.status
    },
    async snapshot() {
      return ok<
        import('@averra/schema').SiteRecords extends infer Records
          ? {
              records: Records
              pages: {
                slug: string
                title: string
                content: { blocks: { type: string; props: Record<string, unknown> }[] }
              }[]
              pageMoves: { from: string; to: string }[]
              media: Record<string, unknown>
            }
          : never
      >(await app.request(`${base}/snapshot`))
    },
  }
}
