import { hero, type PageContent, type PageContentInput } from '@averra/schema'
import { defaultTheme } from '@averra/tokens'
import { and, eq } from 'drizzle-orm'
import { testClient } from 'hono/testing'
import { afterAll, describe, expect, it } from 'vitest'
import { pages as pagesTable, sites as sitesTable } from '../../db/schema'
import { createTestApi } from '../../testing'
import { legalPageUses } from './legal-uses'
import { sitesRepo } from './repo'

// Новый сайт в базе, список, создание и удаление страниц.
// Каждый тест заводит свой сайт: тесты не зависят ни от демо-сайта, ни друг от друга. API сайтов
// не создаёт (одна установка — один сайт), поэтому сайт кладётся в базу напрямую

const { app, db, close, loginAs } = await createTestApi()
// Права ролей проверяет auth/access.test.ts, здесь — сами сайты и страницы глазами владельца
const owner = await loginAs('owner')
const sites = testClient(app, undefined, undefined, { headers: owner.headers }).api.sites
const [demo] = await (await sites.$get()).json()
if (!demo) throw new Error('Демо-сайт не создался')

afterAll(close)

const missingSiteId = '00000000-0000-4000-8000-000000000000'

const otherContent: PageContentInput = {
  blocks: [
    {
      id: 'cta',
      type: 'cta',
      props: { title: 'Звоните', button: { label: 'Позвонить', href: 'tel:+70000000000' } },
    },
  ],
}

const newSite = (name = 'Тестовый сайт') => sitesRepo(db).createSite(name, defaultTheme)

async function listPages(siteId: string) {
  const res = await sites[':siteId'].pages.$get({ param: { siteId } })
  if (res.status !== 200) throw new Error(`Ожидали 200, пришёл ${res.status}`)
  return res.json()
}

const slugsOf = async (siteId: string) => (await listPages(siteId)).map((page) => page.slug)

async function createPage(siteId: string, slug: string, template?: 'empty' | 'hero') {
  const res = await sites[':siteId'].pages.$post({
    param: { siteId },
    json: { slug, title: `Страница ${slug}`, template },
  })
  if (res.status !== 201) throw new Error(`Ожидали 201, пришёл ${res.status}`)
  return res.json()
}

async function getPage(siteId: string, slug: string) {
  const res = await sites[':siteId'].pages[':slug'].$get({ param: { siteId, slug } })
  if (res.status !== 200) throw new Error(`Ожидали 200, пришёл ${res.status}`)
  return res.json()
}

const remove = async (siteId: string, slug: string) =>
  sites[':siteId'].pages[':slug'].$delete({
    param: { siteId, slug },
    query: { page: (await getPage(siteId, slug)).id },
  })

async function publishedSlugs(siteId: string) {
  const res = await sites[':siteId'].snapshot.$get({ param: { siteId } })
  if (res.status !== 200) throw new Error(`Ожидали 200, пришёл ${res.status}`)
  return (await res.json()).pages.map((page) => page.slug)
}

/** Запрос в обход типизированного клиента: чтобы прислать то, что типы бы не пропустили */
const sendJson = (method: 'POST' | 'PUT', path: string, body: unknown) =>
  app.request(path, {
    method,
    headers: { ...owner.headers, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })

describe('новый сайт', () => {
  it('появляется с темой по умолчанию и пустой неопубликованной главной', async () => {
    const created = await newSite('Студия йоги')
    expect(created.name).toBe('Студия йоги')
    const site = await sites[':siteId'].$get({ param: { siteId: created.id } })
    expect(await site.json()).toMatchObject({ theme: defaultTheme })

    const all = await (await sites.$get()).json()
    expect(all).toContainEqual({ id: created.id, name: 'Студия йоги' })
    // Новый сайт не встаёт перед демо: сайт установки — созданный первым
    expect(all[0]?.id).toBe(demo.id)

    expect(await listPages(created.id)).toEqual([
      expect.objectContaining({
        slug: 'index',
        title: 'Студия йоги',
        publishedAt: null,
        hasUnpublishedChanges: true,
      }),
    ])
    expect((await getPage(created.id, 'index')).draft).toEqual({ blocks: [] })
    expect(await publishedSlugs(created.id)).toEqual([])
  })
})

describe('список страниц', () => {
  it('показывает, есть ли у страницы неопубликованные изменения', async () => {
    const site = await newSite()
    const param = { siteId: site.id, slug: 'o-nas' }
    const page = sites[':siteId'].pages[':slug']
    const row = async () => (await listPages(site.id)).find((p) => p.slug === 'o-nas')

    await createPage(site.id, 'o-nas', 'hero')
    expect(await row()).toMatchObject({ hasUnpublishedChanges: true, publishedAt: null })

    await page.publish.$post({ param, json: {} })
    const published = await row()
    expect(published?.hasUnpublishedChanges).toBe(false)
    expect(Number.isNaN(Date.parse(published?.publishedAt ?? ''))).toBe(false)

    // То же содержимое, сохранённое ещё раз с ключами в другом порядке, — не изменение
    const { title, draft } = await getPage(site.id, 'o-nas')
    const reversed = (value: object) => Object.fromEntries(Object.entries(value).reverse())
    const reordered = reversed({ blocks: draft.blocks.map(reversed) })
    expect(JSON.stringify(reordered)).not.toBe(JSON.stringify(draft))
    const resaved = await sendJson('PUT', `/api/sites/${site.id}/pages/o-nas`, {
      title,
      content: reordered,
    })
    expect(resaved.status).toBe(200)
    expect((await row())?.hasUnpublishedChanges).toBe(false)

    // Правка только заголовка — тоже изменение: он публикуется вместе с блоками
    await page.$put({ param, json: { title: 'Новый заголовок', content: draft } })
    expect((await row())?.hasUnpublishedChanges).toBe(true)

    await page.publish.$post({ param, json: {} })
    expect((await row())?.hasUnpublishedChanges).toBe(false)

    // И правка только блоков
    await page.$put({ param, json: { title: 'Новый заголовок', content: otherContent } })
    expect((await row())?.hasUnpublishedChanges).toBe(true)
  })

  it('ставит главную первой, остальные по адресу', async () => {
    const site = await newSite()
    await createPage(site.id, 'uslugi')
    await createPage(site.id, 'akcii')
    await createPage(site.id, 'z')
    expect(await slugsOf(site.id)).toEqual(['index', 'akcii', 'uslugi', 'z'])
  })

  it('показывает только страницы своего сайта', async () => {
    const first = await newSite()
    const second = await newSite()
    await createPage(first.id, 'tolko-tut')
    expect(await slugsOf(second.id)).toEqual(['index'])
  })

  it('демо-главная в списке опубликована и без изменений', async () => {
    const [main] = await listPages(demo.id)
    expect(main).toMatchObject({ slug: 'index', hasUnpublishedChanges: false })
    expect(main?.publishedAt).not.toBeNull()
  })

  it('отвечает 404 на несуществующий сайт и 400 на кривой id', async () => {
    const missing = await sites[':siteId'].pages.$get({ param: { siteId: missingSiteId } })
    expect(missing.status).toBe(404)
    expect(await missing.json()).toEqual({
      error: { code: 'not_found', message: 'Сайт не найден' },
    })
    const bad = await sites[':siteId'].pages.$get({ param: { siteId: 'nope' } })
    expect(bad.status).toBe(400)
    expect(await bad.json()).toMatchObject({ error: { code: 'validation' } })
  })
})

describe('создание страницы', () => {
  it('создаёт пустую страницу черновиком: на сайт она не попадает', async () => {
    const site = await newSite()
    const res = await sites[':siteId'].pages.$post({
      param: { siteId: site.id },
      json: { slug: 'kontakty', title: '  Контакты ' },
    })
    expect(res.status).toBe(201)
    expect(await res.json()).toMatchObject({
      slug: 'kontakty',
      title: 'Контакты',
      draft: { blocks: [] },
      published: null,
      publishedAt: null,
    })
    expect(await slugsOf(site.id)).toEqual(['index', 'kontakty'])
    expect(await publishedSlugs(site.id)).toEqual([])
  })

  it('по шаблону hero кладёт первый экран из каталога; после публикации он на сайте', async () => {
    const site = await newSite()
    const page = await createPage(site.id, 'promo', 'hero')
    expect(page.draft.blocks).toEqual([
      { id: 'hero', type: 'hero', props: { variant: 'centered', ...hero.example } },
    ])

    await sites[':siteId'].pages[':slug'].publish.$post({
      param: { siteId: site.id, slug: 'promo' },
      json: {},
    })
    expect(await publishedSlugs(site.id)).toEqual(['promo'])
  })

  it('отвечает 409 на занятый адрес и показывает, какое поле поправить', async () => {
    const site = await newSite()
    await createPage(site.id, 'o-nas', 'hero')
    const res = await sites[':siteId'].pages.$post({
      param: { siteId: site.id },
      json: { slug: 'o-nas', title: 'Другая' },
    })
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({
      error: {
        code: 'conflict',
        message: 'Страница с адресом «o-nas» уже есть',
        issues: [{ path: 'slug', message: 'Такой адрес уже есть' }],
      },
    })
    // Существующая страница не изменилась
    expect(await getPage(site.id, 'o-nas')).toMatchObject({
      title: 'Страница o-nas',
      draft: { blocks: [{ type: 'hero' }] },
    })

    // Главная у нового сайта уже есть, её адрес тоже занят
    const main = await sites[':siteId'].pages.$post({
      param: { siteId: site.id },
      json: { slug: 'index', title: 'Вторая главная' },
    })
    expect(main.status).toBe(409)
    expect((await getPage(site.id, 'index')).title).toBe('Тестовый сайт')
  })

  it('тот же адрес на другом сайте свободен', async () => {
    const first = await newSite()
    const second = await newSite()
    await createPage(first.id, 'o-nas')
    await expect(createPage(second.id, 'o-nas')).resolves.toMatchObject({ slug: 'o-nas' })
  })

  it.each([
    ['заглавные', 'O-Nas'],
    ['кириллица', 'о-нас'],
    ['висящий дефис', 'o-nas-'],
    ['пробел', 'o nas'],
    ['пустой', ''],
  ])('не принимает кривой адрес: %s', async (_, slug) => {
    const site = await newSite()
    const res = await sites[':siteId'].pages.$post({
      param: { siteId: site.id },
      json: { slug, title: 'Страница' },
    })
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({
      error: { code: 'validation', issues: [{ path: 'slug' }] },
    })
    expect(await slugsOf(site.id)).toEqual(['index'])
  })

  it('не принимает пустой заголовок, неизвестный шаблон и лишние поля', async () => {
    const site = await newSite()
    const res = await sendJson('POST', `/api/sites/${site.id}/pages`, {
      slug: 'a',
      title: ' ',
      template: 'blog',
    })
    expect(res.status).toBe(400)
    const body = (await res.json()) as { error: { issues: { path: string; message: string }[] } }
    expect(body.error.issues.map((issue) => issue.path).sort()).toEqual(['template', 'title'])
    // Сообщения — те же, что админка показывает у поля до отправки (setupZodMessages)
    const titleIssue = body.error.issues.find((issue) => issue.path === 'title')
    expect(titleIssue?.message).toBe('Поле не может быть пустым')
    const templateIssue = body.error.issues.find((issue) => issue.path === 'template')
    expect(templateIssue?.message).toMatch(/^Неверный вариант/)

    const extra = await sendJson('POST', `/api/sites/${site.id}/pages`, {
      slug: 'a',
      title: 'А',
      content: { blocks: [] },
    })
    expect(extra.status).toBe(400)
    expect(await slugsOf(site.id)).toEqual(['index'])
  })

  it('отвечает 404, если сайта нет', async () => {
    const res = await sites[':siteId'].pages.$post({
      param: { siteId: missingSiteId },
      json: { slug: 'o-nas', title: 'О нас' },
    })
    expect(res.status).toBe(404)
    expect(await res.json()).toMatchObject({ error: { code: 'not_found' } })
  })
})

describe('удаление страницы', () => {
  it('удаляет страницу: её нет ни в списке, ни на сайте', async () => {
    const site = await newSite()
    const query = { page: (await createPage(site.id, 'akciya', 'hero')).id }
    const param = { siteId: site.id, slug: 'akciya' }
    const page = sites[':siteId'].pages[':slug']
    await page.publish.$post({ param, json: {} })
    expect(await publishedSlugs(site.id)).toEqual(['akciya'])

    const res = await page.$delete({ param, query })
    expect(res.status).toBe(204)
    expect(await res.text()).toBe('')

    expect(await slugsOf(site.id)).toEqual(['index'])
    expect(await publishedSlugs(site.id)).toEqual([])
    expect((await page.$get({ param })).status).toBe(404)

    // Второй раз удалять нечего
    const again = await page.$delete({ param, query })
    expect(again.status).toBe(404)
    expect(await again.json()).toEqual({
      error: { code: 'not_found', message: 'Страница не найдена' },
    })
  })

  it('не удаляет главную', async () => {
    const res = await sites[':siteId'].pages[':slug'].$delete({
      param: { siteId: demo.id, slug: 'index' },
    })
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({
      error: { code: 'conflict', message: 'Главную страницу удалить нельзя', issues: [] },
    })
    expect(await slugsOf(demo.id)).toContain('index')
    expect(await publishedSlugs(demo.id)).toContain('index')
  })

  it('не удаляет опубликованную страницу, на которую ведёт редирект: 409 со списком', async () => {
    const site = await newSite()
    const page = sites[':siteId'].pages[':slug']
    for (const slug of ['sale', 'chernovik']) await createPage(site.id, slug, 'hero')
    await page.publish.$post({ param: { siteId: site.id, slug: 'sale' }, json: {} })
    const redirects = [
      { from: '/akciya', to: '/sale/?utm_source=mail' },
      { from: '/old-sale', to: 'https://example.ru/sale#top' },
      { from: '/pohozhaya', to: '/sale-2024' },
      { from: '/draft', to: '/chernovik' },
    ]
    await db
      .update(sitesTable)
      .set({ settings: { url: 'https://example.ru', redirects } })
      .where(eq(sitesTable.id, site.id))

    const res = await remove(site.id, 'sale')
    expect(res.status).toBe(409)
    const { error } = (await res.json()) as {
      error: { message: string; issues: { path: string; message: string }[] }
    }
    expect(error.message).toMatch(/^На страницу ведут редиректы/)
    // Редактор таблицу редиректов не видит — ответ сам говорит, какие мешают
    expect(error.issues).toEqual([
      { path: 'redirects', message: '/akciya → /sale/?utm_source=mail' },
      { path: 'redirects', message: '/old-sale → https://example.ru/sale#top' },
    ])
    expect(await publishedSlugs(site.id)).toContain('sale')

    // Черновик на сайте не виден: редирект на него и так ведёт в никуда — удалить можно
    expect((await remove(site.id, 'chernovik')).status).toBe(204)
    // Редиректы убрали — страница удаляется
    await db
      .update(sitesTable)
      .set({ settings: { url: 'https://example.ru', redirects: redirects.slice(2) } })
      .where(eq(sitesTable.id, site.id))
    expect((await remove(site.id, 'sale')).status).toBe(204)
  })

  it('главная и 404 окном не бывают: window у них — 400 по-русски, обычная страница — можно', async () => {
    const site = await newSite()
    const content = { blocks: [], window: { title: 'Окно' } }
    for (const [slug, message] of [
      ['index', 'Главная страница не может быть окном'],
      ['404', 'Страница 404 не может быть окном'],
    ] as const) {
      const res = await sendJson('PUT', `/api/sites/${site.id}/pages/${slug}`, {
        title: 'Страница',
        content,
      })
      expect(res.status).toBe(400)
      const body = (await res.json()) as { error: { issues: { path: string; message: string }[] } }
      expect(body.error.issues).toContainEqual({ path: 'content.window', message })
    }
    const ok = await sendJson('PUT', `/api/sites/${site.id}/pages/zapis`, {
      title: 'Запись',
      content,
    })
    expect(ok.status).toBe(200)
  })

  describe('политика и согласие, на которые ссылаются', () => {
    const empty = { blocks: [] }
    /** Страница прямо в базу: опубликованная (published) или только черновик */
    const insertPage = (
      siteId: string,
      slug: string,
      draft: object = empty,
      published: object | null = empty,
    ) =>
      // Форма в тесте — только то, что читает проверка ссылок: схему блока она не проходит
      db.insert(pagesTable).values({
        siteId,
        slug,
        title: slug,
        draft: draft as PageContent,
        published: published as PageContent | null,
        publishedTitle: published ? slug : null,
      })
    const formPage = (props: Record<string, string>) => ({
      blocks: [
        {
          id: 'lead',
          type: 'form',
          props: { title: 'Заявка', fields: [{ name: 'phone', type: 'phone' }], ...props },
        },
      ],
    })

    const issuesOf = async (res: { json(): Promise<unknown> }) =>
      ((await res.json()) as { error: { message: string; issues: { path: string }[] } }).error

    it('политику из «Cookie и согласие» не удаляет, пока её не сменят', async () => {
      const site = await newSite()
      await insertPage(site.id, 'privacy')
      await db
        .update(sitesTable)
        .set({ settings: { cookies: { policyPage: 'privacy' } } })
        .where(eq(sitesTable.id, site.id))

      const res = await remove(site.id, 'privacy')
      expect(res.status).toBe(409)
      const error = await issuesOf(res)
      expect(error.message).toMatch(/^Страница на сайте служит документом/)
      expect(error.message).toContain('«Cookie и согласие»')
      expect(error.issues).toEqual([expect.objectContaining({ path: 'legal' })])
      expect(await publishedSlugs(site.id)).toContain('privacy')

      await db.update(sitesTable).set({ settings: {} }).where(eq(sitesTable.id, site.id))
      expect((await remove(site.id, 'privacy')).status).toBe(204)
    })

    it('согласие и политику формы — ни с сайта, ни из черновика формы', async () => {
      const site = await newSite()
      await insertPage(site.id, 'consent')
      await insertPage(site.id, 'privacy')
      // Форма на сайте ведёт на согласие, а в черновике другой страницы — на политику
      await insertPage(site.id, 'kontakty', formPage({ consentUrl: '/consent/' }))
      await insertPage(site.id, 'zayavka', formPage({ policyUrl: '/privacy#cookies' }), null)

      const consent = await remove(site.id, 'consent')
      expect(consent.status).toBe(409)
      expect((await issuesOf(consent)).message).toContain(
        'согласие формы «Заявка» на странице /kontakty',
      )
      const privacy = await remove(site.id, 'privacy')
      expect(privacy.status).toBe(409)
      expect((await issuesOf(privacy)).message).toContain(
        'политика формы «Заявка» на странице /zayavka',
      )

      // Убрали формы — документы удаляются
      expect((await remove(site.id, 'kontakty')).status).toBe(204)
      expect((await remove(site.id, 'zayavka')).status).toBe(204)
      expect((await remove(site.id, 'consent')).status).toBe(204)
      expect((await remove(site.id, 'privacy')).status).toBe(204)
    })

    it('удаление учитывает домен и прежний адрес документа формы', async () => {
      const site = await newSite()
      await db
        .update(sitesTable)
        .set({ settings: { url: 'https://example.ru' } })
        .where(eq(sitesTable.id, site.id))
      await insertPage(site.id, 'pravila')
      const moved = await sites[':siteId'].pages[':slug'].move.$post({
        param: { siteId: site.id, slug: 'pravila' },
        json: { parent: null, segment: 'rules' },
      })
      expect(moved.status).toBe(200)
      await insertPage(site.id, 'zayavka')
      for (const policyUrl of [
        '/rules/index.html',
        'https://example.ru/rules/index.html?doc=1#p',
        '/rules.html',
        '//example.ru/rules/',
        'http://example.ru/rules/',
        'https://example.ru/%70ravila/',
        '//other.ru/rules/',
      ]) {
        await db
          .update(pagesTable)
          .set({ published: formPage({ policyUrl }) as unknown as PageContent })
          .where(and(eq(pagesTable.siteId, site.id), eq(pagesTable.slug, 'zayavka')))
        const res = await remove(site.id, 'rules')
        expect(res.status, policyUrl).toBe(policyUrl.includes('other.ru') ? 204 : 409)
        if (res.status === 409) expect((await issuesOf(res)).issues[0]?.path).toBe('legal')
      }
    })

    it('документ формы узнаёт и по полному адресу этого сайта', async () => {
      const site = await newSite()
      await insertPage(site.id, 'rules')
      await insertPage(site.id, 'zayavka')
      const uses = async (href: string, siteUrl = 'https://пример.рф') => {
        await db
          .update(pagesTable)
          .set({ published: formPage({ consentUrl: href }) as unknown as PageContent })
          .where(and(eq(pagesTable.siteId, site.id), eq(pagesTable.slug, 'zayavka')))
        const rules = { slug: 'rules', addresses: ['rules', 'pravila'] }
        return legalPageUses(db, { id: site.id, settings: {} }, rules, { siteUrl })
      }
      for (const href of [
        '/rules/index.html?v=1',
        'https://пример.рф/rules/index.html',
        'https://пример.рф/rules/?v=1',
        'https://xn--e1afmkfd.xn--p1ai:443/rules#p1',
        'https://пример.рф/pravila',
        'https://пример.рф/./rules/',
        'https://пример.рф/docs/../rules/',
        '/docs/../rules/',
        '/./pravila?v=1',
      ]) {
        expect(await uses(href), href).toEqual([expect.stringContaining('/zayavka')])
      }
      expect(await uses('https://drugoy.ru/rules')).toEqual([])
      expect(await uses('https://пример.рф/rules-2')).toEqual([])
      expect(await uses('/rules/../kontakty')).toEqual([])
    })

    it('кабинет учеников без своей политики держит /privacy: с ней соглашаются ученики', async () => {
      const site = await newSite()
      await insertPage(site.id, 'privacy')
      const stored = { id: site.id, settings: {} }
      const privacy = { slug: 'privacy', addresses: ['privacy'] }
      // policyPage пуст — кабинет берёт /privacy (policyUrlOf)
      expect(await legalPageUses(db, stored, privacy, { learnEnabled: true })).toEqual([
        expect.stringContaining('кабинета учеников'),
      ])
      // Без Learn и со своей политикой в настройках /privacy кабинету не нужна
      expect(await legalPageUses(db, stored, privacy)).toEqual([])
      const own = { id: site.id, settings: { cookies: { policyPage: 'politika' } } }
      expect(await legalPageUses(db, own, privacy, { learnEnabled: true })).toEqual([])
    })

    it('черновик политики и страницу с похожим адресом удаляет: на сайте их нет или ссылка не на них', async () => {
      const site = await newSite()
      // Политика ещё не опубликована: ссылки на неё и так ведут в никуда, держать её незачем
      await insertPage(site.id, 'privacy', empty, null)
      await insertPage(site.id, 'privacy-old')
      await insertPage(site.id, 'kontakty', formPage({ policyUrl: '/privacy' }))
      expect((await remove(site.id, 'privacy-old')).status).toBe(204)
      expect((await remove(site.id, 'privacy')).status).toBe(204)
    })
  })

  it('удаляет только на своём сайте', async () => {
    const first = await newSite()
    const second = await newSite()
    await createPage(first.id, 'o-nas')
    await createPage(second.id, 'o-nas')
    const res = await remove(first.id, 'o-nas')
    expect(res.status).toBe(204)
    expect(await slugsOf(first.id)).toEqual(['index'])
    expect(await slugsOf(second.id)).toEqual(['index', 'o-nas'])
  })

  it('отвечает 404 на несуществующий сайт и 400 на кривой адрес', async () => {
    const missing = await sites[':siteId'].pages[':slug'].$delete({
      param: { siteId: missingSiteId, slug: 'o-nas' },
    })
    expect(missing.status).toBe(404)
    expect(await missing.json()).toEqual({
      error: { code: 'not_found', message: 'Сайт не найден' },
    })

    const bad = await sites[':siteId'].pages[':slug'].$delete({
      param: { siteId: demo.id, slug: 'O_NAS' },
    })
    expect(bad.status).toBe(400)
    expect(await bad.json()).toMatchObject({
      error: { code: 'validation', issues: [{ path: 'slug' }] },
    })
  })
})

describe('страницы со старыми адресами', () => {
  // До строгой схемы адресов PUT пускал адреса вроде «a-» и «--a». Такие страницы лежат в базе:
  // их кладём напрямую, как оставил бы старый API
  async function legacyPage(siteId: string, slug: string) {
    const content = { blocks: [] }
    await db.insert(pagesTable).values({ siteId, slug, title: `Старая ${slug}`, draft: content })
  }

  it('открываются, сохраняются, публикуются, видны в истории и удаляются', async () => {
    const site = await newSite()
    await legacyPage(site.id, 'a-')
    expect((await getPage(site.id, 'a-')).title).toBe('Старая a-')

    const saved = await sendJson('PUT', `/api/sites/${site.id}/pages/a-`, {
      title: 'Поправили',
      content: otherContent,
    })
    expect(saved.status).toBe(200)
    const published = await sites[':siteId'].pages[':slug'].publish.$post({
      param: { siteId: site.id, slug: 'a-' },
      json: {},
    })
    expect(published.status).toBe(200)
    const history = await app.request(`/api/sites/${site.id}/pages/a-/revisions`, {
      headers: owner.headers,
    })
    expect(history.status).toBe(200)

    const removed = await remove(site.id, 'a-')
    expect(removed.status).toBe(204)
    expect(await slugsOf(site.id)).toEqual(['index'])
  })

  it('новую страницу со старым адресом не создать ни POST, ни PUT', async () => {
    const site = await newSite()
    const put = await sendJson('PUT', `/api/sites/${site.id}/pages/--a`, {
      title: 'Новая',
      content: { blocks: [] },
    })
    expect(put.status).toBe(400)
    expect(await put.json()).toMatchObject({
      error: {
        code: 'validation',
        issues: [{ path: 'slug', message: expect.stringMatching(/^Только латиница/) }],
      },
    })
    const post = await sendJson('POST', `/api/sites/${site.id}/pages`, { slug: 'b-', title: 'Б' })
    expect(post.status).toBe(400)
    expect(await slugsOf(site.id)).toEqual(['index'])
  })
})

describe('версия черновика страницы', () => {
  const draftChanged = { error: { code: 'draft_changed' } }

  it('сохранение с прежней версией не затирает чужую правку', async () => {
    const site = await newSite()
    const param = { siteId: site.id, slug: 'o-nas' }
    const page = sites[':siteId'].pages[':slug']
    // Версия только что созданной страницы — время, которое поставила база (с микросекундами)
    const opened = await createPage(site.id, 'o-nas', 'hero')
    const seen = new Date(opened.updatedAt).toISOString()

    // Первая вкладка сохраняет со своей версией и получает новую
    const first = await page.$put({
      param,
      json: { title: 'Первая вкладка', content: otherContent, updatedAt: seen },
    })
    if (first.status !== 200) throw new Error(`Ожидали 200, пришёл ${first.status}`)
    const saved = await first.json()
    expect(saved.updatedAt).not.toBe(seen)

    // Вторая вкладка открыла страницу раньше: её сохранение — 409, черновик первой цел
    const second = await page.$put({
      param,
      json: { title: 'Вторая вкладка', content: { blocks: [] }, updatedAt: seen },
    })
    expect(second.status).toBe(409)
    expect(await second.json()).toMatchObject(draftChanged)
    expect((await getPage(site.id, 'o-nas')).title).toBe('Первая вкладка')

    // С новой версией сохраняется
    const again = await page.$put({
      param,
      json: { title: 'Снова первая', content: otherContent, updatedAt: saved.updatedAt },
    })
    expect(again.status).toBe(200)
  })

  it('сохранение с версией не создаёт удалённую страницу заново', async () => {
    const site = await newSite()
    const opened = await createPage(site.id, 'promo')
    const param = { siteId: site.id, slug: 'promo' }
    const removed = await sites[':siteId'].pages[':slug'].$delete({
      param,
      query: { page: opened.id },
    })
    expect(removed.status).toBe(204)

    const saved = await sites[':siteId'].pages[':slug'].$put({
      param,
      json: { title: 'Промо', content: otherContent, updatedAt: opened.updatedAt },
    })
    expect(saved.status).toBe(409)
    expect(await saved.json()).toMatchObject(draftChanged)
    expect(await slugsOf(site.id)).toEqual(['index'])
  })

  it('публикация с прежней версией не выпускает на сайт непрочитанный черновик', async () => {
    const site = await newSite()
    const param = { siteId: site.id, slug: 'akcii' }
    const page = sites[':siteId'].pages[':slug']
    const opened = await createPage(site.id, 'akcii')
    // Черновик поменяли в другом месте (токен MCP сохраняет без версии)
    await page.$put({ param, json: { title: 'Чужая правка', content: otherContent } })

    const published = await page.publish.$post({ param, json: { updatedAt: opened.updatedAt } })
    expect(published.status).toBe(409)
    expect(await published.json()).toMatchObject(draftChanged)
    expect(await publishedSlugs(site.id)).toEqual([])

    // С версией, которую человек видит теперь, публикуется
    const current = await getPage(site.id, 'akcii')
    const ok = await page.publish.$post({ param, json: { updatedAt: current.updatedAt } })
    expect(ok.status).toBe(200)
    expect(await publishedSlugs(site.id)).toEqual(['akcii'])
  })

  it('публикует новую страницу с версией, которую поставила база', async () => {
    const site = await newSite()
    // Время создания ставит база с микросекундами, а в JSON оно уходит с миллисекундами:
    // страницу открыли и сразу публикуют, ничего не сохраняя — это не конфликт
    const opened = await createPage(site.id, 'novaya', 'hero')
    const published = await sites[':siteId'].pages[':slug'].publish.$post({
      param: { siteId: site.id, slug: 'novaya' },
      json: { updatedAt: opened.updatedAt },
    })
    expect(published.status).toBe(200)
    expect(await publishedSlugs(site.id)).toEqual(['novaya'])
  })

  it('без версии (MCP, скрипты) сохраняет и публикует как раньше', async () => {
    const site = await newSite()
    const param = { siteId: site.id, slug: 'uslugi' }
    const saved = await sites[':siteId'].pages[':slug'].$put({
      param,
      json: { title: 'Услуги', content: otherContent },
    })
    expect(saved.status).toBe(200)
    // Публикация без тела: так её зовут старые клиенты — и без заголовка, и с Content-Type JSON
    const published = await app.request(`/api/sites/${site.id}/pages/uslugi/publish`, {
      method: 'POST',
      headers: owner.headers,
    })
    expect(published.status).toBe(200)
    const again = await app.request(`/api/sites/${site.id}/pages/uslugi/publish`, {
      method: 'POST',
      headers: { ...owner.headers, 'content-type': 'application/json' },
    })
    expect(again.status).toBe(200)
  })
})
