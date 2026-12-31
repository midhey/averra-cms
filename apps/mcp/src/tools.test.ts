import { mkdir, mkdtemp, open, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AppType } from '@averra/api'
import { createTestApi, testOrigins } from '@averra/api/testing'
import {
  defaultFooter,
  defaultHeader,
  defaultTheme,
  demoPage,
  Footer,
  PageContent,
} from '@averra/schema'
import { hc } from 'hono/client'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { MCP_IMAGE_MAX_BASE64, MCP_IMAGE_MAX_BYTES, UploadImageInput } from './image-upload'
import {
  blockCatalog,
  CheckCustomBlockInput,
  cmsTools,
  ListPagesInput,
  missingTokenMessage,
  registerTools,
  revealBlockTypes,
  SaveCustomBlockInput,
  SaveDraftInput,
  SaveFooterDraftInput,
  SaveHeaderDraftInput,
  SaveRecordDraftInput,
  SaveThemeDraftInput,
} from './tools'

// Настоящая цепочка без сети: инструменты → типизированный клиент с токеном → API → база в памяти
const api = await createTestApi()
const fetchFromApp = async (input: string | URL | Request, init?: RequestInit) =>
  api.app.request(input, init)
/** Клиент API так, как его собирает index.ts: токен в заголовке Authorization */
const clientWith = (token: string) =>
  hc<AppType>('http://cms.test', {
    fetch: fetchFromApp,
    headers: { authorization: `Bearer ${token}` },
  })
const { token } = await api.createToken(api.demoSiteId, 'mcp')
const tools = cmsTools(clientWith(token))
const [site] = z.array(z.object({ id: z.string() })).parse(await tools.listSites())
if (!site) throw new Error('Демо-сайт не создался')

afterAll(api.close)

describe('список страниц через MCP', () => {
  it('ищет по заголовку и адресу, фильтрует состояния и листает без содержимого', async () => {
    const siteId = await api.createSite('Список страниц MCP')
    const own = cmsTools(
      clientWith((await api.createToken(siteId, 'список', { publish: true })).token),
    )
    for (const [slug, title] of [
      ['find-a', 'Первая витрина'],
      ['find-b', 'Вторая витрина'],
      ['find-c', 'Третья'],
    ] as const) {
      await own.saveDraft(SaveDraftInput.parse({ siteId, slug, title, content: { blocks: [] } }))
    }
    await own.publishPage({ siteId, slug: 'find-a' })
    await own.publishPage({ siteId, slug: 'find-b' })
    await own.saveDraft(
      SaveDraftInput.parse({
        siteId,
        slug: 'find-b',
        title: 'Новая витрина',
        content: { blocks: [] },
      }),
    )
    const first = await own.listPages({ q: 'FIND-', limit: 2 })
    const second = await own.listPages({ q: 'find-', limit: 2, offset: 2 })
    expect(first).toMatchObject({ total: 3, limit: 2, offset: 0 })
    expect(first.items.map((item) => item.slug)).toEqual(['find-a', 'find-b'])
    expect(second.items.map((item) => item.slug)).toEqual(['find-c'])
    expect((await own.listPages({ q: 'ВИТРИНА' })).total).toBe(2)
    expect(
      (await own.listPages({ q: 'find-', state: 'draft' })).items.map((item) => item.slug),
    ).toEqual(['find-c'])
    expect((await own.listPages({ q: 'find-', state: 'published' })).total).toBe(2)
    expect(
      (await own.listPages({ q: 'find-', state: 'unpublished' })).items.map((item) => item.slug),
    ).toEqual(['find-b', 'find-c'])
    expect(first.items.map((item) => item.state)).toEqual(['published', 'unpublished'])
    expect(first.items[0]).toEqual({
      slug: 'find-a',
      title: 'Первая витрина',
      state: 'published',
      updatedAt: expect.any(String),
      publishedAt: expect.any(String),
      hasUnpublishedChanges: false,
    })
    expect((await own.listPages({ q: 'find-', offset: 99 })).items).toEqual([])
    expect((await own.listPages({ q: 'ничего' })).total).toBe(0)
    expect(await own.listPages({})).toMatchObject({ limit: 20, offset: 0 })
    await expect(own.listPages({ siteId: site.id })).rejects.toThrow('Сайт не найден')
    expect(ListPagesInput.safeParse({ limit: 101 }).success).toBe(false)
    await expect(cmsTools(undefined).listPages({})).rejects.toThrow(missingTokenMessage)
  })
})

const folder = await mkdtemp(join(tmpdir(), 'averra-mcp-upload-'))
describe('загрузка картинок через MCP', () => {
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 12"><rect width="24" height="12"/></svg>'
  const data = Buffer.from(svg).toString('base64')
  afterAll(async () => {
    await rm(folder, { recursive: true, force: true })
  })

  it('загружает обычный файл и base64 с правом любого токена, возвращает только картинку', async () => {
    const path = join(folder, 'logo.svg')
    await writeFile(path, svg)
    for (const source of [{ path }, { data, fileName: 'logo.svg' }]) {
      const image = await tools.uploadImage(source)
      // Маленький SVG API дотягивает до 100 по длинной стороне (MIN_SVG_SIDE), пропорции те же
      expect(image).toEqual({
        mediaId: expect.any(String),
        width: 100,
        height: 50,
        mimeType: 'image/svg+xml',
        usage: expect.stringContaining('логотип'),
      })
      const stored = await clientWith(token).api.sites[':siteId'].media.$get({
        param: { siteId: site.id },
      })
      if (stored.status !== 200) throw new Error(`Ожидали 200, пришёл ${stored.status}`)
      const body = await stored.json()
      expect(body.items.some((item) => item.id === image.mediaId)).toBe(true)
    }
    await expect(cmsTools(undefined).uploadImage({ path })).rejects.toThrow(missingTokenMessage)
  })

  it('передаёт растровый mediaId в блок и сохраняет страницу', async () => {
    const png =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg=='
    const image = await tools.uploadImage({ data: png, fileName: 'pixel.png' })
    expect(image).toMatchObject({ width: 1, height: 1, mimeType: 'image/png' })
    await tools.saveDraft(
      SaveDraftInput.parse({
        slug: 'mcp-image',
        title: 'Картинка',
        content: {
          blocks: [
            {
              id: 'hero',
              type: 'hero',
              props: {
                title: 'Картинка',
                variant: 'split',
                image: { mediaId: image.mediaId, alt: 'Пиксель' },
              },
            },
          ],
        },
      }),
    )
  })

  it('отклоняет оба источника, отсутствие источника, неполный base64 и URL', async () => {
    for (const input of [
      {},
      { path: 'logo.svg', data, fileName: 'logo.svg' },
      { data },
      { fileName: 'logo.svg' },
    ]) {
      expect(UploadImageInput.safeParse(input).success).toBe(false)
      await expect(tools.uploadImage(input)).rejects.toThrow('ровно один источник')
    }
    expect(UploadImageInput.safeParse({ url: 'http://localhost/logo.svg' }).success).toBe(false)
    await expect(tools.uploadImage({ data: '!!!=', fileName: 'logo.svg' })).rejects.toThrow(
      'base64',
    )
    await expect(
      tools.uploadImage({ data: `data:image/svg+xml;base64,${data}`, fileName: 'logo.svg' }),
    ).rejects.toThrow('base64')
  })

  it('отклоняет неподдерживаемые типы, каталог и отсутствующий файл до отправки', async () => {
    const request = vi.fn(fetchFromApp)
    const local = cmsTools(
      hc<AppType>('http://cms.test', {
        fetch: request,
        headers: { authorization: `Bearer ${token}` },
      }),
    )
    await expect(local.uploadImage({ path: join(folder, 'missing.gif') })).rejects.toThrow('JPEG')
    await expect(local.uploadImage({ data, fileName: 'logo.txt' })).rejects.toThrow('JPEG')
    const directory = join(folder, 'directory.png')
    await mkdir(directory)
    await expect(local.uploadImage({ path: directory })).rejects.toThrow('обычный файл')
    for (const path of ['\\\\host\\share\\logo.png', '//host/share/logo.png', '\\/host/logo.png']) {
      await expect(local.uploadImage({ path })).rejects.toThrow('Сетевой путь')
    }
    await expect(local.uploadImage({ path: join(folder, 'missing.png') })).rejects.toThrow(
      'проверьте путь',
    )
    expect(request).not.toHaveBeenCalled()
  })

  it('отказывает по stat до чтения большого файла и не отправляет слишком большой base64', async () => {
    const path = join(folder, 'large.png')
    const file = await open(path, 'w')
    try {
      await file.truncate(MCP_IMAGE_MAX_BYTES + 1)
    } finally {
      await file.close()
    }
    const request = vi.fn(fetchFromApp)
    const local = cmsTools(
      hc<AppType>('http://cms.test', {
        fetch: request,
        headers: { authorization: `Bearer ${token}` },
      }),
    )
    await expect(local.uploadImage({ path })).rejects.toThrow('Файл больше')
    await expect(
      local.uploadImage({ data: 'A'.repeat(MCP_IMAGE_MAX_BASE64 + 4), fileName: 'large.png' }),
    ).rejects.toThrow('Файл больше')
    await expect(
      local.uploadImage({ data: 'A'.repeat(MCP_IMAGE_MAX_BASE64), fileName: 'large.png' }),
    ).rejects.toThrow('Файл больше')
    await expect(
      local.uploadImage({
        data: 'A'.repeat(4 * Math.ceil((256 * 1024) / 3)),
        fileName: 'large.svg',
      }),
    ).rejects.toThrow('SVG больше')
    expect(request).not.toHaveBeenCalled()
  })

  it('передаёт русские отказы API по содержимому и меньшему серверному лимиту', async () => {
    await expect(
      tools.uploadImage({
        data: Buffer.from('не картинка').toString('base64'),
        fileName: 'broken.png',
      }),
    ).rejects.toThrow(/картинк|формат/i)
    const small = await createTestApi({ mediaMaxBytes: 16 })
    try {
      const { token } = await small.createToken(small.demoSiteId)
      const local = cmsTools(
        hc<AppType>('http://cms.test', {
          fetch: (input: string | URL | Request, init?: RequestInit) =>
            small.app.request(input, init),
          headers: { authorization: `Bearer ${token}` },
        }),
      )
      await expect(local.uploadImage({ data, fileName: 'logo.svg' })).rejects.toThrow('Файл больше')
    } finally {
      await small.close()
    }
    // Второй API с базой в памяти поднимается секунды, а в pnpm check — параллельно с другими
  }, 30_000)
})

describe('каталог блоков', () => {
  it('отдаёт все блоки с JSON Schema и подписями полей', () => {
    const catalog = blockCatalog()
    expect(catalog.blocks.map((block) => block.type)).toEqual([
      'hero',
      'text-image',
      'features',
      'stats',
      'steps',
      'pricing',
      'record-list',
      'course-programme',
      'gallery',
      'reviews',
      'clients',
      'team',
      'faq',
      'cta',
      'level-test',
      'form',
      'contacts',
      'video',
      'text',
    ])
    // Раздел каталога — подписью для людей: по нему нейронка выбирает место блока на странице
    expect(catalog.blocks.find((block) => block.type === 'faq')?.category).toBe('Доверие')
    expect(catalog.blocks.find((block) => block.type === 'contacts')?.category).toBe('Связь')
    expect(catalog.blocks[0]?.props).toMatchObject({
      properties: { title: { title: 'Заголовок' } },
    })
  })

  it('у каждого блока — описание одной фразой: по нему нейронка выбирает блок', () => {
    for (const block of blockCatalog().blocks) {
      expect(block.description, block.type).toEqual(expect.any(String))
      expect(block.description.trim().length, block.type).toBeGreaterThan(10)
      expect(block.description, block.type).not.toMatch(/\.$/u)
    }
  })

  it('свои блоки сайта — после встроенных, только опубликованные, со схемой полей', async () => {
    const owner = await api.loginAs('owner')
    const headers = { ...owner.headers, 'content-type': 'application/json' }
    const base = `/api/sites/${api.demoSiteId}/custom-blocks`
    const drafts: Record<string, unknown> = {}
    const created = [
      { key: 'tariffs', placement: 'block' },
      { key: 'draft-only', placement: 'block' },
      // Свой вид шапки опубликован, но на страницу не ставится — в каталоге блоков его нет
      { key: 'own-header', placement: 'header' },
    ]
    for (const { key, placement } of created) {
      const res = await api.app.request(base, {
        method: 'POST',
        headers,
        body: JSON.stringify({ key, title: 'Тарифы', placement }),
      })
      expect(res.status).toBe(201)
      drafts[key] = ((await res.json()) as { draft: unknown }).draft
    }
    // Публикуется черновик, который видел человек
    for (const key of ['tariffs', 'own-header']) {
      const published = await api.app.request(`${base}/${key}/publish`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ draft: drafts[key] }),
      })
      expect(published.status).toBe(200)
    }
    const catalog = await tools.listBlocks()
    const own = catalog.blocks.filter((block) => block.custom)
    expect(own.map((block) => block.type)).toEqual(['custom:tariffs'])
    expect(own[0]?.props).toMatchObject({ properties: { title: { title: 'Заголовок' } } })
    // Свой блок проходит save_draft так же, как встроенный
    const content = {
      blocks: [{ id: 'tariffs-1', type: 'custom:tariffs', props: own[0]?.example }],
    }
    await tools.saveDraft({ slug: 'svoi', title: 'Свои', content: PageContent.parse(content) })
  })

  it('схема save_draft переводится в JSON Schema — в таком виде её видит нейронка', () => {
    expect(() => z.toJSONSchema(SaveDraftInput, { io: 'input' })).not.toThrow()
  })
})

describe('инструменты', () => {
  it('токен скрывает и показывает блок в черновике; публикация хранит флажок и содержимое', async () => {
    const ref = { slug: 'hidden-offer' }
    const initial = PageContent.parse(demoPage)
    await tools.saveDraft(SaveDraftInput.parse({ ...ref, title: 'Акция', content: initial }))
    await tools.publishPage(ref)
    const content = {
      ...initial,
      blocks: initial.blocks.map((block) => ({ ...block, hidden: true })),
    }
    await tools.saveDraft(SaveDraftInput.parse({ ...ref, title: 'Акция', content }))
    const read = async () =>
      z.object({ draft: PageContent, published: PageContent }).parse(await tools.getPage(ref))
    const saved = await read()
    expect(saved.draft).toEqual(content)
    expect(saved.published).toEqual(initial)
    await tools.publishPage(ref)
    expect((await read()).published).toEqual(content)
    const shown = {
      ...content,
      blocks: content.blocks.map((block) => ({ ...block, hidden: false })),
    }
    await tools.saveDraft(SaveDraftInput.parse({ ...ref, title: 'Акция', content: shown }))
    expect((await read()).published).toEqual(content)
    await tools.publishPage(ref)
    expect((await read()).published).toEqual(shown)
    expect(blockCatalog().rules.join(' ')).toContain('hidden: true')
    expect(JSON.stringify(z.toJSONSchema(SaveDraftInput, { io: 'input' }))).toContain(
      'Скрыть на сайте',
    )
  })
  it('без siteId работают на сайте токена: в установке сайт один, id искать не нужно', async () => {
    const ref = { slug: 'bez-id' }
    await tools.saveDraft(SaveDraftInput.parse({ ...ref, title: 'Без id', content: demoPage }))
    await tools.publishPage(ref)
    const page = z
      .object({ siteId: z.string(), published: PageContent.nullable() })
      .parse(await tools.getPage(ref))
    expect(page.siteId).toBe(api.demoSiteId)
    expect(page.published?.blocks).toHaveLength(3)
  })

  it('проводят страницу от черновика до публикации', async () => {
    const ref = { siteId: site.id, slug: 'coffee' }
    await tools.saveDraft(SaveDraftInput.parse({ ...ref, title: 'Кофейня', content: demoPage }))
    await tools.publishPage(ref)

    const page = z.object({ published: PageContent.nullable() }).parse(await tools.getPage(ref))
    expect(page.published?.blocks).toHaveLength(3)
  })

  it('вложенная страница: адрес вместе с разделом, без раздела — понятный отказ', async () => {
    const ref = { slug: 'uslugi/remont' }
    const input = SaveDraftInput.parse({ ...ref, title: 'Ремонт', content: demoPage })
    await expect(tools.saveDraft({ ...input, updatedAt: null })).rejects.toThrow(
      'Раздела /uslugi/ нет',
    )
    await tools.saveDraft(
      SaveDraftInput.parse({ slug: 'uslugi', title: 'Услуги', content: demoPage }),
    )
    const { updatedAt } = await tools.saveDraft({ ...input, updatedAt: null })
    await tools.saveDraft({ ...input, title: 'Ремонт квартир', updatedAt })
    await tools.publishPage(ref)
    expect(await tools.getPage(ref)).toMatchObject({
      slug: 'uslugi/remont',
      publishedTitle: 'Ремонт квартир',
    })
    await expect(tools.saveDraft({ ...input, updatedAt: null })).rejects.toThrow(
      'Страница /uslugi/remont/ уже есть',
    )
  })

  it('страницу со старым адресом читают и правят; новую с таким адресом не создать', async () => {
    const input = { title: 'Старая', content: PageContent.parse(demoPage) }
    await expect(tools.saveDraft({ slug: 'staraya-', ...input, updatedAt: null })).rejects.toThrow()
    const { updatedAt } = await tools.saveDraft({ slug: 'staraya', ...input, updatedAt: null })
    // Так страницы называли до строгих адресов: через API такую уже не создать
    await api.db.execute(`update pages set slug = 'staraya-' where slug = 'staraya'`)
    const ref = { slug: 'staraya-' }
    expect(await tools.getPage(ref)).toMatchObject(ref)
    await tools.saveDraft({ ...ref, ...input, title: 'Обновили', updatedAt })
    expect(await tools.getPage(ref)).toMatchObject({ title: 'Обновили' })
  })

  it('задают и читают SEO страницы той же схемой и возвращают советы по нему', async () => {
    const ref = { slug: 'seo-mcp' }
    const seo = {
      title: 'Ремонт квартир под ключ в Твери — смета за день',
      description: 'Короткое',
      canonical: '/seo-mcp/',
      noindex: true,
    }
    const { seoChecks } = await tools.saveDraft(
      SaveDraftInput.parse({ ...ref, title: 'SEO', content: { ...demoPage, seo } }),
    )
    if (!seoChecks) throw new Error('Нет советов по SEO')
    // Описание короче 70 символов и noindex — советы; заголовок в самый раз — не совет
    expect(seoChecks.map((check) => check.title)).toEqual(
      expect.arrayContaining([
        'Описание короткое: 8 символов',
        'Страница скрыта от поисковиков (noindex)',
      ]),
    )
    expect(seoChecks.every((check) => check.level !== 'good')).toBe(true)

    const page = z
      .object({ draft: PageContent, seoChecks: z.array(z.object({ title: z.string() })) })
      .parse(await tools.getPage(ref))
    expect(page.draft.seo).toEqual(seo)
    expect(page.seoChecks).toEqual(seoChecks.map(({ title }) => ({ title })))
  })

  it('черновик, которого эта версия не знает целиком, не ломает get_page: только без советов', async () => {
    const ref = { slug: 'iz-budushchego' }
    await tools.saveDraft(SaveDraftInput.parse({ ...ref, title: 'Новее', content: demoPage }))
    // Так отвечает API после отката с более новой версии: в черновике незнакомые блок и поле SEO
    const future = cmsTools(
      hc<AppType>('http://cms.test', {
        fetch: async (input: string | URL | Request, init?: RequestInit) => {
          const res = await api.app.request(input, init)
          if (!String(input instanceof Request ? input.url : input).endsWith(`/pages/${ref.slug}`))
            return res
          const body = (await res.json()) as { draft: { blocks: unknown[]; seo?: object } }
          body.draft.blocks.push({ id: 'n', type: 'pricing', props: { plans: [] } })
          body.draft.seo = { title: 42, schema: 'Product' }
          return Response.json(body)
        },
        headers: { authorization: `Bearer ${token}` },
      }),
    )
    const page = z
      .object({ title: z.string(), seoChecks: z.unknown() })
      .parse(await future.getPage(ref))
    expect(page.title).toBe('Новее')
    // Блоки и SEO разобраны нестрого: советы есть, а кривое поле просто не учтено
    expect(page.seoChecks).toEqual(expect.any(Array))
  })

  /** Инструменты против API, у которого ответ GET /api/sites/:siteId подменён */
  const toolsWithSite = (site: (res: Response) => Promise<Response>) =>
    cmsTools(
      hc<AppType>('http://cms.test', {
        fetch: async (input: string | URL | Request, init?: RequestInit) => {
          const url = String(input instanceof Request ? input.url : input)
          const res = await api.app.request(input, init)
          return url.endsWith(`/api/sites/${api.demoSiteId}`) ? site(res) : res
        },
        headers: { authorization: `Bearer ${token}` },
      }),
    )

  it('установка старше MCP (сайт без seo): get_page и save_draft работают, только без советов', async () => {
    const old = toolsWithSite(async (res) => {
      const { seo: _seo, ...site } = (await res.json()) as { seo?: unknown }
      return Response.json(site)
    })
    const ref = { slug: 'staraya' }
    const saved = await old.saveDraft(
      SaveDraftInput.parse({ ...ref, title: 'Старая установка', content: demoPage }),
    )
    expect(saved.seoChecks).toBeUndefined()
    const page = z
      .object({ title: z.string(), seoChecks: z.unknown() })
      .parse(await old.getPage(ref))
    expect(page.title).toBe('Старая установка')
    expect(page.seoChecks).toBeUndefined()
  })

  it('сбой запроса сайта после сохранения — не ошибка: черновик сохранён, советов нет', async () => {
    const broken = toolsWithSite(async () => {
      throw new TypeError('fetch failed')
    })
    const ref = { slug: 'sboy-saita' }
    const saved = await broken.saveDraft(
      SaveDraftInput.parse({ ...ref, title: 'Сохранено', content: demoPage }),
    )
    expect(saved.seoChecks).toBeUndefined()
    // Черновик и правда сохранён: обычные инструменты его видят
    const page = z.object({ title: z.string() }).parse(await tools.getPage(ref))
    expect(page.title).toBe('Сохранено')

    const failing = toolsWithSite(async () => Response.json({ error: 'Сбой' }, { status: 500 }))
    const read = z.object({ seoChecks: z.unknown() }).parse(await failing.getPage(ref))
    expect(read.seoChecks).toBeUndefined()
  })

  it('правила каталога — про SEO страницы', () => {
    const rules = blockCatalog().rules.join('\n')
    expect(rules).toContain('seo.image')
    expect(rules).toContain('seoChecks')
    expect(rules).toMatch(/30–60 символов/)
  })

  it('правило про анимации называет все блоки с появлением при прокрутке, и team тоже', () => {
    const rule = blockCatalog().rules.find((one) => one.startsWith('Анимации встроенных блоков'))
    expect(revealBlockTypes).toContain('team')
    for (const type of revealBlockTypes) expect(rule).toContain(type)
  })

  it('возвращают ошибку API с путём до кривого поля', async () => {
    const button = { label: 'Жми', href: 'javascript:alert(1)' }
    const save = tools.saveDraft({
      siteId: site.id,
      slug: 'index',
      title: 'Взлом',
      content: { blocks: [{ id: 'c', type: 'cta', props: { title: 'Жми', button } }] },
    })
    await expect(save).rejects.toThrow('content.blocks.0.props.button.href')
  })
})

describe('записи через MCP', () => {
  const setup = async () => {
    const siteId = await api.createSite('Записи MCP')
    const owner = await api.loginAs('owner', siteId)
    const created = await api.app.request(`/api/sites/${siteId}/record-types`, {
      method: 'POST',
      headers: { ...owner.headers, 'content-type': 'application/json' },
      body: JSON.stringify({ preset: 'services' }),
    })
    expect(created.status).toBe(201)
    const own = cmsTools(clientWith((await api.createToken(siteId, 'записи')).token))
    const save = (input: Record<string, unknown>) =>
      own.saveRecordDraft(SaveRecordDraftInput.parse(input))
    return { own, save, owner, siteId }
  }

  it('правка цены в убранном поле возвращает отказ и сохраняет версию записи', async () => {
    const { own, save, owner, siteId } = await setup()
    const title = 'Ремонт'
    const { id, updatedAt } = await save({
      type: 'uslugi',
      slug: 'remont',
      title,
      content: { values: { price: '5000' } },
    })
    const result = await api.app.request(`/api/sites/${siteId}/record-types/uslugi`, {
      method: 'PUT',
      headers: { ...owner.headers, 'content-type': 'application/json' },
      body: JSON.stringify({
        title: 'Услуги',
        accusative: 'услугу',
        section: 'uslugi',
        ownPages: true,
        fields: [],
      }),
    })
    expect(result.status).toBe(200)
    await expect(
      save({ id, title, updatedAt, content: { values: { price: '9000' } } }),
    ).rejects.toThrow('price')
    expect(await own.getRecord({ id })).toMatchObject({ updatedAt })
  })

  it('типы приходят со схемой значений и правилами', async () => {
    const { own } = await setup()
    const { types, rules } = await own.listRecordTypes({})
    expect(types).toMatchObject([{ key: 'uslugi', title: 'Услуги', pagesLive: false, records: 0 }])
    expect(types[0]?.values).toMatchObject({
      properties: { price: { title: 'Цена', maxLength: 60 } },
    })
    expect(rules.join(' ')).toContain('list_records')
  })

  it('создаёт запись, читает и правит её с версией; чужую правку не затирает', async () => {
    const { own, save } = await setup()
    const created = await save({
      type: 'uslugi',
      slug: 'remont',
      title: 'Ремонт',
      content: { values: { price: '[цена]' } },
    })
    expect(created).toMatchObject({ created: true, address: 'uslugi/remont' })
    // Страницы по этому адресу нет: совет «прочитай её» завёл бы в тупик
    await expect(
      own.saveDraft({
        slug: 'uslugi/remont',
        title: 'Ремонт',
        content: PageContent.parse(demoPage),
        updatedAt: null,
      }),
    ).rejects.toThrow('занят записью')
    const { items } = await own.listRecords({ type: 'uslugi' })
    expect(items).toMatchObject([
      { id: created.id, title: 'Ремонт', state: 'draft', values: { price: '[цена]' } },
    ])
    const { id, updatedAt } = created
    const next = { id, title: 'Ремонт квартир', content: { values: { price: '100 ₽' } } }
    const saved = await save({ ...next, updatedAt })
    expect(saved).toMatchObject({ created: false, pageGaps: ['record', 'section', 'template'] })
    expect(await own.getRecord({ id })).toMatchObject({ title: 'Ремонт квартир', published: null })
    await expect(save({ ...next, title: 'Другое', updatedAt })).rejects.toThrow('get_record')
    await expect(save(next)).rejects.toThrow('updatedAt')
    await expect(save({ ...next, updatedAt, slug: 'x' })).rejects.toThrow('только для новой')
  })

  it('занятый адрес, незнакомый тип и поле — понятные отказы', async () => {
    const { save } = await setup()
    const record = { type: 'uslugi', slug: 'a', title: 'А', content: { values: {} } }
    await save(record)
    await expect(save(record)).rejects.toThrow('/uslugi/a/')
    await expect(save({ ...record, type: 'net' })).rejects.toThrow('Такого типа записей нет')
    await expect(save({ ...record, slug: 'b', content: { values: { net: 1 } } })).rejects.toThrow(
      'content.values.net',
    )
    await expect(save({ title: 'А', content: { values: {} } })).rejects.toThrow('type и slug')
  })

  it('схема входа переводится в JSON Schema; блоки шаблона в каталог не попадают', () => {
    expect(z.toJSONSchema(SaveRecordDraftInput, { io: 'input' })).toMatchObject({ type: 'object' })
    const types = blockCatalog().blocks.map((block) => block.type)
    expect(types).toContain('record-list')
    expect(types).not.toContain('record-hero')
    expect(types).not.toContain('record-fields')
  })
})

describe('токен', () => {
  it('list_sites отдаёт только сайт токена', async () => {
    expect(await tools.listSites()).toEqual([{ id: api.demoSiteId, name: expect.any(String) }])
  })

  // Каталоги блоков живут в самом MCP и без токена работают; всё остальное ходит в API
  const offline = new Set(['listBlocks', 'listLessonBlocks'])
  const withApi = Object.entries(cmsTools(undefined)).filter(([name]) => !offline.has(name))

  it.each(withApi)('без токена %s объясняет, как его получить', async (_name, call) => {
    expect(missingTokenMessage).toContain('pnpm token:create --name mcp')
    await expect((call as () => Promise<unknown>)()).rejects.toThrow(missingTokenMessage)
  })

  it('отозванный токен — понятная ошибка, а не «API ответил 401»', async () => {
    const revoked = await api.createToken(api.demoSiteId, 'старый')
    await api.revokeToken(revoked.id)
    const stale = cmsTools(clientWith(revoked.token))
    await expect(stale.listSites()).rejects.toThrow(/не принял токен.*pnpm token:create/s)
  })

  it('отозванный в админке токен получает отказ на следующем же вызове', async () => {
    const owner = await api.loginAs('owner')
    const res = await api.app.request('/api/tokens', {
      method: 'POST',
      headers: { ...owner.headers, 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Claude Code' }),
    })
    const issued = z.object({ id: z.string(), token: z.string() }).parse(await res.json())
    const fresh = cmsTools(clientWith(issued.token))
    expect(await fresh.listSites()).toHaveLength(1)
    const revoke = await api.app.request(`/api/tokens/${issued.id}`, {
      method: 'DELETE',
      headers: owner.headers,
    })
    expect(revoke.status).toBe(204)
    await expect(fresh.listSites()).rejects.toThrow(/не принял токен.*Доступ для ИИ/s)
  })

  it('«только черновики»: save_draft работает, publish_page — отказ со словами, где включить право', async () => {
    const draftsOnly = await api.createToken(api.demoSiteId, 'черновики', {
      publish: false,
      delete: false,
    })
    const drafter = cmsTools(clientWith(draftsOnly.token))
    const ref = { slug: 'tolko-chernovik-mcp' }
    await drafter.saveDraft(SaveDraftInput.parse({ ...ref, title: 'Черновик', content: demoPage }))
    await expect(drafter.publishPage(ref)).rejects.toThrow(
      /Публиковать этому токену не разрешено.*Доступ для ИИ/s,
    )
    const page = z.object({ published: PageContent.nullable() }).parse(await drafter.getPage(ref))
    expect(page.published).toBeNull()
  })

  it('токен другого сайта не видит этот сайт', async () => {
    // Так бывает только в старых базах: API сайтов не создаёт, сайт кладётся напрямую
    const other = await api.createSite('Другой сайт')
    const otherTools = cmsTools(clientWith((await api.createToken(other)).token))
    await expect(otherTools.getPage({ siteId: site.id, slug: 'index' })).rejects.toThrow(
      'Сайт не найден',
    )
    // Без siteId — свой сайт токена, а не сайт установки
    const own = z.object({ siteId: z.string() }).parse(await otherTools.getPage({ slug: 'index' }))
    expect(own.siteId).toBe(other)
  })
})

describe('тема сайта', () => {
  it('get_theme отдаёт тему на сайте с названиями шрифтов, без права её менять', async () => {
    const result = await tools.getTheme({})
    expect(result.theme.colors.accent).toMatch(/^#[0-9a-f]{6}$/i)
    expect(result.fonts).toEqual({ heading: 'Системный', body: 'Системный' })
    expect(result.unpublishedDraft).toBe(false)
    // Тот же токен записать тему не может: тему меняют в админке
    const res = await clientWith(token).api.sites[':siteId'].theme.$put({
      param: { siteId: site.id },
      json: result.theme,
    })
    expect(res.status).toBe(403)
  })
})

describe('шапка сайта', () => {
  it('get_header: шапки на сайте ещё нет — так и говорит; менять её токену нельзя', async () => {
    const result = await tools.getHeader({})
    expect(result.header).toBeNull()
    expect(result.note).toMatch(/Шапку ещё не публиковали/)
    expect(result.draft).toMatchObject({ layout: 'classic', menu: [] })
    const res = await clientWith(token).api.sites[':siteId'].header.$put({
      param: { siteId: site.id },
      json: { layout: 'minimal' },
    })
    expect(res.status).toBe(403)
  })

  it('поиск по сайту виден в get_header и правится черновиком', async () => {
    const { token } = await api.createToken(api.demoSiteId, 'поиск', { designDraft: true })
    const own = cmsTools(clientWith(token))
    const { draft, version } = await own.getHeader({})
    expect(draft.search).toBe(false)
    await own.saveHeaderDraft(
      SaveHeaderDraftInput.parse({ header: { ...draft, search: true }, version }),
    )
    const next = await own.getHeader({})
    expect(next.draft.search).toBe(true)
    await own.saveHeaderDraft(SaveHeaderDraftInput.parse({ header: draft, version: next.version }))
  })

  it('get_header: пункты меню — с адресами на сайте', async () => {
    const owner = await api.loginAs('owner')
    const menu = [{ label: 'Связаться', page: 'index', block: 'contact' }]
    const headers = { ...owner.headers, 'content-type': 'application/json' }
    const url = `/api/sites/${site.id}/header`
    expect(
      (await api.app.request(url, { method: 'PUT', headers, body: JSON.stringify({ menu }) }))
        .status,
    ).toBe(200)
    expect(
      (await api.app.request(`${url}/publish`, { method: 'POST', headers: owner.headers })).status,
    ).toBe(200)
    const result = await tools.getHeader({})
    expect(result.header?.menu).toEqual([
      { ...menu[0], mobileLabel: '', href: '/#contact', newTab: false },
    ])
    expect(result.unpublishedDraft).toBe(false)
    // Подвал — тоже: что на сайте (его ещё не публиковали) и черновик
    expect(result.footer).toBeNull()
    expect(result.footerDraft).toMatchObject({ layout: 'simple', consent: false, text: '' })
    // Черновик подвала сохраняется как есть: в нём нет вычисленных подписей
    const footer = Footer.parse(result.footerDraft)
    const { token } = await api.createToken(api.demoSiteId, 'оформление', { designDraft: true })
    await expect(
      cmsTools(clientWith(token)).saveFooterDraft({ footer, version: result.footerVersion }),
    ).resolves.toBeDefined()
  })

  it('get_header: черновик с внешней ссылкой подходит схеме сохранения без вычисленных полей', async () => {
    const owner = await api.loginAs('owner')
    const headers = { ...owner.headers, 'content-type': 'application/json' }
    const body = JSON.stringify({ menu: [{ label: 'Telegram', url: 'https://t.me/remont' }] })
    const url = `/api/sites/${site.id}/header`
    expect((await api.app.request(url, { method: 'PUT', headers, body })).status).toBe(200)
    const result = await tools.getHeader({})
    expect(result.draft.menu).toEqual([
      {
        label: 'Telegram',
        mobileLabel: '',
        url: 'https://t.me/remont',
      },
    ])
    expect(SaveHeaderDraftInput.parse({ header: result.draft }).header).toEqual(result.draft)
  })

  it('MCP сохраняет цель обучения, а get_header вычисляет href только для показа', async () => {
    const active = await createTestApi({ learnEnabled: true })
    try {
      const { demoSiteId } = active
      const { headers } = await active.loginAs('owner')
      const access = await active.createToken(demoSiteId, 'Меню обучения', { designDraft: true })
      const client = hc<AppType>('http://cms.test', {
        fetch: async (input: string | URL | Request, init?: RequestInit) =>
          active.app.request(input, init),
        headers: { authorization: `Bearer ${access.token}` },
      })
      const editor = cmsTools(client)
      const draft = SaveHeaderDraftInput.parse({
        header: { menu: [{ label: 'Курсы', learn: 'courses' }] },
      })
      expect(() => z.toJSONSchema(SaveHeaderDraftInput, { io: 'input' })).not.toThrow()
      expect(await editor.saveHeaderDraft(draft)).toMatchObject({ draft: draft.header })
      expect(
        (
          await active.app.request(`/api/sites/${demoSiteId}/header/publish`, {
            method: 'POST',
            headers,
          })
        ).status,
      ).toBe(200)
      const result = await editor.getHeader({})
      expect(result.learnMenuAvailable).toBe(true)
      expect(result.header?.menu).toEqual([
        {
          label: 'Курсы',
          mobileLabel: '',
          learn: 'courses',
          href: `${testOrigins.learn}/courses`,
          newTab: false,
        },
      ])
      expect(SaveHeaderDraftInput.parse({ header: result.draft })).toEqual(draft)
    } finally {
      await active.close()
    }
  })
})

const granted = await api.createToken(api.demoSiteId, 'mcp с правом', { blocksDraft: true })
const drafts = cmsTools(clientWith(granted.token))
const owner = await api.loginAs('owner')
const ownerHeaders = { ...owner.headers, 'content-type': 'application/json' }

describe('свои блоки: черновики через MCP', () => {
  const base = `/api/sites/${api.demoSiteId}/custom-blocks`

  const definition = SaveCustomBlockInput.parse({
    definition: {
      key: 'mcp-promo',
      title: 'Промо от нейронки',
      description: 'Заголовок, текст и кнопка',
      category: 'sales',
      fields: [
        { type: 'text', name: 'title', label: 'Заголовок', required: true },
        { type: 'link', name: 'button', label: 'Кнопка' },
      ],
      template:
        '<h2 class="title">{{ title }}</h2>{% if button %}<a class="button" href="{{ button | link }}">{{ button.label }}</a>{% endif %}',
      css: '.title { font-family: var(--font-heading) }',
      example: { title: 'Привет', button: { label: 'Записаться', href: '/zapis' } },
    },
  })

  it('схемы входа новых инструментов переводятся в JSON Schema', () => {
    expect(() => z.toJSONSchema(SaveCustomBlockInput, { io: 'input' })).not.toThrow()
    expect(() => z.toJSONSchema(CheckCustomBlockInput, { io: 'input' })).not.toThrow()
  })

  it('без права на черновики инструменты отвечают, как его включить', async () => {
    await expect(tools.saveCustomBlockDraft(definition)).rejects.toThrow(/pnpm token:grant/)
    await expect(tools.getCustomBlock({ key: 'mcp-promo' })).rejects.toThrow(/pnpm token:grant/)
    await expect(tools.checkCustomBlock({ definition: definition.definition })).rejects.toThrow(
      /pnpm token:grant/,
    )
    // Список опубликованного доступен и без права, как list_blocks
    const list = await tools.listCustomBlocks()
    expect(list.blocks.every((block) => block.published)).toBe(true)
    expect(list.rules.join('\n')).toContain('правильно с выключенным JavaScript')
    expect(list.rules.join('\n')).toContain('Скрипт блока (поле script')
    // Скрипт сайта — то же право
    await expect(tools.getSiteScript()).rejects.toThrow(/pnpm token:grant/)
    await expect(
      tools.saveSiteScriptDraft({ script: { script: 'x()', origins: [] } }),
    ).rejects.toThrow(/pnpm token:grant/)
  })

  it('скрипт сайта: черновик с правом сохраняется, на сайт не попадает', async () => {
    const saved = await drafts.saveSiteScriptDraft({
      script: { script: 'document.body.dataset.js = ""', origins: ['https://widget.example.ru'] },
    })
    expect(saved).toMatchObject({ hasUnpublishedChanges: true, problems: [] })
    expect(saved.who).toContain('только человек')
    const state = await drafts.getSiteScript()
    expect(state.draft).toEqual({
      script: 'document.body.dataset.js = ""',
      origins: ['https://widget.example.ru'],
    })
    expect(state.published).toEqual({ script: '', origins: [] })
  })

  it('сохраняет черновик (создаёт блок), проверяет, показывает HTML; публикует только человек', async () => {
    const saved = await drafts.saveCustomBlockDraft(definition)
    expect(saved).toMatchObject({ created: true, hasUnpublishedChanges: true })
    expect(saved.problems).toEqual([])
    // Повторное сохранение — тот же блок, не создание
    expect(await drafts.saveCustomBlockDraft(definition)).toMatchObject({
      created: false,
      note: expect.stringMatching(/заменён целиком.*не читал.*могли/),
    })
    expect(saved.note).toBeUndefined()

    const checked = await drafts.checkCustomBlock({ key: 'mcp-promo' })
    expect(checked.verdict).toMatch(/Ошибок нет/)
    expect(checked.html).toContain('<a class="button" href="/zapis">Записаться</a>')

    // Свои данные вместо примера: пустая кнопка — блок выглядит правильно без неё
    const without = await drafts.checkCustomBlock({
      key: 'mcp-promo',
      data: { title: 'Только заголовок' },
    })
    expect(without.html).not.toContain('<a')

    const list = await drafts.listCustomBlocks()
    const own = list.blocks.find((block) => block.key === 'mcp-promo')
    expect(own).toMatchObject({ published: false, definition: { key: 'mcp-promo' } })
    expect(own?.state).toMatch(/только черновик/)

    // Токен публиковать не может, даже с правом
    const res = await clientWith(granted.token).api.sites[':siteId']['custom-blocks'][
      ':key'
    ].publish.$post({
      param: { siteId: site.id, key: 'mcp-promo' },
      json: { draft: definition.definition },
    })
    expect(res.status).toBe(403)

    // На страницу такой блок не встаёт, пока человек не опубликует: страницу проверяют по опубликованному
    const onPage = tools.saveDraft({
      slug: 'promo',
      title: 'Промо',
      content: PageContent.parse({
        blocks: [{ id: 'promo-1', type: 'custom:mcp-promo', props: { title: 'Привет' } }],
      }),
    })
    await expect(onPage).rejects.toThrow(/mcp-promo/)

    // Человек публикует — страница принимает блок
    expect(
      (
        await api.app.request(`${base}/mcp-promo/publish`, {
          method: 'POST',
          headers: ownerHeaders,
          body: JSON.stringify({ draft: definition.definition }),
        })
      ).status,
    ).toBe(200)
    await tools.saveDraft({
      slug: 'promo',
      title: 'Промо',
      content: PageContent.parse({
        blocks: [{ id: 'promo-1', type: 'custom:mcp-promo', props: { title: 'Привет' } }],
      }),
    })
  })

  it('свой блок с <h1> в шаблоне — главный заголовок: совет «нет h1» не приходит', async () => {
    const own = SaveCustomBlockInput.parse({
      definition: {
        ...definition.definition,
        key: 'mcp-hero',
        title: 'Первый экран от нейронки',
        template: '<section><h1>{{ title }}</h1></section>',
      },
    })
    await drafts.saveCustomBlockDraft(own)
    expect(
      (
        await api.app.request(`${base}/mcp-hero/publish`, {
          method: 'POST',
          headers: ownerHeaders,
          body: JSON.stringify({ draft: own.definition }),
        })
      ).status,
    ).toBe(200)
    const content = (type: string) =>
      PageContent.parse({ blocks: [{ id: 'top', type, props: { title: 'Привет, я *Лера*' } }] })

    const withOwn = await tools.saveDraft({
      slug: 'svoj-h1',
      title: 'Свой h1',
      content: content('custom:mcp-hero'),
    })
    // Совет «нет h1» — «Важно»; со своим блоком его нет (хорошие проверки в список не попадают)
    expect(withOwn.seoChecks?.map((check) => check.title)).not.toContain(
      'На странице нет главного заголовка (h1)',
    )

    // Свой блок без h1 на странице — совет прежний: h1 нет
    const withoutH1 = await tools.saveDraft({
      slug: 'bez-h1',
      title: 'Без h1',
      content: content('custom:mcp-promo'),
    })
    expect(withoutH1.seoChecks?.map((check) => check.title)).toContain(
      'На странице нет главного заголовка (h1)',
    )
  })

  it('ошибки шаблона возвращаются со строкой и частью — нейронка правит по ним', async () => {
    const broken = SaveCustomBlockInput.parse({
      definition: {
        ...definition.definition,
        key: 'mcp-broken',
        template: '<h2>{{ title }}</h2>\n<script>alert(1)</script>\n<p>{{ nope }}</p>',
      },
    })
    const saved = await drafts.saveCustomBlockDraft(broken)
    expect(saved.problems).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ part: 'template', level: 'error', line: 2 }),
        expect.objectContaining({ part: 'template', level: 'error', line: 3 }),
      ]),
    )
    const checked = await drafts.checkCustomBlock({ key: 'mcp-broken' })
    expect(checked.verdict).toMatch(/Ошибок: \d/)
    // Структура полей, которую API не примет, — ошибка с путём
    await expect(
      drafts.checkCustomBlock({
        definition: {
          ...definition.definition,
          fields: [{ type: 'text', name: 'Bad Name', label: 'x', required: false, maxLength: 10 }],
        },
      }),
    ).rejects.toThrow(/fields/)
  })

  it('у проверки нужен ровно один из key и definition', () => {
    expect(CheckCustomBlockInput.safeParse({}).success).toBe(false)
    expect(
      CheckCustomBlockInput.safeParse({ key: 'a-b', definition: definition.definition }).success,
    ).toBe(false)
    expect(CheckCustomBlockInput.safeParse({ key: 'a-b' }).success).toBe(true)
  })
})

describe('свои шапка и подвал через MCP', () => {
  const base = `/api/sites/${api.demoSiteId}`

  it('get_header показывает выбранный свой вид', async () => {
    // own-header создан и опубликован в «каталоге блоков» выше
    const saved = await api.app.request(`${base}/header`, {
      method: 'PUT',
      headers: ownerHeaders,
      body: JSON.stringify({ custom: { key: 'own-header', props: { tagline: 'Подпись' } } }),
    })
    expect(saved.status, await saved.clone().text()).toBe(200)
    const result = await tools.getHeader({})
    expect(result.draft.custom).toEqual({ key: 'own-header', props: { tagline: 'Подпись' } })
    // Выбрать вид токен не может — даже с правом на черновики блоков
    const res = await clientWith(granted.token).api.sites[':siteId'].header.$put({
      param: { siteId: api.demoSiteId },
      json: { custom: null },
    })
    expect(res.status).toBe(403)
  })

  it('check_custom_block рисует шапку и подвал на образце данных сайта', async () => {
    const header = await drafts.checkCustomBlock({ key: 'own-header' })
    expect(header.html).toContain('href="/about"')
    expect(header.html).toContain('aria-current="page"')
    expect(header.html).toContain('<details class="menu">')

    const created = await api.app.request(`${base}/custom-blocks`, {
      method: 'POST',
      headers: ownerHeaders,
      body: JSON.stringify({ key: 'own-footer', title: 'Подвал', placement: 'footer' }),
    })
    expect(created.status).toBe(201)
    const footer = await drafts.checkCustomBlock({ key: 'own-footer' })
    expect(footer.html).toContain('Название сайта')
    // Строка документов Averra — как на сайте: в шаблоне заготовки политики нет
    expect(footer.html).toMatch(/<div data-legal-footer="">.*Политика конфиденциальности/s)
  })
})

describe('письма сайта через MCP', () => {
  it('список и черновик без публикации; предпросмотр только с примером', async () => {
    const rows = z
      .array(
        z.object({
          id: z.string(),
          defaultText: z.object({ subject: z.string(), preheader: z.string(), body: z.string() }),
        }),
      )
      .parse(await tools.listMailTemplates())
    expect(rows.map((row) => row.id)).toEqual(['lead-new', 'lead-received', 'account-login'])
    const input = {
      template: 'lead-received' as const,
      subject: 'Спасибо, {siteName}',
      preheader: 'Заявка получена',
      body: 'Мы скоро свяжемся с вами.',
    }
    const result = await tools.saveMailTemplateDraft(input)
    expect(result.who).toContain('Публикует человек')
    const saved = z
      .array(z.object({ id: z.string(), draft: z.unknown(), published: z.unknown() }))
      .parse(await tools.listMailTemplates())
    expect(saved.find((row) => row.id === input.template)).toMatchObject({
      draft: { subject: input.subject, preheader: input.preheader, body: input.body },
      published: null,
    })
    expect(await tools.previewMailTemplate(input)).toMatchObject({
      subject: expect.stringContaining('Спасибо'),
      html: expect.stringContaining('Мы скоро свяжемся'),
    })
    await expect(tools.previewMailTemplate({ ...input, body: '{неизвестно}' })).rejects.toThrow(
      'Неизвестная подстановка',
    )
  })
})

describe('черновики темы, шапки и подвала через MCP', () => {
  it('сохраняет три черновика, включая вид и меню, опубликованное и контакты не меняет', async () => {
    const siteId = await api.createSite('Черновики оформления MCP')
    const { token } = await api.createToken(siteId, 'оформление', { designDraft: true })
    const own = cmsTools(clientWith(token))
    const owner = await api.loginAs('owner')
    const headers = { ...owner.headers, 'content-type': 'application/json' }
    const base = `/api/sites/${siteId}`
    for (const [entity, content] of [
      ['theme', defaultTheme],
      ['header', defaultHeader],
      ['footer', defaultFooter],
    ] as const) {
      expect(
        (
          await api.app.request(`${base}/${entity}`, {
            method: 'PUT',
            headers,
            body: JSON.stringify(content),
          })
        ).status,
      ).toBe(200)
      expect(
        (await api.app.request(`${base}/${entity}/publish`, { method: 'POST', headers })).status,
      ).toBe(200)
    }
    const organization = {
      name: 'ИП Закрытов',
      phone: '+7 900 111-22-33',
      email: 'private@example.ru',
      address: { city: 'Закрытый город', street: 'Закрытая улица, 1' },
    }
    expect(
      (
        await api.app.request(`${base}/settings`, {
          method: 'PATCH',
          headers,
          body: JSON.stringify({ organization }),
        })
      ).status,
    ).toBe(200)
    expect(
      (await api.app.request(`${base}/pages/index/publish`, { method: 'POST', headers })).status,
    ).toBe(200)
    for (const entity of ['header', 'footer']) {
      const human = await api.app.request(`${base}/${entity}`, { headers })
      expect(await human.json()).toMatchObject({ contacts: { phone: organization.phone } })
    }
    const beforeTheme = await own.getTheme({})
    const beforeHeader = await own.getHeader({})
    const beforeFooter = await own.getFooter({})
    const theme = { ...beforeTheme.draft, radius: 'large' as const }
    const header = {
      ...beforeHeader.draft,
      layout: 'minimal' as const,
      sticky: !defaultHeader.sticky,
      menu: [{ label: 'Справка', url: 'https://example.ru/help' }],
    }
    const footer = { ...beforeFooter.draft, tone: 'accent' as const, text: 'Новый текст' }
    const saved = [
      await own.saveThemeDraft(SaveThemeDraftInput.parse({ theme })),
      await own.saveHeaderDraft(SaveHeaderDraftInput.parse({ header })),
      await own.saveFooterDraft(SaveFooterDraftInput.parse({ footer })),
    ]
    expect(saved[0]).toMatchObject({
      draft: theme,
      published: beforeTheme.published,
      unpublished: true,
    })
    expect(saved[1]).toMatchObject({
      draft: header,
      published: beforeHeader.published,
      unpublished: true,
    })
    expect(saved[2]).toMatchObject({
      draft: footer,
      published: beforeFooter.published,
      unpublished: true,
    })
    const views = [await own.getTheme({}), await own.getHeader({}), await own.getFooter({})]
    expect(views[0]).toMatchObject({ draft: theme, published: beforeTheme.published })
    expect(views[1]).toMatchObject({ draft: header, published: beforeHeader.published })
    expect(views[2]).toMatchObject({ draft: footer, published: beforeFooter.published })
    for (const view of [...saved, ...views]) {
      expect(view).not.toHaveProperty('contacts')
      const text = JSON.stringify(view)
      const { name, phone, email, address } = organization
      for (const secret of [name, phone, email, address.city, address.street, owner.user.email])
        expect(text).not.toContain(secret)
    }
  })

  it('без права — отказ с подсказкой, без токена — инструкция; чужой сайт закрыт', async () => {
    const foreign = await api.createSite('Чужое оформление')
    for (const [method, input] of [
      ['saveThemeDraft', SaveThemeDraftInput.parse({ theme: defaultTheme })],
      ['saveHeaderDraft', SaveHeaderDraftInput.parse({ header: defaultHeader })],
      ['saveFooterDraft', SaveFooterDraftInput.parse({ footer: defaultFooter })],
    ] as const) {
      const call = () => {
        if (method === 'saveThemeDraft') return tools.saveThemeDraft(input)
        if (method === 'saveHeaderDraft') return tools.saveHeaderDraft(input)
        return tools.saveFooterDraft(input)
      }
      await expect(call()).rejects.toThrow(/Доступ для ИИ.*--design-draft on/s)
    }
    const noToken = cmsTools(undefined)
    await expect(noToken.getFooter({})).rejects.toThrow(missingTokenMessage)
    await expect(noToken.saveThemeDraft({ theme: defaultTheme })).rejects.toThrow(
      missingTokenMessage,
    )
    await expect(noToken.saveHeaderDraft({ header: defaultHeader })).rejects.toThrow(
      missingTokenMessage,
    )
    await expect(noToken.saveFooterDraft({ footer: defaultFooter })).rejects.toThrow(
      missingTokenMessage,
    )
    const granted = cmsTools(
      clientWith((await api.createToken(undefined, 'право', { designDraft: true })).token),
    )
    await expect(granted.getFooter({ siteId: foreign })).rejects.toThrow('Сайт не найден')
    await expect(granted.saveThemeDraft({ siteId: foreign, theme: defaultTheme })).rejects.toThrow(
      'Сайт не найден',
    )
    await expect(
      granted.saveHeaderDraft({ siteId: foreign, header: defaultHeader }),
    ).rejects.toThrow('Сайт не найден')
    await expect(
      granted.saveFooterDraft({ siteId: foreign, footer: defaultFooter }),
    ).rejects.toThrow('Сайт не найден')
  })

  it('ошибки API 400 и 409 сохраняют русский текст и пути полей', async () => {
    const siteId = await api.createSite('Ошибки оформления MCP')
    const own = cmsTools(
      clientWith((await api.createToken(siteId, 'ошибки', { designDraft: true })).token),
    )
    await expect(
      own.saveThemeDraft({
        theme: { ...defaultTheme, colors: { ...defaultTheme.colors, accent: 'красный' } },
      }),
    ).rejects.toThrow('colors.accent')
    await expect(
      own.saveHeaderDraft({
        header: {
          ...defaultHeader,
          menu: [{ label: 'Ссылка', mobileLabel: '', url: 'javascript:alert(1)' }],
        },
      }),
    ).rejects.toThrow('menu.0.url')
    await expect(
      own.saveFooterDraft({ footer: { ...defaultFooter, text: 'А'.repeat(301) } }),
    ).rejects.toThrow('text')
    await expect(
      own.saveHeaderDraft({
        header: {
          ...defaultHeader,
          menu: [{ label: 'Нет страницы', mobileLabel: '', page: 'missing' }],
        },
      }),
    ).rejects.toThrow('menu.0.page')
    await expect(
      own.saveFooterDraft({
        footer: { ...defaultFooter, custom: { key: 'missing-footer', props: {} } },
      }),
    ).rejects.toThrow('custom.key')
    expect((await own.getTheme({})).draft).toEqual(defaultTheme)
    expect((await own.getHeader({})).draft).toMatchObject(defaultHeader)
    expect((await own.getFooter({})).draft).toEqual(defaultFooter)
  })
})

describe('версия черновика: MCP не затирает правки человека', () => {
  it('тема: старая версия — ошибка с подсказкой, своё повторное — не конфликт', async () => {
    const siteId = await api.createSite('Версии темы MCP')
    const own = cmsTools(
      clientWith((await api.createToken(siteId, 'версии', { designDraft: true })).token),
    )
    const read = await own.getTheme({})
    expect(read.version).toEqual(expect.any(String))
    const mine = { ...read.draft, radius: 'large' as const }
    const saved = await own.saveThemeDraft({ theme: mine, version: read.version })
    expect(saved.version).not.toBe(read.version)
    // Ответ потерялся, агент повторил то же сохранение со старой версией: в базе уже его черновик
    expect(await own.saveThemeDraft({ theme: mine, version: read.version })).toMatchObject({
      draft: mine,
      version: saved.version,
    })
    // Черновик с тех пор сохранили другим: старая версия не подходит, агенту сказано перечитать
    await expect(
      own.saveThemeDraft({ theme: { ...read.draft, radius: 'none' }, version: read.version }),
    ).rejects.toThrow(/Перечитай get_theme/)
    expect((await own.getTheme({})).draft).toMatchObject({ radius: 'large' })
  })

  it('null вместо версии на актуальной установке отклоняется без записи', async () => {
    const siteId = await api.createSite('null в MCP')
    const own = cmsTools(
      clientWith(
        (await api.createToken(siteId, 'null', { designDraft: true, blocksDraft: true })).token,
      ),
    )
    const theme = await own.getTheme({})
    const script = await own.getSiteScript()
    await expect(
      own.saveThemeDraft({ theme: { ...theme.draft, radius: 'none' }, version: null }),
    ).rejects.toThrow(/прочитай get_theme и передай version/)
    const header = await own.getHeader({})
    await expect(own.saveHeaderDraft({ header: header.draft, version: null })).rejects.toThrow(
      /прочитай get_header/,
    )
    const footer = await own.getFooter({})
    await expect(
      own.saveFooterDraft({ footer: { ...footer.draft, text: 'Вслепую' }, version: null }),
    ).rejects.toThrow(/прочитай get_footer/)
    await expect(
      own.saveSiteScriptDraft({ script: { script: 'x()', origins: [] }, version: null }),
    ).rejects.toThrow(/прочитай get_site_script/)
    // Ничего не записано: черновики те же, что были до попыток
    expect((await own.getTheme({})).version).toBe(theme.version)
    expect((await own.getFooter({})).version).toBe(footer.version)
    expect((await own.getSiteScript()).version).toBe(script.version)
  })

  it('страница: новая — с null, правка — с updatedAt, публикуется своё', async () => {
    const siteId = await api.createSite('Версии страниц MCP')
    const own = cmsTools(
      clientWith((await api.createToken(siteId, 'страницы', { publish: true })).token),
    )
    const content = PageContent.parse({ blocks: [] })
    const page = (title: string, updatedAt: string | null) =>
      SaveDraftInput.parse({ slug: 'versii', title, content, updatedAt })
    const created = await own.saveDraft(page('Версии', null))
    expect(created.updatedAt).toEqual(expect.any(String))
    // null — только для новой: занятый адрес не перезаписывается вслепую
    await expect(own.saveDraft(page('Ещё раз', null))).rejects.toThrow(/уже есть/)
    const edited = await own.saveDraft(page('Правка', created.updatedAt))
    await expect(own.saveDraft(page('Чужая', created.updatedAt))).rejects.toThrow(
      /Перечитай get_page/,
    )
    await expect(
      own.publishPage({ slug: 'versii', updatedAt: created.updatedAt ?? undefined }),
    ).rejects.toThrow(/Перечитай get_page/)
    expect(
      await own.publishPage({ slug: 'versii', updatedAt: edited.updatedAt ?? undefined }),
    ).toMatchObject({ publishedTitle: 'Правка' })
  })
})

describe('установка клиента, а не pnpm dev', () => {
  const answering = (base: string, fetch: () => Promise<Response>) =>
    cmsTools(hc<AppType>(base, { fetch, headers: { authorization: `Bearer ${token}` } }))

  it.each([
    ['HTML прокси', () => new Response('<h1>Bad Gateway</h1>', { status: 502 }), 502],
    ['пустое тело', () => new Response('', { status: 503 }), 503],
  ])('ответ без JSON (%s) называет код ответа', async (_name, answer, status) => {
    const remote = answering('https://cms.test', async () => answer())
    await expect(remote.listSites()).rejects.toThrow(`API ответил ${status}`)
  })

  it('API не отвечает: pnpm dev советуют только для адреса на этом компьютере', async () => {
    const down = async () => {
      throw new TypeError('fetch failed')
    }
    await expect(answering('https://cms.test', down).listSites()).rejects.toThrow('CMS_API_URL')
    await expect(answering('https://cms.test', down).listSites()).rejects.not.toThrow('pnpm')
    await expect(answering('http://localhost:4000', down).listPages({})).rejects.toThrow('pnpm dev')
  })

  it('ответы save_draft и publish_page не отсылают к localhost и не велят публиковать без права', async () => {
    type Handler = (args: unknown) => Promise<{ content: { text: string }[] }>
    const handlers = new Map<string, Handler>()
    const server = {
      registerTool: (name: string, _config: unknown, handler: Handler) =>
        handlers.set(name, handler),
    }
    const publisher = await api.createToken(api.demoSiteId, 'публикатор', { publish: true })
    registerTools(
      server as unknown as Parameters<typeof registerTools>[0],
      clientWith(publisher.token),
    )
    const call = async (name: string, args: unknown) =>
      (await handlers.get(name)?.(args))?.content[0]?.text ?? ''
    const slug = 'tekst-otveta-mcp'
    const saved = await call(
      'save_draft',
      SaveDraftInput.parse({ slug, title: 'Ответ', content: { blocks: [] } }),
    )
    expect((JSON.parse(saved) as { next: string }).next).toMatch(
      /^Изменения ещё не на сайте\. Если токену разрешено публиковать/,
    )
    const published = await call('publish_page', { slug })
    expect(published).toContain('Опубликовано')
    expect(published).not.toMatch(/localhost|pnpm/)
  })
})
