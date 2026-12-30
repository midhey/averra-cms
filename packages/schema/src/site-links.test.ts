import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { blocks } from './blocks'
import { type BlockSchemaNode, blockPropsSchema } from './media-svg'
import { RecordFields } from './records'
import { siteLinkMover } from './site-links'

const moves = [
  { from: 'ceny', to: 'uslugi/ceny' },
  { from: 'ceny/remont', to: 'uslugi/ceny/remont' },
]
const siteUrl = 'https://пример.рф'
const customBlocks = [
  {
    key: 'offer',
    fields: [
      { name: 'title', type: 'text' as const, label: 'Заголовок' },
      { name: 'more', type: 'link' as const, label: 'Ссылка' },
      {
        name: 'items',
        type: 'repeater' as const,
        label: 'Пункты',
        fields: [{ name: 'to', type: 'link' as const, label: 'Ссылка' }],
      },
    ],
  },
]
const mover = siteLinkMover({
  moves,
  siteUrl,
  customBlocks: customBlocks as never,
})

describe('ссылка', () => {
  it.each([
    ['/ceny', '/uslugi/ceny'],
    ['/ceny/', '/uslugi/ceny/'],
    ['/ceny#tarify', '/uslugi/ceny#tarify'],
    ['/ceny/?utm=a/b#tarify', '/uslugi/ceny/?utm=a/b#tarify'],
    ['/ceny/remont/', '/uslugi/ceny/remont/'],
    ['https://пример.рф/ceny/', 'https://пример.рф/uslugi/ceny/'],
    [
      'https://xn--e1afmkfd.xn--p1ai:443/ceny?a=1',
      'https://xn--e1afmkfd.xn--p1ai:443/uslugi/ceny?a=1',
    ],
  ])('%s → %s', (link, expected) => {
    expect(mover.href(link)).toBe(expected)
  })

  it.each([
    '/',
    '/ceny-2/',
    '/ceny/drugoe/',
    '/ceny.pdf',
    '/ceny//',
    '//ceny',
    '#ceny',
    'tel:+70000000000',
    'https://example.com/ceny/',
    'https://пример.рф',
    '/uslugi/?back=/ceny/',
    `/ceny/?${'a'.repeat(1990)}`,
  ])('не трогает %s', (link) => {
    expect(mover.href(link)).toBe(link)
  })

  it('старая и новая страница меняются адресами по очереди не сливаясь', () => {
    const lift = siteLinkMover({
      moves: [
        { from: 'a/c', to: 'c' },
        { from: 'a/a/c', to: 'a/c' },
      ],
    })
    expect(lift.href('/a/a/c')).toBe('/a/c')
    expect(lift.href('/a/c')).toBe('/c')
  })
})

describe('содержимое страницы', () => {
  const button = (href: string) => ({ label: 'Цены', href })
  const content = {
    blocks: [
      { id: 'hero', type: 'hero', props: { title: '/ceny/', button: button('/ceny/#top') } },
      { id: 'form', type: 'form', props: { title: 'Ф', policyUrl: '/ceny/', consentUrl: '/ceny' } },
      {
        id: 'offer',
        type: 'custom:offer',
        props: { title: '/ceny/', more: button('/ceny/'), items: [{ to: button('/ceny') }] },
      },
      {
        id: 'gone',
        type: 'custom:gone',
        props: { path: '/ceny/', list: [button('/ceny/')], href: '/ceny/' },
      },
      { id: 'next', type: 'block-from-next-version', props: { href: '/ceny/' } },
    ],
    seo: { description: '/ceny/', canonical: '/ceny/' },
    future: { href: '/ceny/' },
  }

  it('меняет ссылки по схеме полей, текст и незнакомое не трогает', () => {
    const next = mover.content(content)
    expect(next.blocks[0]?.props).toEqual({
      title: '/ceny/',
      button: button('/uslugi/ceny/#top'),
    })
    expect(next.blocks[1]?.props).toMatchObject({
      policyUrl: '/uslugi/ceny/',
      consentUrl: '/uslugi/ceny',
    })
    expect(next.blocks[2]?.props).toEqual({
      title: '/ceny/',
      more: button('/uslugi/ceny/'),
      items: [{ to: button('/uslugi/ceny') }],
    })
    // Определение удалили: ссылка — только целая кнопка
    expect(next.blocks[3]?.props).toEqual({
      path: '/ceny/',
      list: [button('/uslugi/ceny/')],
      href: '/ceny/',
    })
    expect(next.blocks[4]).toBe(content.blocks[4])
    expect(next.seo).toEqual({ description: '/ceny/', canonical: '/uslugi/ceny/' })
    expect(next.future).toBe(content.future)
  })

  it('исходные данные не меняет, а без ссылок возвращает тот же объект', () => {
    const before = JSON.parse(JSON.stringify(content))
    mover.content(content)
    expect(content).toEqual(before)
    const other = { blocks: [{ id: 'hero', type: 'hero', props: { button: button('/o-nas/') } }] }
    expect(mover.content(other)).toBe(other)
    expect(mover.content(null)).toBeNull()
  })

  it('знает каждую ссылку встроенных блоков: у всех полей с правилом Href есть пометка', () => {
    const missed: string[] = []
    let links = 0
    const visit = (node: BlockSchemaNode & { pattern?: string }, path: string) => {
      if (node.pattern?.includes('mailto:')) {
        links += 1
        if (!node['x-link']) missed.push(path)
      }
      for (const [key, child] of Object.entries(node.properties ?? {}))
        visit(child, `${path}.${key}`)
      for (const child of [node.items, ...(node.anyOf ?? []), ...(node.oneOf ?? [])]) {
        if (child) visit(child, path)
      }
    }
    for (const { type } of blocks) visit(blockPropsSchema(type) as BlockSchemaNode, type)
    expect(missed).toEqual([])
    expect(links).toBeGreaterThan(5)
    // Ссылочных схем ($ref) обход не раскрывает: появятся — этот тест скажет
    for (const block of blocks) {
      expect(JSON.stringify(z.toJSONSchema(block.props, { io: 'input' }))).not.toContain('$ref')
    }
  })
})

describe('шапка, подвал и настройки', () => {
  it('шапка: страницы меню и кнопки, полные ссылки на свой сайт, поля своей шапки', () => {
    const header = {
      menu: [
        { label: 'Цены', page: 'ceny', block: 'tarify' },
        { label: 'Телеграм', url: 'https://t.me/ceny' },
        { label: 'Сами', url: 'https://пример.рф/ceny/' },
        { label: 'Главная', page: 'index' },
      ],
      button: { label: 'Цены', page: 'ceny' },
      custom: { key: 'offer', props: { more: { label: 'Цены', href: '/ceny/' } } },
      future: 1,
    }
    expect(mover.header(header)).toEqual({
      menu: [
        { label: 'Цены', page: 'uslugi/ceny', block: 'tarify' },
        header.menu[1],
        { label: 'Сами', url: 'https://пример.рф/uslugi/ceny/' },
        header.menu[3],
      ],
      button: { label: 'Цены', page: 'uslugi/ceny' },
      custom: { key: 'offer', props: { more: { label: 'Цены', href: '/uslugi/ceny/' } } },
      future: 1,
    })
    expect(mover.header(null)).toBeNull()
    const footer = { note: '/ceny/', custom: header.custom }
    expect(mover.footer(footer)).toMatchObject({
      note: '/ceny/',
      custom: { props: { more: { href: '/uslugi/ceny/' } } },
    })
  })

  it('настройки: «куда» редиректов, страница политики, robots.txt', () => {
    const settings = {
      description: '/ceny/',
      redirects: [
        { from: '/price', to: '/ceny/?a=1' },
        { from: '/ceny-old', to: 'https://пример.рф/ceny/' },
        { from: '/x', to: '/y' },
      ],
      cookies: { mode: 'consent', policyPage: 'ceny' },
      robotsRules: ['Disallow: /ceny/', 'Allow: /x/'],
    }
    expect(mover.settings(settings)).toEqual({
      description: '/ceny/',
      redirects: [
        { from: '/price', to: '/uslugi/ceny/?a=1' },
        { from: '/ceny-old', to: 'https://пример.рф/uslugi/ceny/' },
        { from: '/x', to: '/y' },
      ],
      cookies: { mode: 'consent', policyPage: 'uslugi/ceny' },
      robotsRules: ['Disallow: /uslugi/ceny/', 'Allow: /x/'],
    })
    const other = { redirects: [{ from: '/x', to: '/y' }] }
    expect(mover.settings(other)).toBe(other)
  })

  it('редирект с нового адреса на прежний уходит: иначе таблица с петлёй', () => {
    const rows = [
      { from: '/uslugi/ceny', to: '/ceny/' },
      { from: '/price', to: '/ceny/' },
    ]
    expect(mover.settings({ redirects: rows })).toEqual({
      redirects: [{ from: '/price', to: '/uslugi/ceny/' }],
    })
  })

  it('петля убирает только свои редиректы: соседние с новых адресов раздела остаются', () => {
    const section = siteLinkMover({
      moves: [
        { from: 'old', to: 'new' },
        { from: 'old/info', to: 'new/info' },
        { from: 'old/team', to: 'new/team' },
      ],
    })
    const rows = [
      { from: '/new', to: '/old/' },
      { from: '/new/info', to: '/contacts/' },
      // Петля в три шага: /new/team → /a → /b → /new/team
      { from: '/new/team', to: '/a' },
      { from: '/a', to: '/b' },
      { from: '/b', to: '/old/team/' },
      { from: '/sale', to: '/old/' },
    ]
    expect(section.settings({ redirects: rows })).toEqual({
      redirects: [
        { from: '/new/info', to: '/contacts/' },
        { from: '/a', to: '/b' },
        { from: '/b', to: '/new/team/' },
        { from: '/sale', to: '/new/' },
      ],
    })
  })

  it('со старого адреса посетителей ведут на другую страницу: ссылки остаются ей', () => {
    const draft = siteLinkMover({
      moves: [{ from: 'ceny', to: 'novye-ceny' }],
      foreign: new Set(['ceny']),
    })
    expect(draft.href('/ceny/')).toBe('/ceny/')
    // Пункт меню хранит саму страницу, а не ссылку: он идёт за ней
    expect(draft.slug('ceny')).toBe('novye-ceny')
  })
})

describe('содержимое записи', () => {
  const mover = siteLinkMover({
    moves: [
      { from: 'ceny', to: 'uslugi/ceny' },
      { from: 'uslugi/remont', to: 'uslugi/remont-kvartir' },
    ],
  })
  const fields = RecordFields.parse([
    { type: 'text', name: 'note', label: 'Заметка' },
    { type: 'link', name: 'more', label: 'Ссылка' },
    {
      type: 'repeater',
      name: 'list',
      label: 'Список',
      fields: [{ type: 'link', name: 'link', label: 'Ссылка' }],
    },
  ])

  it('ссылки полей, canonical и кнопки удалённых полей; текст и чужое — как были', () => {
    const content = {
      values: {
        note: '/ceny/',
        more: { label: 'Цены', href: '/ceny/' },
        list: [{ link: { label: 'Ремонт', href: '/uslugi/remont/#foto' } }],
        old: { label: 'Цены', href: '/ceny' },
        gone: '/ceny/',
      },
      seo: { canonical: '/ceny/', title: '/ceny/' },
    }
    expect(mover.record(content, fields)).toEqual({
      values: {
        note: '/ceny/',
        more: { label: 'Цены', href: '/uslugi/ceny/' },
        list: [{ link: { label: 'Ремонт', href: '/uslugi/remont-kvartir/#foto' } }],
        old: { label: 'Цены', href: '/uslugi/ceny' },
        gone: '/ceny/',
      },
      seo: { canonical: '/uslugi/ceny/', title: '/ceny/' },
    })
  })

  it('нечего менять — тот же объект', () => {
    const content = { values: { note: '/ceny/' } }
    expect(mover.record(content, fields)).toBe(content)
    expect(mover.record(null, fields)).toBeNull()
  })
})
