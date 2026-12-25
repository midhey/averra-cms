import {
  defaultHeader,
  defaultTheme,
  demoSiteId,
  MAIN_PAGE_SLUG,
  type PageContentInput,
} from '@averra/schema'
import { and, eq, sql } from 'drizzle-orm'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'
import { media, pages, sites } from '../../db/schema'
import { createTestApi } from '../../testing'
import { sitesRepo } from '../sites/repo'

// Картинку удаляют в тот миг, когда на неё сохраняют ссылку. У PGlite одно соединение, двух
// настоящих транзакций сразу не бывает, поэтому чужое действие вставляется перед транзакцией
// записи: к этому времени маршрут свои проверки уже сделал

const api = await createTestApi()
afterAll(api.close)
afterEach(() => vi.restoreAllMocks())
const { db, app } = api
const owner = await api.loginAs('owner')
const base = `/api/sites/${demoSiteId}`

async function picture() {
  const id = crypto.randomUUID()
  await db.insert(media).values({
    id,
    siteId: demoSiteId,
    originalName: 'photo.png',
    mimeType: 'image/png',
    width: 10,
    height: 10,
    size: 1,
    variants: [],
    originalFile: 'original.png',
  })
  return id
}

const heroWith = (mediaId: string): PageContentInput => ({
  blocks: [
    {
      id: 'hero-1',
      type: 'hero',
      props: { variant: 'split', title: 'С картинкой', image: { mediaId, alt: 'Фото' } },
    },
  ],
})

/** Выполнить перед ближайшей транзакцией — один раз */
function beforeTransaction(action: () => Promise<unknown>) {
  const transaction = db.transaction.bind(db)
  let done = false
  vi.spyOn(db, 'transaction').mockImplementation(async (run, config) => {
    if (!done) {
      done = true
      await action()
    }
    return transaction(run, config)
  })
}

const send = async (method: string, path: string, body?: unknown) =>
  app.request(`${base}${path}`, {
    method,
    headers: { ...owner.headers, 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })

const mainPage = async () => {
  const page = await sitesRepo(db).findPage(demoSiteId, MAIN_PAGE_SLUG)
  if (!page) throw new Error('Нет главной')
  return page
}

type Refusal = { error: { issues: { path: string }[] } }

describe('картинку удалили после проверки, но до записи ссылки', () => {
  const cases: [
    name: string,
    status: number,
    path: string,
    run: (id: string) => Promise<Response>,
  ][] = [
    [
      'страница, версия редактора',
      409,
      'content.blocks.0.props.image.mediaId',
      async (id) =>
        send('PUT', `/pages/${MAIN_PAGE_SLUG}`, {
          title: 'Главная',
          content: heroWith(id),
          updatedAt: (await mainPage()).updatedAt.toISOString(),
        }),
    ],
    [
      'страница без версии',
      409,
      'content.blocks.0.props.image.mediaId',
      (id) => send('PUT', `/pages/${MAIN_PAGE_SLUG}`, { title: 'Главная', content: heroWith(id) }),
    ],
    ['логотип шапки', 409, 'logo', (id) => send('PUT', '/header', { ...defaultHeader, logo: id })],
    [
      'фон темы',
      400,
      'background.mediaId',
      (id) =>
        send('PUT', '/theme', { ...defaultTheme, background: { mediaId: id, size: 'cover' } }),
    ],
    ['иконка сайта', 409, 'icon', (id) => send('PATCH', '/settings', { icon: id })],
  ]

  it.each(cases)(
    '%s: сохранение получает отказ, ссылки в базе нет',
    async (_name, status, path, run) => {
      const id = await picture()
      beforeTransaction(() => db.delete(media).where(eq(media.id, id)))
      const res = await run(id)
      expect(res.status, await res.clone().text()).toBe(status)
      expect(((await res.json()) as Refusal).error.issues.map((issue) => issue.path)).toContain(
        path,
      )
      const [site] = await db.select().from(sites).where(eq(sites.id, demoSiteId))
      expect(JSON.stringify([site, await mainPage()])).not.toContain(id)
    },
  )
})

describe('ссылку сохранили, пока удаление проверяло, где стоит картинка', () => {
  const cases: [name: string, save: (id: string) => Promise<unknown>][] = [
    [
      'страница',
      (id) =>
        db
          .update(pages)
          .set({ draft: heroWith(id) as never })
          .where(and(eq(pages.siteId, demoSiteId), eq(pages.slug, MAIN_PAGE_SLUG))),
    ],
    [
      'логотип шапки',
      (id) =>
        db
          .update(sites)
          .set({ headerDraft: { ...defaultHeader, logo: id } })
          .where(eq(sites.id, demoSiteId)),
    ],
    [
      'иконка сайта',
      (id) =>
        db
          .update(sites)
          .set({ settings: { icon: id } })
          .where(eq(sites.id, demoSiteId)),
    ],
  ]

  it.each(cases)('%s: картинка остаётся', async (_name, save) => {
    const id = await picture()
    beforeTransaction(() => save(id))
    const res = await send('DELETE', `/media/${id}`)
    expect(res.status).toBe(409)
    expect(await db.select().from(media).where(eq(media.id, id))).toHaveLength(1)
  })
})

it('запись страницы с картинкой держит строку сайта — ту же, что берёт удаление', async () => {
  const id = await picture()
  // Блокировка строки оставляет в ней номер транзакции
  const lockedBy = async () => {
    const { rows } = await db.execute<{ xmax: string }>(
      sql`select xmax::text as xmax from sites where id = ${demoSiteId}`,
    )
    return rows[0]?.xmax
  }
  const before = await lockedBy()
  expect(
    (await send('PUT', `/pages/${MAIN_PAGE_SLUG}`, { title: 'Главная', content: heroWith(id) }))
      .status,
  ).toBe(200)
  expect(await lockedBy()).not.toBe(before)
})
