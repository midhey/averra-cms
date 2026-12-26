// @vitest-environment happy-dom
import {
  CustomBlockDraft,
  customH1Types,
  demoPage,
  legalPageContent,
  type MediaMap,
  mainHeadingBlock,
  Organization,
  PageContent,
  pageSeoChecks,
} from '@averra/schema'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { Page } from './Page'

const render = (input: unknown, media?: MediaMap) =>
  renderToStaticMarkup(<Page content={PageContent.parse(input)} media={media} />)
const countH1 = (html: string) => html.match(/<h1[\s>]/g)?.length ?? 0

const mediaId = '3f1c2a4e-5b6d-4e7f-8a9b-0c1d2e3f4a5b'
const media: MediaMap = {
  [mediaId]: {
    width: 960,
    height: 640,
    variants: (['avif', 'webp', 'jpeg'] as const).map((format) => ({
      format,
      width: 960,
      height: 640,
      url: `/api/media/${mediaId}/960.${format}`,
    })),
  },
}
const splitHero = (id: string, alt: string) => ({
  id,
  type: 'hero',
  props: { variant: 'split', title: `Блок ${id}`, image: { mediaId, alt } },
})

describe('Page', () => {
  it('скрытые блоки не выводятся ни на сайте, ни в предпросмотре; h1 у первого видимого', () => {
    const content = PageContent.parse({
      blocks: [
        { ...splitHero('hidden', 'Скрытое фото'), hidden: true },
        { id: 'custom-hidden', type: 'custom:offer', hidden: true, props: {} },
        splitHero('visible', 'Видимое фото'),
      ],
    })
    for (const preview of [false, true]) {
      const html = renderToStaticMarkup(<Page content={content} media={media} preview={preview} />)
      expect(html).not.toContain('id="hidden"')
      expect(html).not.toContain('Скрытое фото')
      expect(html).not.toContain('custom-hidden')
      expect(countH1(html)).toBe(1)
      expect(html).toMatch(/<h1[^>]*>Блок visible<\/h1>/)
      expect(html).toContain('fetchPriority="high"')
    }
    expect(mainHeadingBlock(content.blocks)?.id).toBe('visible')
    expect(content.blocks).toHaveLength(3)
    const onlyHidden = { ...content, blocks: content.blocks.slice(0, 2) }
    expect(render(onlyHidden)).toBe('<main id="content"></main>')
    const checks = pageSeoChecks(
      { slug: 'offer', title: 'Акция', blocks: onlyHidden.blocks },
      { titleTemplate: '', description: '', ogImage: null, url: null, hideFromSearch: false },
    )
    expect(checks.find((check) => check.id === 'h1')?.level).toBe('problem')
  })
  it('рендерит демо-лендинг с одним h1', () => {
    expect(countH1(render(demoPage))).toBe(1)
  })

  it('ставит якоря по id блоков', () => {
    expect(render(demoPage)).toContain('id="contact"')
  })

  it('отдаёт h1 только первому блоку «Первый экран»', () => {
    const html = render({
      blocks: [
        { id: 'a', type: 'hero', props: { title: 'Главный' } },
        { id: 'b', type: 'hero', props: { title: 'Второй' } },
      ],
    })
    expect(countH1(html)).toBe(1)
    expect(html).toMatch(/<h2[^>]*>Второй<\/h2>/)
  })

  describe('свой блок с h1', () => {
    const own = CustomBlockDraft.parse({
      key: 'le-hero',
      title: 'Первый экран Леры',
      description: 'Свой первый экран',
      fields: [{ type: 'text', name: 'title', label: 'Заголовок', required: true }],
      template: '<section><h1>{{ title }}</h1></section>',
      example: { title: 'Привет' },
    })
    const customBlocks = { 'le-hero': own }
    const renderCustom = (input: unknown) =>
      renderToStaticMarkup(<Page content={PageContent.parse(input)} customBlocks={customBlocks} />)
    const mine = { id: 'top', type: 'custom:le-hero', props: { title: 'Привет, я Лера' } }
    const hero = { id: 'h', type: 'hero', props: { title: 'Второй' } }

    it('скрытый свой блок с h1 не выводится и не забирает h1 у видимого', () => {
      const html = renderCustom({ blocks: [{ ...mine, hidden: true }, hero] })
      expect(html).not.toContain('Привет, я Лера')
      expect(html).toMatch(/<h1[^>]*>Второй<\/h1>/)
    })

    it('h1 страницы — он, а «Первый экран» после него становится h2', () => {
      const content = PageContent.parse({ blocks: [mine, hero] })
      const html = renderCustom(content)
      expect(countH1(html)).toBe(1)
      expect(html).toContain('<h1>Привет, я Лера</h1>')
      expect(html).toMatch(/<h2[^>]*>Второй<[/]h2>/)
      expect(mainHeadingBlock(content.blocks, customH1Types([own]))?.id).toBe('top')
    })

    it('проверка SEO видит этот h1 и не говорит «нет h1»', () => {
      const site = { titleTemplate: '', description: '', ogImage: null, url: null }
      const check = (blocks: unknown[], ownH1?: ReadonlySet<string>) =>
        pageSeoChecks(
          { slug: 'a', title: 'А', blocks: PageContent.parse({ blocks }).blocks },
          { ...site, hideFromSearch: false },
          ownH1 ? { ownH1 } : {},
        ).find((item) => item.id === 'h1')
      const ownH1 = customH1Types([own])
      expect(check([mine], ownH1)).toMatchObject({ level: 'good' })
      expect(check([mine], ownH1)?.title).toContain('Привет, я Лера')
      // Без определений (старый MCP, не загрузились блоки) совет прежний
      expect(check([mine])?.level).toBe('problem')
    })
  })

  it.each([
    [
      'без «Первого экрана»',
      [{ id: 'c', type: 'cta', props: { title: 'Жми', button: { label: 'Да', href: '#c' } } }],
    ],
    [
      '«Первый экран» не первым',
      [
        { id: 'c', type: 'cta', props: { title: 'Жми', button: { label: 'Да', href: '#c' } } },
        { id: 'h', type: 'hero', props: { title: 'Главный' } },
        { id: 'h2', type: 'hero', props: { title: 'Ещё' } },
      ],
    ],
  ])('проверка h1 в редакторе говорит то же, что рисует страница: %s', (_, blocks) => {
    const content = PageContent.parse({ blocks })
    const html = render(content)
    const main = mainHeadingBlock(content.blocks)
    expect(countH1(html)).toBe(main ? 1 : 0)
    if (main?.type === 'hero') expect(html).toContain(`>${main.props.title}</h1>`)
    const site = {
      titleTemplate: '',
      description: '',
      ogImage: null,
      url: null,
      hideFromSearch: false,
    }
    const h1 = pageSeoChecks({ slug: 'a', title: 'А', blocks: content.blocks }, site).find(
      (check) => check.id === 'h1',
    )
    expect(h1?.level).toBe(main ? 'warning' : 'problem')
  })

  it('первый экран split выводит картинку рядом с текстом', () => {
    const html = render({ blocks: [splitHero('a', 'Мастер кладёт плитку')] }, media)
    expect(html).toMatch(/<picture[^>]*>.*<\/picture>/)
    expect(html).toContain('alt="Мастер кладёт плитку"')
  })

  it('первый экран на фото: фото на весь блок под затемнением, текст поверх, грузится первым', () => {
    const cover = {
      id: 'top',
      type: 'hero',
      props: { variant: 'cover', title: 'Ремонт кухонь', image: { mediaId, alt: 'Новая кухня' } },
    }
    document.body.innerHTML = render({ blocks: [cover] }, media)
    const section = document.querySelector('section#top')
    const backdrop = section?.querySelector('[data-hero-cover]')
    expect(section?.hasAttribute('data-backdrop')).toBe(true)
    // Фото — до содержимого и не в нём: текст лежит поверх
    expect(backdrop?.querySelector('img')?.getAttribute('alt')).toBe('Новая кухня')
    expect(backdrop?.querySelector('img')?.getAttribute('sizes')).toBe('100vw')
    expect(backdrop?.querySelector('img')?.getAttribute('fetchpriority')).toBe('high')
    expect(backdrop?.querySelector('span')?.getAttribute('aria-hidden')).toBe('true')
    expect(backdrop?.contains(section?.querySelector('h1') ?? null)).toBe(false)
    expect(section?.querySelector('h1')?.textContent).toBe('Ремонт кухонь')
  })

  it('первый экран на фото без файла в справочнике — просто текст, без пустого фона', () => {
    const cover = {
      id: 'top',
      type: 'hero',
      props: { variant: 'cover', title: 'Ремонт', image: { mediaId, alt: 'Кухня' } },
    }
    const html = render({ blocks: [cover] })
    expect(html).toContain('Ремонт')
    expect(html).not.toContain('data-backdrop')
  })

  it('предпросмотр показывает удалённую картинку заметной заглушкой', () => {
    const content = {
      blocks: [
        {
          id: 'top',
          type: 'hero',
          props: { variant: 'split', title: 'Заголовок', image: { mediaId, alt: 'Фото' } },
        },
      ],
    }
    const html = renderToStaticMarkup(
      <Page content={PageContent.parse(content)} media={{}} preview />,
    )
    expect(html).toContain('Картинка удалена из медиатеки — выберите другую')
    expect(html).toContain('role="img"')
  })

  it('картинку первого блока грузит сразу, картинки ниже — лениво', () => {
    const html = render({ blocks: [splitHero('a', 'Первая'), splitHero('b', 'Вторая')] }, media)
    const [first, second] = [...html.matchAll(/<img[^>]*>/g)].map(([tag]) => tag)
    expect(first).toMatch(/loading="eager"/)
    expect(first).toMatch(/fetchPriority="high"/i)
    expect(second).toMatch(/loading="lazy"/)
    expect(second).not.toMatch(/fetchPriority/i)
  })

  it('без справочника медиа страница всё равно рендерится, просто без картинок', () => {
    const html = render({ blocks: [splitHero('a', 'Фото')] })
    expect(html).toContain('Блок a')
    expect(html).not.toContain('<picture')
  })
})

describe('блок «Текст»', () => {
  const textPage = (body: string, title?: string) => ({
    blocks: [{ id: 'about', type: 'text', props: title ? { title, body } : { body } }],
  })

  it('абзацы, список и подзаголовок — своими тегами', () => {
    const html = render(textPage('Абзац\n\n## Подробнее\n- раз\n- два', 'О нас'))
    expect(html).toContain('<h2 class=')
    expect(html).toContain('>О нас</h2>')
    expect(html).toMatch(/<h3[^>]*>Подробнее<\/h3>/)
    expect(html).toContain('<li>раз</li><li>два</li>')
    expect(html).toMatch(/<p>Абзац<\/p>/)
  })

  it('страница только из текста помечена документом, колонку можно задать явно', () => {
    expect(render(textPage('Абзац'))).toContain('data-text-page="true"')
    const html = render({
      blocks: [
        { id: 'a', type: 'text', props: { body: 'Слева', column: 'start' } },
        splitHero('b', 'Фото'),
      ],
    })
    expect(html).not.toContain('data-text-page')
    expect(html).toContain('data-column="start"')
  })

  it('HTML в тексте — текст, а не разметка', () => {
    const html = render(textPage('<img src=x onerror=alert(1)>'))
    expect(html).not.toContain('<img')
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;')
  })

  it('политика из шаблона: один h1 и реквизиты экранированы', () => {
    const content = legalPageContent('privacy', {
      siteName: 'Сайт',
      siteUrl: null,
      organization: Organization.parse({ name: 'ООО «<script>alert(1)</script>»' }),
      metrika: true,
      ga4: false,
      cookieMode: 'consent',
      forms: true,
      telegram: false,
      mail: true,
      visitorConfirmation: false,
      video: [],
      leadRetentionDays: 180,
      policyPage: '',
      date: '2026-10-22',
    })
    const html = render(content)
    expect(countH1(html)).toBe(1)
    expect(html).not.toContain('<script>')
    expect(html).toContain('ООО «&lt;script&gt;alert(1)&lt;/script&gt;»')
  })
})

describe('хлебные крошки', () => {
  const crumbs = [
    { label: 'Главная', href: '/', current: false },
    { label: 'Услуги', href: '/uslugi/', current: false },
    { label: 'Ремонт', href: '/uslugi/remont/', current: true },
  ]
  const text = (column?: string) => ({
    id: 'text',
    type: 'text',
    props: { body: 'Абзац', ...(column && { column }) },
  })
  const nav = (blocks: unknown[], props: { crumbs?: typeof crumbs; nested?: boolean } = {}) => {
    const root = document.createElement('div')
    root.innerHTML = renderToStaticMarkup(
      <Page content={PageContent.parse({ blocks })} {...props} />,
    )
    return root.querySelector('nav[aria-label="Хлебные крошки"]')
  }

  it('стоят первыми в main: ссылки на разделы и текущая без ссылки', () => {
    const found = nav([splitHero('hero', 'Фото')], { crumbs })
    expect(found?.parentElement?.id).toBe('content')
    expect(found?.parentElement?.firstElementChild).toBe(found)
    expect([...(found?.querySelectorAll('a') ?? [])].map((a) => a.getAttribute('href'))).toEqual([
      '/',
      '/uslugi/',
    ])
    expect(found?.querySelector('[aria-current="page"]')?.textContent).toBe('Ремонт')
    expect(found?.querySelectorAll('li')).toHaveLength(3)
    expect(found?.querySelectorAll('svg[aria-hidden="true"]')).toHaveLength(2)
  })

  it('без пути и в окне сайта их нет', () => {
    expect(nav([splitHero('hero', 'Фото')])).toBeNull()
    expect(nav([splitHero('hero', 'Фото')], { crumbs, nested: true })).toBeNull()
  })

  it('над колонкой текста по центру стоят по центру вместе с ней', () => {
    const column = (blocks: unknown[]) => nav(blocks, { crumbs })?.getAttribute('data-column')
    expect(column([text()])).toBe('center')
    expect(column([text('center'), splitHero('hero', 'Фото')])).toBe('center')
    expect(column([text('start')])).toBeNull()
    expect(column([text(), splitHero('hero', 'Фото')])).toBeNull()
  })
})
