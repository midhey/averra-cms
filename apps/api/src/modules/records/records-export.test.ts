import { Organization, SiteTemplate } from '@averra/schema'
import { and, eq } from 'drizzle-orm'
import { strToU8, unzipSync, zipSync } from 'fflate'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { pages, records, recordTypes, sites } from '../../db/schema'
import { sharpProcessor } from '../../media/sharp-processor'
import { siteDataEntries } from '../export/site-data'
import { importTemplate, templateEntries } from '../export/site-template'
import { zipStream } from '../export/zip'
import { recordsApi } from './testing'

// Записи в выгрузках: шаблон сайта (на новую установку) и данные сайта (всё, что есть)

const api = await recordsApi()
afterAll(api.close)
beforeEach(api.reset)
const { db, demoSiteId, storage, type, add, savePage, saveType, readType } = api

async function template() {
  const entries = await templateEntries({ db, storage, siteId: demoSiteId, version: '1.0.0' })
  async function* source() {
    yield* entries
  }
  const bytes = new Uint8Array(await new Response(zipStream(source())).arrayBuffer())
  const json = unzipSync(bytes)['template.json']
  if (!json) throw new Error('Нет template.json')
  return { bytes, json: SiteTemplate.parse(JSON.parse(new TextDecoder().decode(json))) }
}
const restore = (siteId: string, bytes: Uint8Array) =>
  importTemplate({ db, storage, images: sharpProcessor(), siteId, bytes })

/** «Услуги» и связанное «Портфолио», у которого список на странице с выбором вручную */
async function filled() {
  await api.services()
  await type({ preset: 'portfolio' })
  const service = await add('uslugi', 'remont', { title: 'Ремонт', values: { price: '100 ₽' } })
  await add('uslugi', 'okna', { title: 'Окна', publish: false })
  const work = await add('portfolio', 'dom', { values: { service: [service.id] } })
  await savePage('raboty', {
    blocks: [
      {
        id: 'list',
        type: 'record-list',
        props: { recordType: 'portfolio', pick: 'manual', records: [work.id] },
      },
    ],
  })
  return { service, work }
}

describe('шаблон сайта', () => {
  it('переносит типы, шаблоны и записи; связи и выбор вручную ведут на новые записи', async () => {
    const { service, work } = await filled()
    const { bytes, json } = await template()
    expect(json.pages.map(({ slug }) => slug)).not.toContain('-uslugi')
    expect(json.recordTypes?.map(({ key }) => key)).toEqual(['uslugi', 'portfolio'])

    const target = await api.createSite()
    expect(await restore(target, bytes)).toEqual({ pages: json.pages.length, records: 3, media: 0 })
    const types = await db.select().from(recordTypes).where(eq(recordTypes.siteId, target))
    expect(types.map(({ key }) => key).sort()).toEqual(['portfolio', 'uslugi'])
    const rows = await db.select().from(records).where(eq(records.siteId, target))
    const find = (slug: string) => rows.find((row) => row.slug === slug)
    expect(find('remont')).toMatchObject({ publishedTitle: 'Ремонт' })
    expect(find('okna')).toMatchObject({ title: 'Окна', published: null })
    expect([service.id, work.id]).not.toContain(find('remont')?.id)
    expect(find('dom')?.published?.values.service).toEqual([find('remont')?.id])
    const pageOf = async (slug: string) =>
      (
        await db
          .select()
          .from(pages)
          .where(and(eq(pages.siteId, target), eq(pages.slug, slug)))
      )[0]
    expect((await pageOf('raboty'))?.published?.blocks[0]?.props).toMatchObject({
      records: [find('dom')?.id],
    })
    expect(await pageOf('-uslugi')).toMatchObject({
      recordTypeId: types.find(({ key }) => key === 'uslugi')?.id,
      published: { seo: { noindex: true } },
    })
    // Раздел типа — страница новой установки
    expect(types.find(({ key }) => key === 'uslugi')?.sectionPageId).toBe(
      (await pageOf('uslugi'))?.id,
    )
  })

  it('без типов поля в файле нет, а файл без него загружается', async () => {
    const { bytes, json } = await template()
    expect(json).not.toHaveProperty('recordTypes')
    expect(await restore(await api.createSite(), bytes)).toMatchObject({ records: 0 })
  })

  it('удалённые поля и связи на удалённые записи в файл не попадают', async () => {
    const { service } = await filled()
    const { fields } = await readType('uslugi')
    await saveType('uslugi', { fields: fields.filter(({ name }) => name !== 'price') })
    await db.delete(records).where(eq(records.id, service.id))
    const { json } = await template()
    const all = json.recordTypes?.flatMap((item) => item.records) ?? []
    expect(all.find(({ slug }) => slug === 'dom')?.content.values.service).toEqual([])
    expect(JSON.stringify(all)).not.toContain('100 ₽')
  })

  it('ключи полей и типов сохраняются при совпадении с реквизитами, текст заменяется', async () => {
    await api.services()
    await savePage('-uslugi', {
      blocks: [
        {
          id: 'f',
          type: 'record-fields',
          props: { items: [{ field: 'price', title: 'Цена price' }] },
        },
        { id: 'l', type: 'record-list', props: { recordType: 'uslugi', hiddenFields: ['price'] } },
      ],
    })
    const organization = Organization.parse({ name: 'price', address: { city: 'uslugi' } })
    await db.update(sites).set({ settings: { organization } }).where(eq(sites.id, demoSiteId))
    const { bytes } = await template()
    const target = await api.createSite()
    await restore(target, bytes)
    const [page] = await db
      .select()
      .from(pages)
      .where(and(eq(pages.siteId, target), eq(pages.slug, '-uslugi')))
    expect(page?.published?.blocks).toMatchObject([
      { props: { items: [{ field: 'price', title: 'Цена [Заполните своё]' }] } },
      { props: { recordType: 'uslugi', hiddenFields: ['price'] } },
    ])
  })

  it('импорт проверяет полный адрес каждой записи до записи данных', async () => {
    await api.services()
    await add('uslugi', 'remont')
    const { json } = await template()
    const type = json.recordTypes?.[0]
    const record = type?.records[0]
    if (!type || !record) throw new Error('Нет записи в шаблоне')
    const segment = 'a'.repeat(64)
    const section = [segment, segment, segment].join('/')
    for (const slug of [segment, `${segment}/${segment}`, section]) {
      json.pages.push({ slug, title: 'Раздел', content: { blocks: [] }, published: true })
    }
    type.section = section
    const target = await api.createSite()
    const archive = () => zipSync({ 'template.json': strToU8(JSON.stringify(json)) })
    for (const slug of ['abcdef', 'index']) {
      record.slug = slug
      await expect(restore(target, archive())).rejects.toThrow()
      expect(SiteTemplate.safeParse(json).error?.issues[0]?.path).toEqual([
        'recordTypes',
        0,
        'records',
        0,
        'slug',
      ])
      expect(await db.select().from(recordTypes).where(eq(recordTypes.siteId, target))).toEqual([])
    }
    record.slug = 'abcde'
    expect(await restore(target, archive())).toMatchObject({ records: 1 })
  })

  it('реквизиты организации убраны и из записей, а связи и ключи целы', async () => {
    await filled()
    await savePage('-uslugi', {
      blocks: [{ id: 'why', type: 'text', props: { body: 'Почему Ремонт: звоните, 100 ₽' } }],
      seo: { description: 'Ремонт за 100 ₽' },
    })
    const [site] = await db.select().from(sites).where(eq(sites.id, demoSiteId))
    const organization = Organization.parse({ name: 'Ремонт', address: { city: '100 ₽' } })
    await db
      .update(sites)
      .set({
        settings: {
          ...site?.settings,
          organization,
        },
      })
      .where(eq(sites.id, demoSiteId))
    const { json } = await template()
    const service = json.recordTypes?.[0]?.records.find(({ slug }) => slug === 'remont')
    expect(service).toMatchObject({
      title: '[Заполните своё]',
      content: { values: { price: '[Заполните своё]' } },
    })
    expect(json.recordTypes?.[1]?.records[0]?.content.values.service).toEqual([service?.id])
    // Общая страница типа — такая же страница: тексты и описание для поиска тоже без реквизитов
    const page = JSON.stringify(json.recordTypes?.[0]?.template)
    expect(page).toContain('Почему [Заполните своё]')
    expect(page).not.toContain('Ремонт')
    expect(page).not.toContain('100 ₽')
  })

  it('загрузить можно только туда, где типов ещё нет; негодные значения — отказ', async () => {
    await filled()
    const { bytes, json } = await template()
    const busy = await api.createSite()
    await db
      .insert(recordTypes)
      .values({ siteId: busy, key: 'a', title: 'А', accusative: 'а', fields: [] })
    await expect(restore(busy, bytes)).rejects.toThrow('типы записей')
    const broken = structuredClone(json)
    for (const record of broken.recordTypes?.[0]?.records ?? [])
      record.content.values = { price: 5 }
    const archive = zipSync({ 'template.json': strToU8(JSON.stringify(broken)) })
    const target = await api.createSite()
    await expect(restore(target, archive)).rejects.toThrow('Услуги')
    expect(await db.select().from(records).where(eq(records.siteId, target))).toEqual([])
  })
})

it('данные сайта: типы со всеми записями и шаблоном; среди страниц шаблона нет', async () => {
  await filled()
  let json = ''
  for await (const entry of siteDataEntries({
    db,
    storage,
    siteId: demoSiteId,
    version: '1.0.0',
    now: new Date(),
  })) {
    if (entry.name !== 'site.json') continue
    if (entry.data instanceof Uint8Array) throw new Error('site.json ожидался потоком')
    const decoder = new TextDecoder()
    for await (const chunk of entry.data) json += decoder.decode(chunk, { stream: true })
  }
  const data = JSON.parse(json) as {
    pages: { slug: string }[]
    recordTypes: {
      key: string
      section: string | null
      template: { slug: string; revisions: unknown[] }
      records: { slug: string; published: unknown }[]
    }[]
  }
  expect(data.pages.map(({ slug }) => slug)).not.toContain('-uslugi')
  expect(data.recordTypes[0]).toMatchObject({
    key: 'uslugi',
    section: 'uslugi',
    template: { slug: '-uslugi', revisions: [{ version: 1 }] },
    records: [{ slug: 'remont' }, { slug: 'okna', published: null }],
  })
})
