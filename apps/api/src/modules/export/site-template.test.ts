import {
  CustomBlockDraft,
  type CustomBlockDraftInput,
  defaultFooter,
  defaultTheme,
  demoPage,
  form,
  Header,
  LEGAL_NOTE_BLOCK_ID,
  LearnCabinetLogo,
  newSiteSettings,
  Organization,
  PAGE_MAX_BLOCKS,
  PageContent,
  SiteTemplate,
  starterCustomBlock,
} from '@averra/schema'
import { and, eq } from 'drizzle-orm'
import { unzipSync, zipSync } from 'fflate'
import sharp from 'sharp'
import { afterAll, describe, expect, it } from 'vitest'
import {
  customBlocks,
  leads,
  mailTemplateTexts,
  media,
  notificationRecipients,
  pageRevisions,
  pages,
  sites,
} from '../../db/schema'
import { mailTemplates } from '../../mail/templates'
import { sharpProcessor } from '../../media/sharp-processor'
import { mediaKey } from '../../media/storage'
import { createTestApi } from '../../testing'
import { sitesRepo } from '../sites/repo'
import { setupChecklist } from '../sites/setup'
import { importTemplate, readTemplateArchive, templateEntries } from './site-template'
import { zipStream } from './zip'

const api = await createTestApi({ version: '0.4.0' })
afterAll(() => api.close())

async function archive(siteId: string) {
  const entries = await templateEntries({
    db: api.db,
    storage: api.storage,
    siteId,
    version: '0.4.0',
  })
  async function* source() {
    yield* entries
  }
  return new Uint8Array(await new Response(zipStream(source())).arrayBuffer())
}

const restore = (siteId: string, bytes: Uint8Array, storage = api.storage) =>
  importTemplate({
    db: api.db,
    storage,
    images: sharpProcessor(),
    siteId,
    bytes,
  })

async function upload(siteId: string, used = true) {
  const image = await sharp({ create: { width: 8, height: 8, channels: 3, background: 'red' } })
    .png()
    .toBuffer()
  const data = new FormData()
  data.set('file', new File([image], used ? 'личное-имя.png' : 'лишнее.png'))
  const res = await api.app.request(`/api/sites/${siteId}/media`, {
    method: 'POST',
    headers: (await api.loginAs('owner')).headers,
    body: data,
  })
  expect(res.status).toBe(201)
  return (await res.json()) as { id: string }
}

describe('шаблоны сайта', () => {
  it('переносит настройки разметки и цель Learn, сохраняя реквизиты за пределами шаблона', async () => {
    const source = await api.createSite()
    const target = await api.createSite()
    const menu = [{ label: 'Курсы', learn: 'courses', mobileLabel: '' }]
    const search = {
      searchMarkup: {
        siteName: 'Фотошкола',
        alternateNames: ['Школа фото'],
        breadcrumbs: false,
        homeLabel: 'К началу',
      },
      localBusiness: {
        openingHours: { Monday: { opens: '09:00', closes: '18:00' } },
        priceRange: '500–1500 ₽',
        areaServed: 'Пермь',
      },
      robotsRules: ['Disallow: /archive/'],
      learnReferenceSeo: { title: 'Справочник по фото', description: 'Правила и примеры' },
    }
    await api.db
      .update(sites)
      .set({
        headerPublished: Header.parse({ menu }),
        settings: {
          ...newSiteSettings(),
          ...search,
          robotsRules: [...search.robotsRules, 'Disallow: /courses/'],
          organization: Organization.parse({
            type: 'LocalBusiness',
            name: 'courses',
            phone: '+79001234567',
          }),
        },
      })
      .where(eq(sites.id, source))
    const bytes = await archive(source)
    const { template } = readTemplateArchive(bytes)
    expect(template.site.settings).toMatchObject(search)
    expect(template.site.settings).not.toHaveProperty('organization')
    expect(template.site.header?.menu).toEqual(menu)

    await restore(target, bytes)
    const restored = await sitesRepo(api.db).find(target)
    expect(restored?.settings).toMatchObject(search)
    expect(restored?.headerPublished?.menu).toEqual(menu)
  })

  it('шапка со ссылками tel: и mailto: выгружается с заглушками и восстанавливается', async () => {
    const source = await api.createSite()
    const target = await api.createSite()
    await api.db
      .update(sites)
      .set({
        headerPublished: Header.parse({
          menu: [{ label: 'Почта', url: 'mailto:private@client.test' }],
          button: { label: 'Позвонить', url: 'tel:+79001234567' },
        }),
      })
      .where(eq(sites.id, source))
    const bytes = await archive(source)
    const text = new TextDecoder().decode(unzipSync(bytes)['template.json'])
    expect(text).not.toContain('private@client.test')
    expect(text).not.toContain('79001234567')
    const { template } = readTemplateArchive(bytes)
    expect(template.site.header?.menu[0]?.url).toBe('mailto:mail@example.invalid')
    expect(template.site.header?.button?.url).toBe('tel:+70000000000')

    await restore(target, bytes)
    const restored = await sitesRepo(api.db).find(target)
    expect(restored?.headerPublished).toMatchObject({ button: { url: 'tel:+70000000000' } })
  })

  it('прямо исключает заявки, контакты, пользователей, токены и получателей', async () => {
    const siteId = await api.createSite('Шаблон')
    const organization = Organization.parse({
      name: 'Секретная организация',
      phone: '+79001234567',
      email: 'private@client.test',
      inn: '1234567890',
      ogrn: '1234567890123',
      address: { street: 'Секретная улица' },
    })
    await api.db
      .update(sites)
      .set({
        settings: {
          ...newSiteSettings(),
          organization,
          url: 'https://old-client.test',
          analytics: { metrika: '12345', ga4: '' },
        },
      })
      .where(eq(sites.id, siteId))
    await api.db.insert(leads).values({
      siteId,
      pageSlug: 'index',
      blockId: 'lead',
      formTitle: 'Секретная заявка',
      data: [{ name: 'name', label: 'Имя', type: 'name', value: 'Секретный посетитель' }],
      consentText: 'Согласен',
      consentPolicyUrl: '/privacy',
      consentedAt: new Date(),
    })
    await api.db.insert(notificationRecipients).values({
      siteId,
      channel: 'email',
      address: 'sales-secret@client.test',
      events: ['lead.new'],
    })
    const token = await api.createToken(siteId, 'секретный токен')
    const { user } = await api.loginAs('owner')
    await sitesRepo(api.db).createPage(
      siteId,
      'privacy',
      'Политика',
      PageContent.parse({
        blocks: [
          {
            id: 'legal',
            type: 'text',
            props: {
              body: `Оператор: ${organization.name}, ${organization.email}, ${organization.inn}`,
            },
          },
        ],
      }),
    )
    const bytes = await archive(siteId)
    const files = unzipSync(bytes)
    const text = new TextDecoder().decode(files['template.json'])
    const template = JSON.parse(text)
    for (const key of ['leads', 'users', 'tokens', 'apiTokens', 'recipients', 'revisions', 'smtp'])
      expect(template).not.toHaveProperty(key)
    for (const key of ['organization', 'url', 'analytics', 'verification'])
      expect(template.site.settings).not.toHaveProperty(key)
    expect(template.site).not.toHaveProperty('leadSettings')
    for (const value of [
      organization.name,
      organization.phone,
      organization.email,
      organization.inn,
      organization.ogrn,
      organization.address.street,
      'old-client.test',
      'Секретный посетитель',
      'sales-secret@client.test',
      'секретный токен',
      token.token,
      user.email,
    ]) {
      expect(text).not.toContain(value)
    }
    expect(Object.keys(files)).toEqual(['template.json'])
    await api.db
      .update(sites)
      .set({ scriptPublished: { script: `const email = '${organization.email}'`, origins: [] } })
      .where(eq(sites.id, siteId))
    await expect(archive(siteId)).rejects.toThrow('В коде сайта остались контакты')
  })

  it('документ на пределе блоков: места для напоминания нет — отказ при выгрузке, с названием', async () => {
    const source = await api.createSite()
    const text = (index: number) => ({ id: `b${index}`, type: 'text', props: { body: 'Пункт' } })
    const content = (count: number) =>
      PageContent.parse({ blocks: Array.from({ length: count }, (_, index) => text(index)) })
    await sitesRepo(api.db).createPage(source, 'privacy', 'Политика', content(PAGE_MAX_BLOCKS))
    await expect(archive(source)).rejects.toThrow('страница «Политика» — в документе уже 50 блоков')

    const privacy = (siteId: string) => and(eq(pages.siteId, siteId), eq(pages.slug, 'privacy'))
    await api.db
      .update(pages)
      .set({ draft: content(PAGE_MAX_BLOCKS - 1) })
      .where(privacy(source))
    const target = await api.createSite()
    await restore(target, await archive(source))
    const [page] = await api.db.select().from(pages).where(privacy(target))
    expect(page?.draft.blocks).toHaveLength(PAGE_MAX_BLOCKS)
    expect(page?.draft.blocks[0]?.id).toBe(LEGAL_NOTE_BLOCK_ID)
  })

  /** Сайт с такой организацией, шапкой и главной: что из них попадёт в шаблон и встанет ли он */
  async function exported(
    organization: Parameters<typeof Organization.parse>[0],
    header: Parameters<typeof Header.parse>[0],
    content: Parameters<typeof PageContent.parse>[0],
  ) {
    const source = await api.createSite()
    await api.db
      .update(sites)
      .set({
        headerPublished: Header.parse(header),
        settings: { ...newSiteSettings(), organization: Organization.parse(organization) },
      })
      .where(eq(sites.id, source))
    await api.db
      .update(pages)
      .set({ draft: PageContent.parse(content) })
      .where(eq(pages.siteId, source))
    const bytes = await archive(source)
    await restore(await api.createSite(), bytes)
    const { template } = readTemplateArchive(bytes)
    const main = template.pages[0]?.content
    if (!main) throw new Error('В шаблоне нет главной')
    return { template, main, text: JSON.stringify(template) }
  }

  it('реквизит в коротком поле: заглушка не помещается — поле очищено, на месте слова — «…»', async () => {
    const description = `Ремонт в городе Новочебоксарск. ${'я'.repeat(268)}`
    const { template, main, text } = await exported(
      { name: 'ВМК', address: { city: 'Новочебоксарск' } },
      { logoMark: 'ВМК', logoText: 'ВМК', menu: [{ label: 'О компании ВМК', page: 'index' }] },
      {
        blocks: [{ id: 'hero', type: 'hero', props: { variant: 'left', title: 'Студия ВМК' } }],
        seo: { description },
      },
    )
    expect(description.length).toBeLessThanOrEqual(300)
    expect(template.site.header?.logoMark).toBe('')
    expect(main.seo?.description).toBe(description.replace('Новочебоксарск', '…'))
    // Где заглушка помещается, она остаётся: видно, что заполнить
    expect(template.site.header?.logoText).toBe('[Заполните своё]')
    expect(template.site.header?.menu[0]?.label).toBe('О компании [Заполните своё]')
    expect(main.blocks[0]?.props).toMatchObject({ title: 'Студия [Заполните своё]' })
    expect(text).not.toContain('ВМК')
    expect(text).not.toContain('Новочебоксарск')
  })

  it('прочерк и части чужих слов — не реквизиты: тексты остаются как были', async () => {
    const title = 'Комкать — нельзя: по-новому и без МКАД'
    const { main } = await exported(
      { name: 'МК', address: { region: '-', city: '—', street: '1' } },
      {},
      {
        blocks: [
          {
            id: 'hero',
            type: 'hero',
            props: { variant: 'left', title, subtitle: 'МК с 1 дня — рядом' },
          },
        ],
      },
    )
    expect(main.blocks[0]?.props).toMatchObject({
      title,
      subtitle: '[Заполните своё] с 1 дня — рядом',
    })
  })

  it('ссылки на страницы и блоки сайта не меняются: они совпадают с адресами в шаблоне', async () => {
    const { template, main } = await exported(
      { name: 'holst' },
      { menu: [{ label: 'Курсы holst', page: 'index', block: 'holst-hero' }] },
      {
        blocks: [
          {
            id: 'holst-hero',
            type: 'hero',
            props: {
              variant: 'left',
              title: '#holst',
              button: { label: 'К курсам', href: '/holst-kursy#holst' },
            },
          },
          { id: 'courses', type: 'course-programme', props: { courseSlug: 'holst-english' } },
        ],
      },
    )
    expect(template.site.header?.menu[0]).toMatchObject({
      label: 'Курсы [Заполните своё]',
      page: 'index',
      block: 'holst-hero',
    })
    expect(main.blocks[0]?.props).toMatchObject({
      title: '#[Заполните своё]',
      button: { href: '/holst-kursy#holst' },
    })
    expect(main.blocks[1]?.props).toEqual({ courseSlug: 'holst-english' })
  })

  /** Сайт организации с опубликованным своим блоком: он стоит на главной с такими данными */
  async function siteWithBlock(
    organization: Parameters<typeof Organization.parse>[0],
    { example, ...block }: Pick<CustomBlockDraftInput, 'fields' | 'template' | 'example'>,
    props: Record<string, unknown> = example ?? {},
    { url = '', published = true } = {},
  ) {
    const siteId = await api.createSite()
    const definition = CustomBlockDraft.parse({
      ...starterCustomBlock('badge', 'Значок'),
      ...block,
      example,
    })
    await api.db.insert(customBlocks).values({
      siteId,
      key: definition.key,
      draft: definition,
      ...(published && { published: definition, publishedAt: new Date() }),
    })
    await api.db
      .update(sites)
      .set({
        settings: { ...newSiteSettings(), url, organization: Organization.parse(organization) },
      })
      .where(eq(sites.id, siteId))
    const content = PageContent.parse({ blocks: [{ id: 'badge', type: 'custom:badge', props }] })
    await api.db.update(pages).set({ draft: content }).where(eq(pages.siteId, siteId))
    return siteId
  }

  it('поля своих блоков, шапки и подвала — обычный текст, как бы их ни назвали', async () => {
    // page в шапке и подвале — страница сайта: поля с таким именем там не бывает
    const placeNames = ['format', 'file', 'key', 'type', 'slug', 'template', 'script', 'url']
    const names = ['page', ...placeNames]
    const own = (keys: string[]) => ({
      fields: keys.map((name) => ({ type: 'text' as const, name, label: name })),
      template: keys.map((name) => `<p>{{ ${name} }}</p>`).join(''),
    })
    const filled = (keys: string[], text: string) =>
      Object.fromEntries(keys.map((name) => [name, text]))
    const details = 'ООО Ромашка, +79991234567'
    const source = await siteWithBlock(
      { name: 'ООО Ромашка', phone: '+79991234567' },
      { ...own(names), example: filled(names, details) },
    )
    for (const place of ['header', 'footer'] as const) {
      const definition = CustomBlockDraft.parse({
        ...starterCustomBlock(`own-${place}`, 'Своё место', place),
        ...own(placeNames),
        example: {},
      })
      await api.db.insert(customBlocks).values({
        siteId: source,
        key: definition.key,
        draft: definition,
        published: definition,
        publishedAt: new Date(),
      })
    }
    const props = filled(placeNames, details)
    await api.db
      .update(sites)
      .set({
        headerPublished: Header.parse({ custom: { key: 'own-header', props } }),
        footerPublished: { ...defaultFooter, custom: { key: 'own-footer', props } },
      })
      .where(eq(sites.id, source))
    const bytes = await archive(source)
    const { site, pages: exportedPages, customBlocks: blocks } = readTemplateArchive(bytes).template
    const text = '[Заполните своё], [Заполните своё]'
    const cleaned = filled(names, text)
    expect(exportedPages[0]?.content.blocks[0]?.props).toEqual(cleaned)
    expect(blocks.find(({ definition }) => definition.key === 'badge')?.definition.example).toEqual(
      cleaned,
    )
    const placeCleaned = filled(placeNames, text)
    expect(site.header?.custom).toEqual({ key: 'own-header', props: placeCleaned })
    expect(site.footer?.custom).toEqual({ key: 'own-footer', props: placeCleaned })
    await restore(await api.createSite(), bytes)
  })

  it('реквизит в примере своего блока: короткое поле очищено, шаблон встаёт на новый сайт', async () => {
    const source = await siteWithBlock(
      { name: 'ВМК' },
      {
        fields: [
          { type: 'text', name: 'mark', label: 'Знак', maxLength: 5 },
          { type: 'text', name: 'code', label: 'Код', required: true, maxLength: 5 },
        ],
        template: '<p>{{ mark }}{{ code }}</p>',
        example: { mark: 'ВМК', code: 'ВМК' },
      },
    )
    const bytes = await archive(source)
    const { template } = readTemplateArchive(bytes)
    expect(template.customBlocks[0]?.definition.example).toEqual({ mark: '', code: '…' })
    expect(await restore(await api.createSite(), bytes)).toEqual({ pages: 1, records: 0, media: 0 })
  })

  it('ссылка на свой домен без https: — не внутренняя: домен заменён', async () => {
    const fields = [
      { type: 'link' as const, name: 'more', label: 'Ссылка' },
      { type: 'link' as const, name: 'inner', label: 'Своя страница' },
    ]
    const inner = { label: 'О нас', href: '/about#team' }
    const source = await siteWithBlock(
      {},
      { fields, template: '<p>текст</p>', example: {} },
      { more: { label: 'Сайт', href: '//client-shop.ru/a' }, inner },
      { url: 'https://client-shop.ru' },
    )
    const { template } = readTemplateArchive(await archive(source))
    expect(template.pages[0]?.content.blocks[0]?.props).toEqual({
      more: { label: 'Сайт', href: '//example.invalid/a' },
      inner,
    })
  })

  it('поле, которое не примет импорт, называет уже выгрузка', async () => {
    const fields = [{ type: 'text' as const, name: 'mark', label: 'Знак', maxLength: 5 }]
    const block = { fields, template: '<p>{{ mark }}</p>' }
    const unpublished = await siteWithBlock({}, { ...block, example: {} }, {}, { published: false })
    await expect(archive(unpublished)).rejects.toThrow(/поле blocks\.0\.type — .*нет на сайте/)
    const example = await siteWithBlock({}, { ...block, example: { mark: 'Длинный' } }, {})
    await expect(archive(example)).rejects.toThrow('свой блок «Значок», поле example.mark')
  })

  it('обязательное поле своего блока короче заглушки: не пустеет, шаблон встаёт на новый сайт', async () => {
    const source = await siteWithBlock(
      { name: 'ВМК', inn: '1234567890' },
      {
        fields: [{ type: 'text', name: 'mark', label: 'Знак', required: true, maxLength: 5 }],
        template: '<p>{{ mark }}</p>',
        example: { mark: 'АБВ' },
      },
      { mark: 'ВМК' },
    )
    const bytes = await archive(source)
    const { template } = readTemplateArchive(bytes)
    expect(template.pages[0]?.content.blocks[0]?.props).toEqual({ mark: '…' })
    expect(await restore(await api.createSite(), bytes)).toEqual({ pages: 1, records: 0, media: 0 })
  })

  it('реквизит в поле со своим форматом: отказ называет место, а не «внутренняя ошибка»', async () => {
    const source = await api.createSite()
    const definition = CustomBlockDraft.parse({
      ...starterCustomBlock('badge', 'Значок'),
      fields: [{ type: 'text', name: 'romashka', label: 'Знак' }],
      template: '<p>текст</p>',
      example: {},
    })
    await api.db
      .insert(customBlocks)
      .values({ siteId: source, key: definition.key, draft: definition })
    await api.db
      .update(sites)
      .set({
        settings: {
          ...newSiteSettings(),
          organization: Organization.parse({ name: 'romashka' }),
        },
      })
      .where(eq(sites.id, source))
    const res = await api.app.request(`/api/sites/${source}/export/template`, {
      headers: (await api.loginAs('owner')).headers,
    })
    expect(res.status).toBe(409)
    const { error } = (await res.json()) as { error: { message: string } }
    expect(error.message).toContain('свой блок «Значок»')
    expect(error.message).toContain('fields.0.name')
  })

  it('пустой сайт восстанавливает страницы, тему, шапку, свои блоки, письма и только используемую медиатеку', async () => {
    const source = await api.createSite('Исходный')
    const image = await upload(source)
    await upload(source, false)
    const definition = starterCustomBlock('card', 'Карточка')
    const theme = { ...defaultTheme, radius: defaultTheme.radius === 'large' ? 'small' : 'large' }
    const content = PageContent.parse({
      blocks: [
        {
          id: 'hero',
          type: 'hero',
          props: {
            variant: 'split',
            title: 'Опубликованное',
            image: { mediaId: image.id, alt: 'Картинка' },
          },
        },
        { id: 'card', type: 'custom:card', props: definition.example },
      ],
    })
    await sitesRepo(api.db).saveDraft(source, 'index', 'Главная', content)
    await api.db.transaction((tx) =>
      tx
        .update(pages)
        .set({ published: content, publishedTitle: 'Главная', publishedAt: new Date() })
        .where(eq(pages.siteId, source)),
    )
    await sitesRepo(api.db).saveDraft(source, 'index', 'Неопубликованные правки', { blocks: [] })
    await sitesRepo(api.db).createPage(source, 'draft', 'Черновик', { blocks: [] })
    const header = Header.parse({})
    const cabinet = {
      achievementIcons: { 'first-lesson': 'medal' },
      tutor: { name: 'Валерия', note: 'занятия 1:1 онлайн' },
      home: {
        style: 'plain',
        note: 'Учимся вместе',
        title: 'Уроки *рисования*',
        subtitle: 'От линии до эскиза',
      },
    }
    await api.db
      .update(sites)
      .set({
        headerPublished: header,
        footerPublished: defaultFooter,
        scriptPublished: { script: 'console.log(1)', origins: [] },
        themePublished: theme,
        settings: { ...newSiteSettings(), ...cabinet },
      })
      .where(eq(sites.id, source))
    const mailText = mailTemplates['lead-received'].defaultText
    await api.db.insert(mailTemplateTexts).values({
      siteId: source,
      template: 'lead-received',
      draft: mailText,
      published: mailText,
      publishedAt: new Date(),
    })
    await api.db.insert(customBlocks).values({
      siteId: source,
      key: definition.key,
      draft: definition,
      published: definition,
      publishedAt: new Date(),
    })
    const original = await archive(source)
    const template = readTemplateArchive(original).template
    expect(template.site.settings).toMatchObject(cabinet)
    expect(template.media).toHaveLength(1)
    expect(template.pages.find((page) => page.slug === 'index')?.title).toBe('Главная')
    const target = await api.createSite()
    expect(await restore(target, original)).toEqual({ pages: 2, records: 0, media: 1 })
    const site = await sitesRepo(api.db).find(target)
    expect(site?.themePublished).toEqual(theme)
    expect(site?.headerPublished).toEqual(header)
    expect(site?.footerPublished).toEqual(defaultFooter)
    expect(site?.scriptPublished).toEqual({ script: 'console.log(1)', origins: [] })
    expect(site?.settings).toMatchObject(cabinet)
    const [mail] = await api.db
      .select()
      .from(mailTemplateTexts)
      .where(eq(mailTemplateTexts.siteId, target))
    expect(mail?.published).toEqual(mailTemplates['lead-received'].defaultText)
    const main = await sitesRepo(api.db).findPage(target, 'index')
    expect(main?.publishedTitle).toBe('Главная')
    expect(main?.draft).toEqual(main?.published)
    const draft = await sitesRepo(api.db).findPage(target, 'draft')
    expect(draft?.published).toBeNull()
    const [picture] = await api.db.select().from(media).where(eq(media.siteId, target))
    expect(picture?.id).not.toBe(image.id)
    expect(picture?.originalName).toBe('картинка')
    expect(JSON.stringify(main?.published)).toContain(picture?.id)
    expect(
      picture && (await api.storage.get(mediaKey(target, picture.id, picture.originalFile))),
    ).toBeTruthy()
    expect(
      await api.db.select().from(customBlocks).where(eq(customBlocks.siteId, target)),
    ).toHaveLength(1)
    expect(
      await api.db.select().from(pageRevisions).where(eq(pageRevisions.siteId, target)),
    ).toHaveLength(1)
    // Повторная выгрузка сохраняет весь переносимый смысл, меняются лишь id медиатеки.
    const again = readTemplateArchive(await archive(target)).template
    // Порядок страниц в архиве база не обещает
    const summary = ({ pages }: typeof template) =>
      pages.map((page) => [page.slug, page.title, page.published]).sort()
    expect(summary(again)).toEqual(summary(template))
  })

  it.each(['страница', 'шаблон записи'])(
    'импорт отклоняет занятый якорь подтверждения до записи данных (%s)',
    async (where) => {
      const target = await api.createSite()
      const { template } = readTemplateArchive(await archive(api.demoSiteId))
      const content = PageContent.parse({
        blocks: [
          { id: 'lead-sent', type: 'text', props: { body: 'Текст' } },
          { id: 'lead', type: 'form', props: form.example },
        ],
      })
      const page = { title: 'Запись', content, published: true }
      if (where === 'страница') template.pages.push({ ...page, slug: 'zapis' })
      else
        template.recordTypes = [
          {
            key: 'uslugi',
            title: 'Услуги',
            accusative: 'услугу',
            section: null,
            ownPages: false,
            fields: [],
            records: [],
            template: page,
          },
        ]
      const bytes = zipSync({ 'template.json': new TextEncoder().encode(JSON.stringify(template)) })
      await expect(restore(target, bytes)).rejects.toThrow('«lead-sent»')
      expect(
        await api.db.select().from(pageRevisions).where(eq(pageRevisions.siteId, target)),
      ).toEqual([])
    },
  )

  it('страницы разделов переносятся в любом порядке; без раздела архив не принимается', async () => {
    const source = await api.createSite('Разделы')
    const target = await api.createSite('Новый')
    // Вложенная страница записана раньше своего раздела — порядок в архиве ничего не значит
    await api.publishPage('o-studii/vakansii', source)
    await api.publishPage('o-studii', source)
    await restore(target, await archive(source))
    const rows = await api.db.select().from(pages).where(eq(pages.siteId, target))
    expect(rows.map(({ slug }) => slug).sort()).toEqual(['index', 'o-studii', 'o-studii/vakansii'])

    const orphan = await api.createSite('Без раздела')
    await api.publishPage('net/vakansii', orphan)
    await expect(archive(orphan)).rejects.toThrow('Раздела /net/ нет')
  })

  it('круговой экспорт демо-сайта → импорт → экспорт', async () => {
    const before = readTemplateArchive(await archive(api.demoSiteId)).template
    const target = await api.createSite()
    await restore(target, await archive(api.demoSiteId))
    const after = readTemplateArchive(await archive(target)).template
    expect(after).toEqual(before)
    expect(before.pages[0]?.content.blocks.length).toBe(demoPage.blocks.length)
  })

  it('переносит настройки и картинки своего достижения и логотипа кабинета', async () => {
    const source = await api.createSite('Школа')
    const image = await upload(source)
    const logo = await upload(source)
    const settings = {
      logo: { light: logo.id },
      achievements: {
        builtIn: { perfect: { disabled: true } },
        custom: [
          {
            id: `custom-${image.id}`,
            title: 'Основы пройдены',
            description: 'Пройти все уроки первого уровня',
            icon: 'trophy',
            mediaId: image.id,
            condition: { type: 'level', slug: 'photo', key: 'basics' },
          },
        ],
      },
    }
    await api.db.update(sites).set({ settings }).where(eq(sites.id, source))
    const bytes = await archive(source)
    const { template, files } = readTemplateArchive(bytes)
    expect(template.site.settings).toMatchObject(settings)
    expect(template.media.map(({ id }) => id).sort()).toEqual([image.id, logo.id].sort())
    expect(files.get(`media/${image.id}/original.png`)).toBeTruthy()
    expect(files.get(`media/${logo.id}/original.png`)).toBeTruthy()

    const target = await api.createSite()
    expect(await restore(target, bytes)).toEqual({ pages: 1, records: 0, media: 2 })
    const restoredSite = await sitesRepo(api.db).find(target)
    const storedLogo = LearnCabinetLogo.parse(restoredSite?.settings.logo)
    const restoredImages = await api.db.select().from(media).where(eq(media.siteId, target))
    const restoredLogo = restoredImages.find(({ id }) => id === storedLogo.light)
    const restored = restoredImages.find(({ id }) => id !== restoredLogo?.id)
    expect(restoredLogo?.id).toBeTruthy()
    expect(restoredLogo?.id).not.toBe(logo.id)
    if (!restored) throw new Error('Не восстановлена картинка достижения')
    expect(restored.id).not.toBe(image.id)
    expect(restoredSite?.settings).toMatchObject({
      achievements: {
        builtIn: settings.achievements.builtIn,
        custom: [{ ...settings.achievements.custom[0], mediaId: restored.id }],
      },
    })
    expect(await api.storage.get(mediaKey(target, restored.id, restored.originalFile))).toBeTruthy()
  })

  it('очищает SVG тем же путём, что загрузка в медиатеку, и откатывает файлы при сбое', async () => {
    const target = await api.createSite()
    const files = unzipSync(await archive(api.demoSiteId))
    const template = readTemplateArchive(await archive(api.demoSiteId)).template
    const id = 'b0000000-0000-4000-8000-000000000001'
    const file = `media/${id}/image.svg`
    template.site.settings.icon = id
    template.media = [{ id, file, originalName: 'icon.svg' }]
    const json = new TextEncoder().encode(JSON.stringify(template))
    const svg = new TextEncoder().encode(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><script>alert(1)</script><path d="M0 0h16v16z"/></svg>',
    )
    const bytes = zipSync({ ...files, 'template.json': json, [file]: svg })
    const removed: string[] = []
    await expect(
      restore(target, bytes, {
        ...api.storage,
        put: async () => {
          throw new Error('Сбой записи файла')
        },
        remove: async (keys) => {
          removed.push(...keys)
          await api.storage.remove(keys)
        },
      }),
    ).rejects.toThrow('Сбой записи файла')
    expect(removed).toHaveLength(1)
    expect(await api.db.select().from(media).where(eq(media.siteId, target))).toHaveLength(0)
    expect((await sitesRepo(api.db).findPage(target, 'index'))?.published).toBeNull()
    await restore(target, bytes)
    const [picture] = await api.db.select().from(media).where(eq(media.siteId, target))
    expect(picture?.mimeType).toBe('image/svg+xml')
    if (!picture) throw new Error('Картинка не импортирована')
    const saved = await api.storage.get(mediaKey(target, picture.id, picture.originalFile))
    expect(new TextDecoder().decode(saved)).not.toContain('<script')
    const brokenTarget = await api.createSite()
    await expect(
      restore(
        brokenTarget,
        zipSync({ 'template.json': json, [file]: new TextEncoder().encode('not an image') }),
      ),
      // Тот же отказ, что у загрузки в медиатеку: файл под видом картинки не принимается
    ).rejects.toThrow('Можно загрузить JPEG')
  })

  it('оригинал тяжелее предела загрузки переносится: в медиатеку он уже попал', async () => {
    const source = await api.createSite()
    // PNG без сжатия тяжелее предела загрузки 10 МБ, но одноцветный: варианты из него готовятся
    // быстро. Из шума AVIF кодируется так долго, что в CI тест не укладывался в минуту
    const heavy = await sharp({
      create: { width: 2000, height: 2000, channels: 3, background: '#336699' },
    })
      .png({ compressionLevel: 0 })
      .toBuffer()
    expect(heavy.length).toBeGreaterThan(10 * 1024 * 1024)
    const image = await upload(source)
    await api.storage.put(mediaKey(source, image.id, 'original.png'), new Uint8Array(heavy))
    await api.db
      .update(sites)
      .set({ settings: { ...newSiteSettings(), ogImage: image.id } })
      .where(eq(sites.id, source))
    const target = await api.createSite()
    expect(await restore(target, await archive(source))).toEqual({ pages: 1, records: 0, media: 1 })
    const [picture] = await api.db.select().from(media).where(eq(media.siteId, target))
    expect(picture).toMatchObject({ width: 2000, height: 2000 })
  })

  it('отказывает живому сайту и не меняет его; пустая опубликованная тоже защищена', async () => {
    const bytes = await archive(api.demoSiteId)
    await expect(restore(api.demoSiteId, bytes)).rejects.toThrow('уже есть свои страницы')
    const target = await api.createSite()
    await sitesRepo(api.db).createPage(target, 'own', 'Своя', { blocks: [] })
    await expect(restore(target, bytes)).rejects.toThrow('уже есть свои страницы')
    expect(await sitesRepo(api.db).findPage(target, 'own')).toBeDefined()
    const publishedTarget = await api.createSite()
    await api.db
      .update(pages)
      .set({ published: { blocks: [] }, publishedTitle: 'Пустая' })
      .where(eq(pages.siteId, publishedTarget))
    await expect(restore(publishedTarget, bytes)).rejects.toThrow('уже есть свои страницы')
  })

  it('отвергает будущую версию, лишние файлы, отсутствующие медиа и неверный JSON до записи', async () => {
    const target = await api.createSite()
    const original = unzipSync(await archive(api.demoSiteId))
    const template = JSON.parse(new TextDecoder().decode(original['template.json']))
    const encode = (value: unknown) => new TextEncoder().encode(JSON.stringify(value))
    await expect(
      restore(target, zipSync({ 'template.json': encode({ ...template, formatVersion: 2 }) })),
    ).rejects.toThrow('Неизвестная версия')
    expect(() => readTemplateArchive(zipSync({ ...original, '../outside': encode('x') }))).toThrow(
      'Недопустимые',
    )
    expect(() =>
      readTemplateArchive(zipSync({ 'template.json': encode({ ...template, site: {} }) })),
    ).toThrow('не прошёл проверку')
    template.site.settings.icon = 'b0000000-0000-4000-8000-000000000001'
    await expect(restore(target, zipSync({ 'template.json': encode(template) }))).rejects.toThrow(
      'отсутствующую картинку',
    )
    expect(await sitesRepo(api.db).listPages(target)).toHaveLength(1)
  })

  it('кнопка отдаёт ZIP владельцу и администратору; редактору и токену отказ', async () => {
    for (const role of ['owner', 'client', 'editor'] as const) {
      const res = await api.app.request(`/api/sites/${api.demoSiteId}/export/template`, {
        headers: (await api.loginAs(role)).headers,
      })
      expect(res.status).toBe(role === 'editor' ? 403 : 200)
      if (res.status === 200)
        expect(
          unzipSync(new Uint8Array(await res.arrayBuffer()))['template.json']?.length,
        ).toBeGreaterThan(0)
    }
    const token = await api.createToken()
    const res = await api.app.request(`/api/sites/${api.demoSiteId}/export/template`, {
      headers: { Authorization: `Bearer ${token.token}` },
    })
    expect(res.status).toBe(403)
  })

  it('чек-лист исчезает по данным без отдельных галочек', async () => {
    const siteId = await api.createSite()
    const site = await sitesRepo(api.db).find(siteId)
    if (!site) throw new Error('Не создан тестовый сайт')
    const missing = async (smtp: boolean) =>
      (await setupChecklist(api.db, site, smtp)).filter((item) => !item.done).map(({ key }) => key)
    expect(await missing(false)).toEqual([
      'organization',
      'documents',
      'smtp',
      'recipients',
      'domain',
    ])
    // Подписи и куда ведут пункты — их обзор показывает ссылками (SetupChecklist.test.tsx)
    const items = await setupChecklist(api.db, site, false)
    expect(items.map(({ key, label, to }) => ({ key, label, to }))).toEqual([
      { key: 'organization', label: 'Организация и реквизиты', to: '/seo/organization' },
      { key: 'documents', label: 'Документы — подставить своё', to: '/pages' },
      { key: 'smtp', label: 'Почта (SMTP)', to: '/mail' },
      { key: 'recipients', label: 'Получатели заявок', to: '/notifications' },
      { key: 'domain', label: 'Домен', to: '/seo' },
    ])
    // SITE_URL из окружения — домен уже есть, даже если в настройках сайта адреса нет
    const withSiteUrl = await setupChecklist(api.db, site, false, 'https://site.test')
    expect(withSiteUrl.find(({ key }) => key === 'domain')?.done).toBe(true)
    site.settings = {
      ...newSiteSettings(),
      url: 'https://client.test',
      organization: Organization.parse({
        name: 'Клиент',
        inn: '1234567890',
        ogrn: '1234567890123',
        email: 'info@client.test',
        address: { street: 'Улица, дом' },
      }),
    }
    await api.db
      .insert(notificationRecipients)
      .values({ siteId, channel: 'email', address: 'info@client.test', events: ['lead.new'] })
    for (const slug of ['privacy', 'consent']) {
      await api.db.insert(pages).values({
        siteId,
        slug,
        title: slug,
        draft: PageContent.parse({
          blocks: [{ id: 'legal', type: 'text', props: { body: 'Документ клиента' } }],
        }),
        published: PageContent.parse({
          blocks: [{ id: 'legal', type: 'text', props: { body: 'Документ клиента' } }],
        }),
        publishedTitle: slug,
      })
    }
    expect(await missing(true)).toEqual([])
    expect((await setupChecklist(api.db, site, true)).every((item) => item.hint !== '')).toBe(true)
    expect(SiteTemplate.safeParse({ formatVersion: 100 }).success).toBe(false)
  })
})
