import { Page } from '@averra/blocks'
import {
  CustomBlockDraft,
  customH1Types,
  PageContent,
  RecordFields,
  type SiteRecord,
  type SiteRecords,
} from '@averra/schema'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { sitemapXml } from './seo'
import { sitePages } from './site-pages'

const stored = (slug: string, blocks: unknown[] = []) => ({
  slug,
  title: slug,
  content: PageContent.parse({ blocks }),
  publishedAt: '2026-12-01T00:00:00.000Z',
})
const record = (id: string, slug: string | null = `uslugi/${id}`, day = '05'): SiteRecord => ({
  id,
  type: 'uslugi',
  title: id,
  slug,
  values: {},
  publishedAt: `2026-12-${day}T00:00:00.000Z`,
})
const data = (records: SiteRecord[]): SiteRecords => ({
  types: [
    {
      key: 'uslugi',
      title: 'Услуги',
      section: { slug: 'uslugi', title: 'Услуги' },
      fields: [],
      template: {
        content: PageContent.parse({
          blocks: [
            { id: 'record', type: 'record-hero', props: {} },
            { id: 'course', type: 'text', props: { body: 'Программа' } },
          ],
          seo: { noindex: true },
        }),
        publishedAt: '2026-12-03T00:00:00.000Z',
        hiddenBlockIds: ['old'],
      },
    },
  ],
  records,
})
const noCourse = (block: { type: string }) => block.type !== 'text'

describe('страницы сайта', () => {
  it('страница записи — рядом с обычными: свой адрес, блоки шаблона, скрытые — отдельно', () => {
    const site = sitePages([stored('index'), stored('uslugi')], data([record('remont')]), noCourse)
    expect(site.pages.map((page) => page.slug)).toEqual(['index', 'uslugi'])
    expect([...site.bySlug.keys()]).toEqual(['index', 'uslugi', 'uslugi/remont'])
    expect(site.bySlug.get('uslugi/remont')).toMatchObject({
      title: 'remont',
      record: { id: 'remont' },
      hiddenBlockIds: ['old', 'course'],
    })
    expect(site.links.at(-1)).toEqual({
      slug: 'uslugi/remont',
      blockIds: ['record'],
      hiddenBlockIds: ['old', 'course'],
    })
    // Адреса шаблона среди страниц нет: он не открывается
    expect(site.bySlug.has('-uslugi')).toBe(false)
  })

  it('занятый адрес остаётся за обычной страницей, запись без адреса страницы не даёт', () => {
    const site = sitePages(
      [stored('uslugi/remont')],
      data([record('remont'), record('zamer', null)]),
      noCourse,
    )
    expect(site.allPages.map((page) => page.slug)).toEqual(['uslugi/remont'])
    expect(site.bySlug.get('uslugi/remont')?.record).toBeUndefined()
  })

  it('для вопросов ко всему сайту хватает одной записи каждого типа', () => {
    const records = Array.from({ length: 50 }, (_, index) => record(`r${index}`))
    const site = sitePages([stored('index')], data(records), noCourse)
    expect(site.allPages).toHaveLength(51)
    expect(site.samples.map((page) => page.slug)).toEqual(['index', 'uslugi/r0'])
  })

  it('снимок без записей — только обычные страницы', () => {
    expect(sitePages([stored('index')], undefined, noCourse).allPages).toHaveLength(1)
  })

  it('500 записей в нескольких списках: слишком большая страница отклоняется до вывода HTML', () => {
    const fields = RecordFields.parse(
      Array.from({ length: 30 }, (_, i) => ({
        type: 'text',
        name: `f${i}`,
        label: 'Поле',
        maxLength: 2000,
        inCard: true,
      })),
    )
    const values = Object.fromEntries(fields.map(({ name }) => [name, 'я'.repeat(2000)]))
    const source = data(
      Array.from({ length: 500 }, (_, i) => ({ ...record(`r${i}`, null), values })),
    )
    for (const type of source.types) type.fields = fields
    const lists = Array.from({ length: 20 }, (_, i) => ({
      id: `list-${i}`,
      type: 'record-list',
      props: { recordType: 'uslugi' },
    }))
    expect(() => sitePages([stored('catalog', lists)], source, noCourse)).toThrow(
      /catalog.*Сколько/,
    )
    expect(
      sitePages(
        [
          stored(
            'catalog',
            lists.map((block) => ({ ...block, hidden: true })),
          ),
        ],
        source,
        noCourse,
      ).allPages,
    ).toHaveLength(1)
  })

  it('пустой список записей — как скрытый блок: ссылка меню на него не выводится', () => {
    const list = (id: string, recordType: string, title?: string) => ({
      id,
      type: 'record-list',
      props: { recordType, ...(title && { title }) },
    })
    const blocks = [list('main', 'gone', 'Услуги'), list('full', 'uslugi'), list('empty', 'gone')]
    const { links } = sitePages([stored('uslugi', blocks)], data([record('remont')]), noCourse)
    // Первый список с заголовком остаётся и пустым: в нём главный заголовок страницы
    expect(links[0]).toEqual({
      slug: 'uslugi',
      blockIds: ['main', 'full'],
      hiddenBlockIds: ['empty'],
    })
  })

  it('свой блок с h1 ниже пустого списка: главный заголовок у него, и списка в меню нет', () => {
    const own = CustomBlockDraft.parse({
      key: 'own-hero',
      title: 'Свой первый экран',
      description: 'h1 в шаблоне',
      fields: [{ type: 'text', name: 'title', label: 'Заголовок' }],
      template: '<section><h1>Заголовок</h1></section>',
      example: {},
    })
    const customBlocks = { 'own-hero': own }
    const blocks = [
      { id: 'portfolio', type: 'record-list', props: { recordType: 'gone', title: 'Работы' } },
      { id: 'top', type: 'custom:own-hero', props: {} },
    ]
    const { links, pages, records } = sitePages(
      [stored('raboty', blocks)],
      data([]),
      noCourse,
      customH1Types([own]),
    )
    const content = pages[0]?.content
    if (!content) throw new Error('страницы нет')
    const html = renderToStaticMarkup(createElement(Page, { content, records, customBlocks }))
    expect(html).not.toContain('id="portfolio"')
    expect(links[0]).toEqual({ slug: 'raboty', blockIds: ['top'], hiddenBlockIds: ['portfolio'] })
  })

  it('карта сайта: у страницы со списком записей даты нет — список менялся и без неё', () => {
    const list = { id: 'list', type: 'record-list', props: { recordType: 'uslugi' } }
    const { allPages } = sitePages([stored('ceny'), stored('raboty', [list])], data([]), noCourse)
    const site = { url: 'https://remont.example', settings: { hideFromSearch: false } }
    const xml = sitemapXml(site as Parameters<typeof sitemapXml>[0], allPages)
    expect(xml).toContain('/ceny/</loc><lastmod>2026-12-01</lastmod>')
    expect(xml).toContain('/raboty/</loc></url>')
  })

  it('карта сайта: дата страницы записи — запись или шаблон, что позже', () => {
    const { allPages } = sitePages(
      [],
      data([record('new'), record('old', 'uslugi/old', '01')]),
      noCourse,
    )
    const site = { url: 'https://remont.example', settings: { hideFromSearch: false } }
    const xml = sitemapXml(site as Parameters<typeof sitemapXml>[0], allPages)
    expect(xml).toContain('/uslugi/new/</loc><lastmod>2026-12-05</lastmod>')
    expect(xml).toContain('/uslugi/old/</loc><lastmod>2026-12-03</lastmod>')
  })
})
