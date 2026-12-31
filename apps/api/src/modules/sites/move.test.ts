import { CustomBlockDraft, defaultHeader, type HeaderTargetPage } from '@averra/schema'
import { and, eq, ne } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import {
  customBlocks,
  leads,
  learnCourses,
  learnSalesSettings,
  pageMoves,
  pageRevisions,
  pages,
  sites,
} from '../../db/schema'
import type { SitePublisher } from '../../publish/queue'
import { createTestApi } from '../../testing'
import { movePage } from './move'

// Разделы сайта: создание вложенной страницы, перенос со всеми вложенными, подъём при удалении
// раздела, прежние адреса и ссылки. Проверяем настоящими запросами и тем, что легло в базу

const requested: string[] = []
const publisher: SitePublisher = { request: async (siteId) => void requested.push(siteId) }
const api = await createTestApi({ publisher, siteUrl: 'https://example.ru', learnEnabled: true })
afterAll(api.close)
const { app, db, demoSiteId } = api
const owner = await api.loginAs('owner')
type Headers = Record<string, string>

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
  return (await res.json()) as T
}
const messageOf = async (res: Response) =>
  ((await res.json()) as { error: { message: string } }).error.message

const button = (href: string) => ({ label: 'Подробнее', href })
const cta = (href: string, id = 'cta') => ({
  id,
  type: 'cta',
  props: { title: 'Звоните', button: button(href) },
})

async function add(slug: string, { title = slug, blocks = [] as unknown[], publish = true } = {}) {
  await ok(await send('PUT', pageUrl(slug), { title, content: { blocks } }))
  if (publish) await ok(await send('POST', `${pageUrl(slug)}/publish`))
}
const move = (
  slug: string,
  body: { parent: string | null; segment: string; updatedAt?: string; page?: string },
  headers?: Headers,
) => send('POST', `${pageUrl(slug)}/move`, body, headers)

const slugs = async () =>
  (await db.select({ slug: pages.slug }).from(pages).where(eq(pages.siteId, demoSiteId)))
    .map(({ slug }) => slug)
    .filter((slug) => slug !== 'index')
    .sort()
const rowOf = async (slug: string) => {
  const [row] = await db
    .select()
    .from(pages)
    .where(and(eq(pages.siteId, demoSiteId), eq(pages.slug, slug)))
  if (!row) throw new Error(`Нет страницы ${slug}`)
  return row
}
const oldAddresses = async () =>
  (await db.select().from(pageMoves).where(eq(pageMoves.siteId, demoSiteId)))
    .map(({ from }) => from)
    .sort()
const siteRow = async () => {
  const [row] = await db.select().from(sites).where(eq(sites.id, demoSiteId))
  if (!row) throw new Error('Нет сайта')
  return row
}
const locationOf = async (path: string) => {
  const res = await app.request(`/api/site/fallback${path}`)
  return res.status === 301 ? res.headers.get('location') : res.status
}

const clean = await siteRow()
beforeEach(async () => {
  await db.delete(pages).where(and(eq(pages.siteId, demoSiteId), ne(pages.slug, 'index')))
  await db.delete(customBlocks).where(eq(customBlocks.siteId, demoSiteId))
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
})

/** «О студии» → «Вакансии» → «Мастер по плитке» */
async function studio() {
  await add('o-studii', { title: 'О студии' })
  await add('o-studii/vakansii', { title: 'Вакансии' })
  await add('o-studii/vakansii/plitka', { title: 'Мастер по плитке' })
  requested.length = 0
}

describe('вложенная страница', () => {
  it('открывается, сохраняется и публикуется по полному адресу; в снимке — тот же адрес', async () => {
    await studio()
    const page = await ok<{ slug: string }>(await send('GET', pageUrl('o-studii/vakansii/plitka')))
    expect(page.slug).toBe('o-studii/vakansii/plitka')
    expect(await ok(await send('GET', `${pageUrl('o-studii/vakansii')}/revisions`))).toHaveLength(1)
    expect(
      (await app.request(`${base}/og/${encodeURIComponent('o-studii/vakansii')}`)).status,
    ).toBe(200)
    const snapshot = await ok<{ pages: { slug: string }[] }>(await app.request(`${base}/snapshot`))
    expect(snapshot.pages.map(({ slug }) => slug)).toContain('o-studii/vakansii/plitka')
  })

  it.each([
    ['POST', (slug: string) => send('POST', `${base}/pages`, { slug, title: 'Т' })],
    ['PUT', (slug: string) => send('PUT', pageUrl(slug), { title: 'Т', content: { blocks: [] } })],
  ])('%s без раздела — 409 с понятным текстом, страницы нет', async (_, create) => {
    const res = await create('net-takogo/plitka')
    expect(res.status).toBe(409)
    expect(await messageOf(res)).toContain('Раздела /net-takogo/ нет')
    expect(await slugs()).toEqual([])
    // Главная и 404 разделами не бывают, глубже четырёх — нельзя
    expect((await create('index/plitka')).status).toBe(400)
    expect((await create('a/b/c/d/e')).status).toBe(400)
  })

  it('раздел есть — создаётся и по POST', async () => {
    await add('uslugi', { publish: false })
    await ok(await send('POST', `${base}/pages`, { slug: 'uslugi/remont', title: 'Ремонт' }), 201)
    const taken = await send('POST', `${base}/pages`, { slug: 'uslugi/remont', title: 'Ремонт' })
    expect(await messageOf(taken)).toContain('уже есть')
  })
})

describe('перенос', () => {
  it('переносит со всеми вложенными, отвечает «было → станет» и пересобирает сайт', async () => {
    await studio()
    await add('uslugi')
    await add('o-studii/chernovik', { publish: false })
    const before = await rowOf('o-studii/vakansii')
    requested.length = 0

    const preview = await ok<{ moves: unknown[] }>(
      await send('GET', `${pageUrl('o-studii')}/move?parent=uslugi&segment=studiya`),
    )
    expect(await slugs()).toContain('o-studii')
    const result = await ok<{ page: { slug: string }; moves: unknown[] }>(
      await move('o-studii', { parent: 'uslugi', segment: 'studiya' }),
    )
    expect(result.page.slug).toBe('uslugi/studiya')
    expect(result.moves).toEqual([
      { from: 'o-studii', to: 'uslugi/studiya', title: 'О студии', published: true },
      {
        from: 'o-studii/chernovik',
        to: 'uslugi/studiya/chernovik',
        title: 'o-studii/chernovik',
        published: false,
      },
      {
        from: 'o-studii/vakansii',
        to: 'uslugi/studiya/vakansii',
        title: 'Вакансии',
        published: true,
      },
      {
        from: 'o-studii/vakansii/plitka',
        to: 'uslugi/studiya/vakansii/plitka',
        title: 'Мастер по плитке',
        published: true,
      },
    ])
    expect(preview.moves).toEqual(result.moves)
    expect(await slugs()).toEqual([
      'uslugi',
      'uslugi/studiya',
      'uslugi/studiya/chernovik',
      'uslugi/studiya/vakansii',
      'uslugi/studiya/vakansii/plitka',
    ])
    expect(requested).toEqual([demoSiteId])
    // Черновика на сайте не было: адрес помним, но до публикации он никуда не ведёт
    expect(await oldAddresses()).toEqual([
      'o-studii',
      'o-studii/chernovik',
      'o-studii/vakansii',
      'o-studii/vakansii/plitka',
    ])
    expect(await locationOf('/o-studii/chernovik/')).toBe(404)
    // Перенос — не правка: версия черновика и история прежние
    const after = await rowOf('uslugi/studiya/vakansii')
    expect(after.id).toBe(before.id)
    expect(after.updatedAt).toEqual(before.updatedAt)
    expect(
      await db.select().from(pageRevisions).where(eq(pageRevisions.pageId, before.id)),
    ).toHaveLength(1)
  })

  it('прежний адрес ведёт на нынешний сколько бы раз ни переносили; строка запроса цела', async () => {
    await studio()
    await add('uslugi')
    await ok(await move('o-studii', { parent: null, segment: 'studiya' }))
    await ok(await move('studiya/vakansii', { parent: 'uslugi', segment: 'rabota' }))
    expect(await locationOf('/o-studii/vakansii/plitka/?utm_source=ya')).toBe(
      '/uslugi/rabota/plitka/?utm_source=ya',
    )
    expect(await locationOf('/studiya/vakansii')).toBe('/uslugi/rabota/')
    expect(await locationOf('/o-studii')).toBe('/studiya/')
    expect(await locationOf('/o-studii/net')).toBe(404)
    const snapshot = await ok<{ pageMoves: unknown[] }>(await app.request(`${base}/snapshot`))
    expect(snapshot.pageMoves).toContainEqual({
      from: 'o-studii/vakansii',
      to: 'uslugi/rabota',
    })

    // Назад: строка с нынешним адресом ушла, остальные ведут на него
    await ok(await move('uslugi/rabota', { parent: 'studiya', segment: 'vakansii' }))
    expect(await oldAddresses()).not.toContain('studiya/vakansii')
    expect(await locationOf('/uslugi/rabota/')).toBe('/studiya/vakansii/')
    expect(await locationOf('/o-studii/vakansii/')).toBe('/studiya/vakansii/')

    // Редирект из «SEO» главнее; на страницу не с сайта прежний адрес не ведёт
    await ok(
      await send('PATCH', `${base}/settings`, {
        redirects: [{ from: '/o-studii', to: '/uslugi/' }],
      }),
    )
    expect(await locationOf('/o-studii/')).toBe('/uslugi/')
    const row = await rowOf('studiya/vakansii')
    await db
      .update(pages)
      .set({ published: null, publishedTitle: null })
      .where(eq(pages.id, row.id))
    expect(await locationOf('/uslugi/rabota/')).toBe(404)
  })

  it('освободившийся адрес заняла и тоже сменила другая страница — ведёт на последнюю', async () => {
    await add('akcia')
    await ok(await move('akcia', { parent: null, segment: 'akcia-leto' }))
    await add('akcia')
    await ok(await move('akcia', { parent: null, segment: 'akcia-zima' }))
    expect(await locationOf('/akcia/')).toBe('/akcia-zima/')
  })

  it.each([
    ['внутрь себя', 'o-studii', { parent: 'o-studii', segment: 'a' }, 409, 'внутрь неё самой'],
    [
      'внутрь вложенной',
      'o-studii',
      { parent: 'o-studii/vakansii', segment: 'a' },
      409,
      'внутрь неё самой',
    ],
    ['на занятый адрес', 'o-studii', { parent: null, segment: 'uslugi' }, 409, 'занят страницей'],
    ['слишком глубоко', 'o-studii', { parent: 'uslugi/remont', segment: 'a' }, 409, 'глубоко'],
    ['в раздел, которого нет', 'o-studii', { parent: 'net', segment: 'a' }, 409, 'Раздела /net/'],
    ['на служебный адрес', 'o-studii', { parent: null, segment: 'api' }, 409, 'служебной'],
    ['главную', 'index', { parent: 'uslugi', segment: 'a' }, 409, 'не меняется'],
    ['страницу, которой нет', 'net', { parent: null, segment: 'a' }, 404, 'не найдена'],
    ['с косой чертой в адресе', 'o-studii', { parent: null, segment: 'a/b' }, 400, ''],
  ])('не переносит %s: ничего не записано', async (_, slug, body, status, text) => {
    await studio()
    await add('uslugi')
    await add('uslugi/remont', { blocks: [cta('/o-studii/')] })
    const before = await db.select().from(pages).orderBy(pages.id)
    requested.length = 0
    const res = await move(slug, body)
    expect(res.status).toBe(status)
    expect(await messageOf(res)).toContain(text)
    expect(await db.select().from(pages).orderBy(pages.id)).toEqual(before)
    expect(await oldAddresses()).toEqual([])
    expect(requested).toEqual([])
  })

  it('тот же адрес — ничего не меняет; чужая правка черновика — 409', async () => {
    await studio()
    const same = await ok<{ moves: unknown[] }>(
      await move('o-studii/vakansii', { parent: 'o-studii', segment: 'vakansii' }),
    )
    expect(same.moves).toEqual([])
    expect(requested).toEqual([])
    const stale = await move('o-studii', {
      parent: null,
      segment: 'studiya',
      updatedAt: '2020-01-01T00:00:00.000Z',
    })
    expect(await ok(stale, 409)).toMatchObject({ error: { code: 'draft_changed' } })
    const { updatedAt } = await rowOf('o-studii')
    await ok(
      await move('o-studii', {
        parent: null,
        segment: 'studiya',
        updatedAt: updatedAt.toISOString(),
      }),
    )
  })

  it('только черновики — сайт не пересобирается, прежние адреса до публикации молчат', async () => {
    await add('a', { publish: false })
    await add('a/b', { publish: false })
    await ok(await move('a', { parent: null, segment: 'c' }))
    expect(await slugs()).toEqual(['c', 'c/b'])
    expect(await oldAddresses()).toEqual(['a', 'a/b'])
    expect(await locationOf('/a/b/')).toBe(404)
    expect(requested).toEqual([])
  })

  it('сбой посреди переноса откатывает всё', async () => {
    await studio()
    await add('uslugi', { blocks: [cta('/o-studii/')] })
    const before = [await db.select().from(pages).orderBy(pages.id), await siteRow()]
    await expect(
      movePage(
        db,
        demoSiteId,
        'o-studii',
        { parent: null, segment: 'studiya' },
        {
          siteUrl: undefined,
          learn: { moveLinks: () => Promise.reject(new Error('сбой')) },
        },
      ),
    ).rejects.toThrow('сбой')
    expect([await db.select().from(pages).orderBy(pages.id), await siteRow()]).toEqual(before)
    expect(await oldAddresses()).toEqual([])
  })
})

describe('ссылки идут за страницей', () => {
  const definition = CustomBlockDraft.parse({
    key: 'offer',
    title: 'Предложение',
    description: 'Одна ссылка',
    category: 'about',
    fields: [
      { type: 'text', name: 'note', label: 'Заметка' },
      { type: 'link', name: 'more', label: 'Ссылка' },
    ],
    template: '<a href="{{ more.href }}">{{ more.label }}</a>',
    css: '',
    example: { note: 'Текст', more: button('/') },
  })

  it('черновики, сайт, свой блок, шапка, подвал и настройки — одной транзакцией', async () => {
    await studio()
    const { script: _script, placement: _placement, ...stored } = definition
    await db.insert(customBlocks).values({
      siteId: demoSiteId,
      key: 'offer',
      draft: stored,
      published: stored,
      publishedAt: new Date(),
    })
    const custom = {
      id: 'offer',
      type: 'custom:offer',
      props: { note: '/o-studii/', more: button('/o-studii/vakansii/#top') },
    }
    await add('uslugi', { blocks: [cta('/o-studii/?a=1'), custom] })
    await ok(
      await send('PUT', pageUrl('uslugi'), {
        title: 'uslugi',
        content: { blocks: [cta('https://example.ru/o-studii/'), cta('/o-studii-2/', 'cta-2')] },
      }),
    )
    await add('kontakty', { blocks: [cta('/o-studii')] })
    const header = {
      ...defaultHeader,
      menu: [{ label: 'О нас', page: 'o-studii' }],
      button: { label: 'Работа', page: 'o-studii/vakansii', block: undefined },
    }
    await db
      .update(sites)
      .set({
        headerPublished: header,
        headerDraft: header,
        settings: {
          ...clean.settings,
          redirects: [{ from: '/about', to: '/o-studii/' }],
          cookies: { policyPage: 'o-studii' },
          fromNextVersion: '/o-studii/',
        },
      })
      .where(eq(sites.id, demoSiteId))
    const untouched = await rowOf('kontakty')

    await ok(await move('o-studii', { parent: null, segment: 'studiya' }))

    const page = await rowOf('uslugi')
    expect(page.published?.blocks).toMatchObject([
      { props: { button: { href: '/studiya/?a=1' } } },
      { props: { note: '/o-studii/', more: { href: '/studiya/vakansii/#top' } } },
    ])
    expect(page.draft.blocks).toMatchObject([
      { props: { button: { href: 'https://example.ru/studiya/' } } },
      { props: { button: { href: '/o-studii-2/' } } },
    ])
    const linked = await rowOf('kontakty')
    expect(linked.draft).toEqual(linked.published)
    expect(linked.updatedAt.getTime()).toBeGreaterThan(untouched.updatedAt.getTime())
    const site = await siteRow()
    for (const saved of [site.headerDraft, site.headerPublished]) {
      expect(saved).toMatchObject({
        menu: [{ page: 'studiya' }],
        button: { page: 'studiya/vakansii' },
      })
    }
    expect(site.settings).toMatchObject({
      redirects: [{ from: '/about', to: '/studiya/' }],
      cookies: { policyPage: 'studiya' },
      fromNextVersion: '/o-studii/',
    })
    // История публикаций не переписывается
    const [revision] = await db
      .select()
      .from(pageRevisions)
      .where(eq(pageRevisions.pageId, linked.id))
    expect(revision?.content.blocks).toMatchObject([{ props: { button: { href: '/o-studii' } } }])
  })

  it('прежняя версия шапки возвращается с нынешними адресами', async () => {
    await add('o-studii')
    const header = { ...defaultHeader, menu: [{ label: 'О нас', page: 'o-studii' }] }
    await ok(await send('PUT', `${base}/header`, header))
    await ok(await send('POST', `${base}/header/publish`))
    await ok(await move('o-studii', { parent: null, segment: 'studiya' }))
    const [version] = await ok<{ id: string }[]>(await send('GET', `${base}/header/revisions`))
    const restored = await ok<{ draft: { menu: unknown[] } }>(
      await send('POST', `${base}/header/revisions/${version?.id}/restore`),
    )
    expect(restored.draft.menu).toMatchObject([{ label: 'О нас', page: 'studiya' }])
  })

  it('обучение: оферта и форма репетитора', async () => {
    await add('oferta')
    const course = {
      title: 'Курс',
      description: '',
      modules: [],
      exerciseSets: ['basic' as const],
      tutorFormPath: '/oferta/#forma',
    }
    await db.insert(learnSalesSettings).values({ siteId: demoSiteId, offerPath: '/oferta/' })
    await db
      .insert(learnCourses)
      .values({ siteId: demoSiteId, slug: 'kurs', position: 0, draft: course, published: course })
    await ok(await move('oferta', { parent: null, segment: 'dogovor' }))
    expect(await db.select().from(learnSalesSettings)).toMatchObject([{ offerPath: '/dogovor/' }])
    expect(await db.select().from(learnCourses)).toMatchObject([
      {
        draft: { tutorFormPath: '/dogovor/#forma' },
        published: { tutorFormPath: '/dogovor/#forma' },
      },
    ])
  })

  it('страницы документов: согласие не переносится, политика — только выбранная', async () => {
    await add('privacy')
    await add('consent')
    await add('dokumenty')
    for (const slug of ['privacy', 'consent']) {
      const res = await move(slug, { parent: 'dokumenty', segment: slug })
      expect(res.status).toBe(409)
      const preview = await send('GET', `${pageUrl(slug)}/move?parent=dokumenty&segment=${slug}`)
      expect(await messageOf(preview)).toBe(await messageOf(res))
    }
    await ok(await send('PATCH', `${base}/settings`, { cookies: { policyPage: 'privacy' } }))
    await ok(await move('privacy', { parent: 'dokumenty', segment: 'politika' }))
    expect((await siteRow()).settings).toMatchObject({
      cookies: { policyPage: 'dokumenty/politika' },
    })
  })
})

describe('удаление раздела', () => {
  it('вложенные поднимаются на уровень выше, с редиректами и ссылками', async () => {
    await studio()
    await add('uslugi', { blocks: [cta('/o-studii/vakansii/plitka/')] })
    requested.length = 0
    const preview = await ok(await send('GET', `${pageUrl('o-studii/vakansii')}/removal`))
    expect(preview).toEqual({
      planVersion: expect.any(String),
      moves: [
        {
          from: 'o-studii/vakansii/plitka',
          to: 'o-studii/plitka',
          title: 'Мастер по плитке',
          published: true,
        },
      ],
    })
    expect((await removeSeen('o-studii/vakansii')).status).toBe(204)
    expect(await slugs()).toEqual(['o-studii', 'o-studii/plitka', 'uslugi'])
    expect(await locationOf('/o-studii/vakansii/plitka/')).toBe('/o-studii/plitka/')
    expect(await locationOf('/o-studii/vakansii/')).toBe(404)
    expect((await rowOf('uslugi')).published?.blocks).toMatchObject([
      { props: { button: { href: '/o-studii/plitka/' } } },
    ])
    expect(requested).toEqual([demoSiteId])
  })

  it('вложенная может занять адрес самого раздела', async () => {
    await add('a')
    await add('a/a', { title: 'Внутри' })
    await add('a/a/c')
    await add('a/c')
    expect((await removeSeen('a')).status).toBe(204)
    expect(await slugs()).toEqual(['a', 'a/c', 'c'])
    expect((await rowOf('a')).title).toBe('Внутри')
    expect(await locationOf('/a/a/')).toBe('/a/')
  })

  it('адрес наверху занят — 409 с названием страницы, ничего не удалено', async () => {
    await studio()
    await add('vakansii', { title: 'Старые вакансии' })
    const res = await removeSeen('o-studii')
    expect(res.status).toBe(409)
    expect(await messageOf(res)).toContain('«Старые вакансии»')
    expect(await slugs()).toHaveLength(4)
    expect((await send('GET', `${pageUrl('o-studii')}/removal`)).status).toBe(409)
    expect((await send('DELETE', `${pageUrl('net')}?page=${demoSiteId}`)).status).toBe(404)
  })

  it('раздел не был на сайте, вложенная была — сайт пересобирается', async () => {
    await add('a', { publish: false })
    await add('a/b')
    requested.length = 0
    expect((await removeSeen('a')).status).toBe(204)
    expect(requested).toEqual([demoSiteId])
  })
})

/** Удаление, как из админки: страница названа, по адресу — именно она */
const removeSeen = async (slug: string, headers?: Headers) =>
  send('DELETE', `${pageUrl(slug)}?page=${(await rowOf(slug)).id}`, undefined, headers)

describe('ссылки на прежний адрес держат страницу-документ', () => {
  const zapis = (policyUrl: string) => ({
    title: 'Запись',
    content: {
      blocks: [
        {
          id: 'lead',
          type: 'form',
          props: {
            title: 'Заявка',
            fields: [{ name: 'phone', type: 'phone', label: 'Телефон', required: true }],
            policyUrl,
          },
        },
      ],
    },
  })

  /** /politika → /docs/politika, а на /zapis вернули версию формы с прежней ссылкой */
  async function movedPolicy() {
    await add('politika', { title: 'Политика' })
    await add('docs')
    await ok(await send('PUT', pageUrl('zapis'), zapis('/politika')))
    await ok(await send('POST', `${pageUrl('zapis')}/publish`))
    await ok(await move('politika', { parent: 'docs', segment: 'politika' }))
    expect((await rowOf('zapis')).published?.blocks).toMatchObject([
      { props: { policyUrl: '/docs/politika' } },
    ])
    const [version] = await ok<{ id: string }[]>(await send('GET', `${pageUrl('zapis')}/revisions`))
    const { updatedAt } = await rowOf('zapis')
    await ok(
      await send('POST', `${pageUrl('zapis')}/revisions/${version?.id}/restore`, {
        updatedAt: updatedAt.toISOString(),
      }),
    )
    await ok(await send('POST', `${pageUrl('zapis')}/publish`))
    expect((await rowOf('zapis')).published?.blocks).toMatchObject([
      { props: { policyUrl: '/politika' } },
    ])
  }

  it('форма: вернули старую версию со ссылкой на прежний адрес — политику не удалить', async () => {
    await movedPolicy()
    expect(await locationOf('/politika/')).toBe('/docs/politika/')
    const res = await removeSeen('docs/politika')
    expect(res.status).toBe(409)
    expect(await messageOf(res)).toContain('политика формы «Заявка» на странице /zapis')
    expect(await slugs()).toContain('docs/politika')
    expect(await locationOf('/politika/')).toBe('/docs/politika/')
  })

  it('на прежнем адресе опубликована другая страница — ссылка уже её', async () => {
    await movedPolicy()
    // Черновик на прежнем адресе ссылку не забирает: на сайте его нет
    await add('politika', { title: 'Новая политика', publish: false })
    expect((await removeSeen('docs/politika')).status).toBe(409)
    await ok(await send('POST', `${pageUrl('politika')}/publish`))
    expect((await removeSeen('docs/politika')).status).toBe(204)
    expect((await removeSeen('politika')).status).toBe(409)
  })

  it('черновик перенесли на прежний адрес и с него: редирект и защита политики на месте', async () => {
    await movedPolicy()
    await add('tmp', { title: 'Черновик', publish: false })
    await ok(await move('tmp', { parent: null, segment: 'politika' }))
    expect(await locationOf('/politika/')).toBe('/docs/politika/')
    expect((await removeSeen('docs/politika')).status).toBe(409)

    // Уехал: ссылка формы с самого начала вела на политику, а не на него
    await ok(await move('politika', { parent: null, segment: 'tmp' }))
    expect((await rowOf('zapis')).published?.blocks).toMatchObject([
      { props: { policyUrl: '/politika' } },
    ])
    expect(await locationOf('/politika/')).toBe('/docs/politika/')
  })

  it('черновик уехал с адреса, который ведёт дальше таблица «SEO»: ссылки на него — туда же', async () => {
    await add('docs')
    await add('docs/pravila')
    const redirects = [{ from: '/politika', to: '/docs/pravila/' }]
    await ok(await send('PATCH', `${base}/settings`, { redirects }))
    await ok(await send('PUT', pageUrl('zapis'), zapis('/politika')))
    await ok(await send('POST', `${pageUrl('zapis')}/publish`))
    await add('tmp', { title: 'Черновик', publish: false })
    await ok(await move('tmp', { parent: null, segment: 'politika' }))
    await ok(await move('politika', { parent: null, segment: 'tmp2' }))
    expect((await rowOf('zapis')).published?.blocks).toMatchObject([
      { props: { policyUrl: '/politika' } },
    ])
    expect(await locationOf('/politika/')).toBe('/docs/pravila/')
  })

  it('редирект из «SEO» на прежний адрес — тоже', async () => {
    await add('akcia')
    await ok(await move('akcia', { parent: null, segment: 'skidki' }))
    await ok(
      await send('PATCH', `${base}/settings`, { redirects: [{ from: '/sale', to: '/akcia/' }] }),
    )
    const res = await removeSeen('skidki')
    expect(res.status).toBe(409)
    expect(await messageOf(res)).toContain('/sale → /akcia/')
  })
})

describe('старая вкладка', () => {
  it.each(['move', 'removal'])(
    '%s требует заново подтвердить состав адресов и публикацию',
    async (action) => {
      await add('team')
      await add('team/ivan', { publish: false })
      const { id } = await rowOf('team')
      const preview = async () => {
        const path = action === 'move' ? 'move?segment=experts' : 'removal'
        const { planVersion } = await ok<{ planVersion: string }>(
          await send('GET', `${pageUrl('team')}/${path}`),
        )
        return planVersion
      }
      const apply = (planVersion: string) =>
        action === 'move'
          ? send('POST', `${pageUrl('team')}/move`, {
              segment: 'experts',
              parent: null,
              page: id,
              planVersion,
            })
          : send('DELETE', `${pageUrl('team')}?page=${id}&planVersion=${planVersion}`)
      const first = await preview()
      await add('team/petr')
      expect((await apply(first)).status).toBe(409)
      const second = await preview()
      await ok(await send('POST', `${pageUrl('team/ivan')}/publish`))
      expect((await apply(second)).status).toBe(409)
      const third = await preview()
      await ok(await move('team/petr', { parent: 'team', segment: 'anna' }))
      expect((await apply(third)).status).toBe(409)
      expect(await slugs()).toEqual(['team', 'team/anna', 'team/ivan'])
      expect((await apply(await preview())).status).toBe(action === 'move' ? 200 : 204)
    },
  )

  it('перенос меняет версию ссылки на окно, даже если прежний адрес заняли снова', async () => {
    await add('uslugi')
    await add('ceny', { title: 'Цены', publish: false })
    const block = cta('/ceny/')
    const blocks = [
      { ...block, props: { ...block.props, button: { ...button('/ceny/'), window: true } } },
    ]
    await add('glavnaya', { blocks, publish: false })
    const { updatedAt } = await rowOf('glavnaya')
    await ok(await move('ceny', { parent: 'uslugi', segment: 'ceny' }))
    await add('ceny', { title: 'Архив' })
    const stale = await send('PUT', pageUrl('glavnaya'), {
      title: 'Правка',
      content: { blocks },
      updatedAt: updatedAt.toISOString(),
    })
    expect(stale.status).toBe(409)
    expect((await rowOf('glavnaya')).draft.blocks).toMatchObject([
      { props: { button: { href: '/uslugi/ceny/', window: true } } },
    ])
  })

  it('прежняя ссылка на неопубликованную страницу доведёт до неё после публикации', async () => {
    await add('uslugi')
    await add('ceny', { title: 'Цены', publish: false })
    await ok(await move('ceny', { parent: 'uslugi', segment: 'ceny' }))
    await ok(await send('POST', `${pageUrl('uslugi/ceny')}/publish`))
    expect(await locationOf('/ceny/')).toBe('/uslugi/ceny/')

    // Вернулась на прежний адрес: сама на себя не ведёт
    await ok(await move('uslugi/ceny', { parent: null, segment: 'ceny' }))
    const snapshot = await ok<{ pageMoves: { from: string; to: string }[] }>(
      await app.request(`${base}/snapshot`),
    )
    expect(snapshot.pageMoves).toEqual([{ from: 'uslugi/ceny', to: 'ceny' }])
  })

  it('на адрес удалённого раздела поднялась вложенная с той же версией: чужая вкладка её не трогает', async () => {
    await add('a', { title: 'Раздел', publish: false })
    await add('a/a', { title: 'Статья', publish: false })
    // Страницы одного импорта создаются одной транзакцией: время правки у них общее
    const same = new Date('2026-12-01T10:00:00.000Z')
    await db.update(pages).set({ updatedAt: same }).where(eq(pages.siteId, demoSiteId))
    const opened = await rowOf('a')
    const version = { updatedAt: same.toISOString(), page: opened.id }
    expect((await send('DELETE', `${pageUrl('a')}?page=${opened.id}`)).status).toBe(204)
    const risen = await rowOf('a')
    expect(risen).toMatchObject({ title: 'Статья', updatedAt: same })

    // Вкладка с удалённым разделом: адрес и версия совпали, страница — нет
    const draft = { title: 'Раздел, правка', content: { blocks: [cta('/')] } }
    const saved = await send('PUT', pageUrl('a'), { ...draft, ...version })
    expect(saved.status).toBe(409)
    expect(await messageOf(saved)).toContain('удалили или перенесли')
    const published = await send('POST', `${pageUrl('a')}/publish`, version)
    expect(published.status).toBe(409)
    expect(await rowOf('a')).toMatchObject({
      title: 'Статья',
      draft: { blocks: [] },
      published: null,
    })
    expect(requested).toEqual([])

    // Вкладка с самой статьёй сохраняет и публикует её по новому адресу без спора
    const own = { updatedAt: same.toISOString(), page: risen.id }
    const next = await ok<{ updatedAt: string }>(
      await send('PUT', pageUrl('a'), { ...draft, ...own }),
    )
    await ok(
      await send('POST', `${pageUrl('a')}/publish`, { updatedAt: next.updatedAt, page: risen.id }),
    )
    expect(await rowOf('a')).toMatchObject({
      title: 'Раздел, правка',
      publishedTitle: 'Раздел, правка',
    })
    // Без версии id сверяется тоже: страницу при этом не создают заново
    const other = await send('PUT', pageUrl('a'), { ...draft, page: opened.id })
    expect(other.status).toBe(409)
  })

  it('удаление без id сохраняет новую страницу на месте удалённой', async () => {
    await add('sale')
    expect((await removeSeen('sale')).status).toBe(204)
    await add('sale', { title: 'Заявки' })
    const created = await rowOf('sale')
    expect((await send('DELETE', pageUrl('sale'))).status).toBe(409)
    expect(await rowOf('sale')).toEqual(created)
  })

  it('удаление без id сохраняет обе поднятые страницы и их историю', async () => {
    for (const slug of ['a', 'a/a', 'a/a/a']) await add(slug)
    const first = await rowOf('a/a')
    const second = await rowOf('a/a/a')
    expect((await removeSeen('a')).status).toBe(204)
    const res = await send('DELETE', pageUrl('a'))
    expect(res.status).toBe(409)
    expect(await messageOf(res)).toMatch(/обновите страницу админки/i)
    for (const [slug, id] of [
      ['a', first.id],
      ['a/a', second.id],
    ] as const) {
      expect((await rowOf(slug)).id).toBe(id)
      expect(
        await db.select().from(pageRevisions).where(eq(pageRevisions.pageId, id)),
      ).toHaveLength(1)
    }
  })

  it('перенос раздела сохраняет редирект с адреса вложенного черновика внутри петли', async () => {
    await add('a')
    await add('a/d', { publish: false })
    await ok(
      await send('PATCH', `${base}/settings`, {
        redirects: [
          { from: '/b/d', to: '/a/' },
          { from: '/b', to: '/b/d/' },
        ],
      }),
    )
    await ok(await move('a', { parent: null, segment: 'b' }))
    expect((await siteRow()).settings).toMatchObject({ redirects: [{ from: '/b/d', to: '/b/' }] })
    expect(await locationOf('/b/d/')).toBe('/b/')
  })

  it('на адрес удалённого раздела поднялась вложенная: второе подтверждение её не удаляет', async () => {
    await add('a', { title: 'Раздел', publish: false })
    await add('a/a', { title: 'Статья', publish: false })
    const { id } = await rowOf('a')
    const remove = () => send('DELETE', `${pageUrl('a')}?page=${id}`)
    expect((await remove()).status).toBe(204)
    const again = await remove()
    expect(again.status).toBe(409)
    expect(await messageOf(again)).toContain('другая страница')
    // Прежняя админка id не передаёт
    expect((await send('DELETE', pageUrl('a'))).status).toBe(409)
    expect((await rowOf('a')).title).toBe('Статья')
    // Переносит такое окно тоже не её
    const res = await move('a', { parent: null, segment: 'b', page: id })
    expect(res.status).toBe(409)
    expect(await slugs()).toEqual(['a'])
  })
})

describe('права', () => {
  it('удаление раздела с вложенными — ещё и перенос: токену без публикации нельзя', async () => {
    await add('sek', { publish: false })
    await add('sek/live')
    await add('odna')
    requested.length = 0
    const { token } = await api.createToken(demoSiteId, 'удаление', {
      publish: false,
      delete: true,
    })
    const headers = { authorization: `Bearer ${token}` }
    const res = await removeSeen('sek', headers)
    expect(res.status).toBe(403)
    const message = await messageOf(res)
    expect(message).toContain('Внутри есть страницы')
    expect(message).toContain('--publish on')
    expect(await slugs()).toEqual(['odna', 'sek', 'sek/live'])
    expect(requested).toEqual([])
    // Страницу без вложенных — можно, а с правом публикации — и раздел
    expect((await removeSeen('odna', headers)).status).toBe(204)
    const full = await api.createToken(demoSiteId, 'всё', { publish: true, delete: true })
    const allowed = { authorization: `Bearer ${full.token}` }
    expect((await removeSeen('sek', allowed)).status).toBe(204)
    expect(await slugs()).toEqual(['live'])
  })

  it('токен переносит только с правом публикации; редактор и администратор сайта — да', async () => {
    await add('a')
    const drafts = await api.createToken(demoSiteId, 'черновики', { publish: false, delete: false })
    const denied = await move(
      'a',
      { parent: null, segment: 'b' },
      { authorization: `Bearer ${drafts.token}` },
    )
    expect(denied.status).toBe(403)
    expect(await messageOf(denied)).toContain('--publish on')
    expect(await slugs()).toEqual(['a'])
    const publishing = await api.createToken(demoSiteId, 'с публикацией', { publish: true })
    await ok(
      await move(
        'a',
        { parent: null, segment: 'b' },
        { authorization: `Bearer ${publishing.token}` },
      ),
    )
    for (const [role, from, segment] of [
      ['editor', 'b', 'c'],
      ['client', 'c', 'd'],
    ] as const) {
      const { headers } = await api.loginAs(role)
      await ok(await move(from, { parent: null, segment }, headers))
    }
  })

  it('чужой сайт — 404, без входа — 401', async () => {
    await add('a')
    const other = await api.createSite()
    const { headers } = await api.loginAs('editor', other)
    expect((await move('a', { parent: null, segment: 'b' }, headers)).status).toBe(404)
    expect((await move('a', { parent: null, segment: 'b' }, {})).status).toBe(401)
    expect((await app.request(`${pageUrl('a')}/removal`)).status).toBe(401)
  })
})

describe('заявки', () => {
  const form = {
    id: 'lead',
    type: 'form',
    props: {
      title: 'Заявка',
      fields: [{ name: 'phone', type: 'phone', label: 'Телефон', required: true }],
      policyUrl: '/privacy',
    },
  }
  const submit = (slug: string) =>
    app.request(`/api/forms/${demoSiteId}/${encodeURIComponent(slug)}/lead`, {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        accept: 'text/html',
        origin: 'https://example.ru',
      },
      body: new URLSearchParams({ phone: '+7 900 123-45-67', consent: 'yes' }).toString(),
    })

  it('форма вложенной страницы и форма с прежнего адреса: заявка у страницы, не потеряна', async () => {
    await add('uslugi')
    await add('uslugi/zapis', { title: 'Запись', blocks: [form] })
    const first = await submit('uslugi/zapis')
    expect(first.status).toBe(303)
    expect(first.headers.get('location')).toBe(
      'https://example.ru/uslugi/zapis?sent=lead#lead-sent',
    )
    await ok(await move('uslugi/zapis', { parent: null, segment: 'zapis' }))
    // Сайт ещё не пересобран: посетитель стоит на прежней странице и возвращается на неё же
    const late = await submit('uslugi/zapis')
    expect(late.status).toBe(303)
    expect(late.headers.get('location')).toContain('/uslugi/zapis?sent=lead')
    expect((await submit('uslugi/net')).status).toBe(404)

    const { id } = await rowOf('zapis')
    const saved = await db.select().from(leads).where(eq(leads.siteId, demoSiteId))
    expect(saved.map((lead) => [lead.pageId, lead.pageSlug]).sort()).toEqual([
      [id, 'uslugi/zapis'],
      [id, 'zapis'],
    ])
    // В списке и отчёте обе — у нынешнего адреса страницы
    const list = await ok<{ items: { pageSlug: string }[] }>(await send('GET', `${base}/leads`))
    expect(list.items.map((lead) => lead.pageSlug)).toEqual(['zapis', 'zapis'])
  })
})

describe('заявка со старой вкладки, когда прежний адрес занят', () => {
  const formOf = (consentText: string) => ({
    id: 'lead',
    type: 'form',
    props: {
      title: 'Заявка',
      fields: [{ name: 'phone', type: 'phone', label: 'Телефон', required: true }],
      consentText,
      policyUrl: '/privacy',
    },
  })
  const submit = (seenAt: Date | null) =>
    app.request(
      `/api/forms/${demoSiteId}/zapis/lead?v=${encodeURIComponent(seenAt?.toISOString() ?? '')}`,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          accept: 'text/html',
          origin: 'https://example.ru',
        },
        body: new URLSearchParams({ phone: '+7 900 123-45-67', consent: 'yes' }).toString(),
      },
    )
  const saved = () => db.select().from(leads).where(eq(leads.siteId, demoSiteId))
  beforeEach(async () => void (await db.delete(leads).where(eq(leads.siteId, demoSiteId))))

  it('уходит той странице, которую видел человек, с её согласием', async () => {
    await add('zapis', { title: 'Запись', blocks: [formOf('Согласие первой')] })
    const first = await rowOf('zapis')
    await add('arhiv')
    await ok(await move('zapis', { parent: 'arhiv', segment: 'zapis' }))
    // Копия с теми же id блоков встала на освободившийся адрес
    await add('zapis-kopiya', { title: 'Копия', blocks: [formOf('Согласие копии')] })
    await ok(await move('zapis-kopiya', { parent: null, segment: 'zapis' }))
    const copy = await rowOf('zapis')

    expect((await submit(first.publishedAt)).status).toBe(303)
    expect(await saved()).toMatchObject([
      { pageId: first.id, pageSlug: 'arhiv/zapis', consentText: 'Согласие первой' },
    ])
    await db.delete(leads).where(eq(leads.siteId, demoSiteId))
    expect((await submit(copy.publishedAt)).status).toBe(303)
    expect((await submit(new Date(0))).status).toBe(200)
    expect((await saved()).map((lead) => lead.pageId)).toEqual(
      expect.arrayContaining([copy.id, null]),
    )
  })

  it('подвал на прежнем адресе возвращает к исходной странице и сохраняет заявку у неё', async () => {
    await add('privacy')
    await db
      .update(sites)
      .set({
        footerPublished: { layout: 'big' },
        settings: { cookies: { policyPage: 'privacy' } },
      })
      .where(eq(sites.id, demoSiteId))
    await add('zapis')
    const first = await rowOf('zapis')
    await add('arhiv')
    await add('dizain')
    await ok(await move('zapis', { parent: 'arhiv', segment: 'zapis' }))
    await ok(await move('dizain', { parent: null, segment: 'zapis' }))
    const res = await app.request(`/api/forms/${demoSiteId}/zapis/~footer?p=${first.id}`, {
      method: 'POST',
      headers: { origin: 'https://example.ru', accept: 'text/html' },
      body: new URLSearchParams({ phone: '+7 900 123-45-67', consent: 'yes' }),
    })
    expect(res.status).toBe(303)
    expect(res.headers.get('location')).toBe(
      'https://example.ru/arhiv/zapis?sent=~footer#~footer-sent',
    )
    expect(await saved()).toMatchObject([
      { pageId: first.id, pageSlug: 'arhiv/zapis', source: 'footer' },
    ])
  })

  it('документ политики перенесли: заявка записывает адрес, который видел посетитель', async () => {
    const withPolicy = (consentText: string) => {
      const block = formOf(consentText)
      return { ...block, props: { ...block.props, policyUrl: '/politika' } }
    }
    await add('politika', { title: 'Политика' })
    await add('docs')
    await add('zapis', { title: 'Запись', blocks: [withPolicy('Согласие')] })
    const { publishedAt } = await rowOf('zapis')
    // Ссылку в опубликованной форме перенос правит на месте: ни времени публикации, ни версии в
    // истории он не меняет
    await ok(await move('politika', { parent: 'docs', segment: 'politika' }))
    expect(await rowOf('zapis')).toMatchObject({ publishedAt })
    expect((await submit(publishedAt)).status).toBe(303)
    expect(await saved()).toMatchObject([
      { consentText: 'Согласие', consentPolicyUrl: '/docs/politika', pageVersion: 1 },
    ])

    // Вкладка прежней публикации — по-прежнему со своим согласием из истории
    await db.delete(leads).where(eq(leads.siteId, demoSiteId))
    await add('zapis', { title: 'Запись', blocks: [withPolicy('Согласие новое')] })
    expect((await submit(publishedAt)).status).toBe(303)
    expect(await saved()).toMatchObject([{ consentText: 'Согласие', pageVersion: 1 }])
  })

  it('на прежнем адресе страница без формы — заявка не теряется', async () => {
    await add('zapis', { title: 'Запись', blocks: [formOf('Согласие')] })
    const first = await rowOf('zapis')
    await ok(await move('zapis', { parent: null, segment: 'zapis-2' }))
    await add('drugaya')
    await ok(await move('drugaya', { parent: null, segment: 'zapis' }))
    expect((await submit(first.publishedAt)).status).toBe(303)
    expect((await saved()).map((lead) => lead.pageId)).toEqual([first.id])
  })
})

describe('крошки предпросмотра: что отдаёт API админке', () => {
  const photo = {
    id: 'hero',
    type: 'hero',
    props: { variant: 'cover', title: 'Ремонт', image: undefined as unknown },
  }

  it('цели шапки — с заголовком на сайте, а у вложенной шапка не прозрачная', async () => {
    await add('uslugi', { title: 'Услуги' })
    await add('uslugi/remont', { title: 'Ремонт' })
    await add('uslugi/dizain', { title: 'Дизайн', publish: false })
    await ok(await send('PUT', pageUrl('uslugi'), { title: 'Все услуги', content: { blocks: [] } }))

    const { targets } = await ok<{ targets: HeaderTargetPage[] }>(
      await send('GET', `${base}/header`),
    )
    const target = (slug: string) => targets.find((page) => page.slug === slug)
    expect(target('uslugi')).toMatchObject({ title: 'Все услуги', publishedTitle: 'Услуги' })
    expect(target('uslugi/dizain')).toMatchObject({ publishedTitle: null, published: false })

    const [row] = await db
      .select({ published: pages.published })
      .from(pages)
      .where(and(eq(pages.siteId, demoSiteId), eq(pages.slug, 'index')))
    const blocks = [
      { ...photo, props: { ...photo.props, image: { mediaId: demoSiteId, alt: '' } } },
    ]
    for (const slug of ['uslugi', 'uslugi/remont']) {
      await db
        .update(pages)
        .set({ published: { ...row?.published, blocks } as never })
        .where(and(eq(pages.siteId, demoSiteId), eq(pages.slug, slug)))
    }
    const after = await ok<{ targets: HeaderTargetPage[] }>(await send('GET', `${base}/header`))
    const overlay = (slug: string) => after.targets.find((page) => page.slug === slug)?.overlay
    expect([overlay('uslugi'), overlay('uslugi/remont')]).toEqual([true, false])
  })

  it('черновик по ссылке — с заголовками страниц и подписью главной, редактору — тоже', async () => {
    await add('uslugi', { title: 'Услуги', publish: false })
    await add('uslugi/remont', { title: 'Ремонт', publish: false })
    await ok(await send('PATCH', `${base}/settings`, { searchMarkup: { homeLabel: 'Начало' } }))
    const { token } = await ok<{ token: string }>(
      await send('POST', `${base}/preview-links`, { name: 'Крошки', days: 1 }),
      201,
    )
    const snapshot = await ok<{
      site: { homeLabel: string }
      pages: { slug: string; title: string }[]
    }>(await app.request(`/api/preview/${token}/uslugi/remont`))
    expect(snapshot.site.homeLabel).toBe('Начало')
    expect(snapshot.pages.find((page) => page.slug === 'uslugi')?.title).toBe('Услуги')

    const site = await ok<{ seo: { homeLabel: string } }>(await send('GET', base))
    expect(site.seo.homeLabel).toBe('Начало')
  })
})
