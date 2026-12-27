import {
  defaultNotFoundContent,
  type MediaMap,
  ogCardVersion,
  PageContent,
  readSiteSettings,
} from '@averra/schema'
import { defaultTheme } from '@averra/tokens'
import { describe, expect, it } from 'vitest'
import {
  breadcrumbJsonLd,
  canonicalPath,
  documentTitle,
  faqJsonLd,
  headTags,
  needsOgCard,
  organizationJsonLd,
  pageOgCard,
  robotsTxt,
  type SeoPage,
  type SeoSite,
  sitemapXml,
  socialImage,
  webManifest,
  websiteJsonLd,
} from './seo'

// Что опубликованный сайт говорит поисковикам, соцсетям и аналитике — по настройкам «SEO»

const ogId = '11111111-1111-4111-8111-111111111111'
const logoId = '22222222-2222-4222-8222-222222222222'

const variant = (format: 'avif' | 'webp' | 'jpeg' | 'png', width: number, id = ogId) => ({
  format,
  width,
  height: Math.round(width / 2),
  url: `/media/${id}/${width}.${format === 'jpeg' ? 'jpg' : format}`,
})

const media: MediaMap = {
  [ogId]: {
    width: 1920,
    height: 960,
    variants: [480, 960, 1440, 1920].flatMap((width) => [
      variant('avif', width),
      variant('webp', width),
      variant('jpeg', width),
    ]),
  },
  [logoId]: { width: 480, height: 240, variants: [variant('webp', 480, logoId)] },
}

function site(
  settings: Record<string, unknown> = {},
  url: string | null = 'https://remont.example',
  search = false,
) {
  return {
    name: 'Ремонт & Ко',
    url,
    theme: defaultTheme,
    settings: readSiteSettings(settings),
    header: { search },
  } satisfies SeoSite
}

const page = (slug: string, extra: Partial<SeoPage> = {}): SeoPage => ({
  slug,
  title: slug === 'index' ? 'Ремонт квартир — главная' : 'Цены',
  content: { blocks: [] },
  publishedAt: '2026-10-20T12:00:00.000Z',
  ...extra,
})

const head = (s: SeoSite, p: SeoPage) => headTags({ site: s, page: p, media }).join('\n')

const jsonLd = (tag: string | undefined) =>
  JSON.parse(tag?.match(/<script type="application\/ld\+json">(.*)<\/script>/s)?.[1] ?? 'null')

describe('JSON-LD названия сайта', () => {
  it('на главной по умолчанию использует название сайта и язык сайта', () => {
    expect(jsonLd(websiteJsonLd(site({ language: 'en' }), page('index')))).toEqual({
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      name: 'Ремонт & Ко',
      url: 'https://remont.example/',
      inLanguage: 'en',
    })
  })

  it('выводит имя для поиска, альтернативы и ссылку на существующую организацию', () => {
    const s = site({
      searchMarkup: { siteName: 'Ремонт </script>', alternateNames: ['Ремонт и Ко', 'РиК'] },
      organization: { name: 'ООО «Ремонт»' },
    })
    const home = page('index')
    const tag = websiteJsonLd(s, home)
    expect(jsonLd(tag)).toMatchObject({
      name: 'Ремонт </script>',
      alternateName: ['Ремонт и Ко', 'РиК'],
      publisher: { '@id': jsonLd(organizationJsonLd(s, home, media))['@id'] },
    })
    expect(tag?.match(/<\/script>/g)).toHaveLength(1)
    expect(tag).not.toContain('ООО «Ремонт»')
  })

  it('на другой странице, на скрытой главной и без домена разметки нет', () => {
    expect(websiteJsonLd(site(), page('ceny'))).toBeUndefined()
    expect(websiteJsonLd(site({ hideFromSearch: true }), page('index'))).toBeUndefined()
    expect(websiteJsonLd(site({}, null), page('index'))).toBeUndefined()
  })
})

describe('JSON-LD хлебных крошек', () => {
  it('два элемента с абсолютными адресами и заголовком страницы', () => {
    expect(jsonLd(breadcrumbJsonLd(site(), page('ceny')))).toEqual({
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Главная', item: 'https://remont.example/' },
        { '@type': 'ListItem', position: 2, name: 'Цены', item: 'https://remont.example/ceny/' },
      ],
    })
    const s = site({ searchMarkup: { homeLabel: 'Ремонт и Ко' }, titleTemplate: '%s — ремонт' })
    const p = page('ceny', {
      content: { blocks: [], seo: { title: 'Цены в Твери', canonical: '/ceny' } },
    })
    expect(
      jsonLd(breadcrumbJsonLd(s, p)).itemListElement.map((item: { name: string }) => item.name),
    ).toEqual(['Ремонт и Ко', 'Цены'])
  })

  it('у вложенной страницы — с опубликованными разделами по порядку', () => {
    const sections = [
      { slug: 'uslugi', title: 'Услуги' },
      { slug: 'uslugi/remont', title: 'Ремонт' },
      { slug: 'drugoe', title: 'Другое' },
    ]
    const nested = page('uslugi/remont/vannaya', { title: 'Ванная' })
    const items = (list: typeof sections) =>
      jsonLd(breadcrumbJsonLd(site(), nested, list)).itemListElement
    expect(items(sections)).toEqual([
      { '@type': 'ListItem', position: 1, name: 'Главная', item: 'https://remont.example/' },
      { '@type': 'ListItem', position: 2, name: 'Услуги', item: 'https://remont.example/uslugi/' },
      {
        '@type': 'ListItem',
        position: 3,
        name: 'Ремонт',
        item: 'https://remont.example/uslugi/remont/',
      },
      {
        '@type': 'ListItem',
        position: 4,
        name: 'Ванная',
        item: 'https://remont.example/uslugi/remont/vannaya/',
      },
    ])
    // Раздел не опубликован — его в пути нет, остальные на месте
    expect(items(sections.slice(1)).map((item: { name: string }) => item.name)).toEqual([
      'Главная',
      'Ремонт',
      'Ванная',
    ])
  })

  it('вложенный адрес — в canonical, карточке для соцсетей и карте сайта', () => {
    const nested = page('uslugi/remont')
    const html = head(site(), nested)
    expect(html).toContain('<link rel="canonical" href="https://remont.example/uslugi/remont/">')
    expect(html).toContain('content="https://remont.example/og/uslugi/remont.png?v=')
    expect(sitemapXml(site(), [nested])).toContain(
      '<loc>https://remont.example/uslugi/remont/</loc>',
    )
  })

  it('не выводит разметку на главной, вне индекса, без домена и по настройке', () => {
    for (const slug of ['index', '404', 'api', '500'])
      expect(breadcrumbJsonLd(site(), page(slug))).toBeUndefined()
    const prices = page('ceny')
    expect(breadcrumbJsonLd(site({ hideFromSearch: true }), prices)).toBeUndefined()
    expect(breadcrumbJsonLd(site({ searchMarkup: { breadcrumbs: false } }), prices)).toBeUndefined()
    expect(breadcrumbJsonLd(site({}, null), prices)).toBeUndefined()
    for (const seo of [
      { noindex: true },
      { canonical: '/other/' },
      { canonical: 'https://other.example/ceny/' },
    ]) {
      expect(
        breadcrumbJsonLd(site(), page('ceny', { content: { blocks: [], seo } })),
      ).toBeUndefined()
    }
  })
})

describe('<head> страницы', () => {
  it('шаблон заголовка — у всех, кроме главной; спецсимволы экранируются', () => {
    const s = site({ titleTemplate: '%s — Ремонт & Ко' })
    expect(documentTitle(s, page('ceny'))).toBe('Цены — Ремонт & Ко')
    expect(documentTitle(s, page('index'))).toBe('Ремонт квартир — главная')
    expect(head(s, page('ceny'))).toContain('<title>Цены — Ремонт &amp; Ко</title>')
  })

  it('знак доллара в заголовке страницы не ломает шаблон: $& и $$ — как есть', () => {
    const s = site({ titleTemplate: '%s — Ремонт у Ивана' })
    const dollar = page('kurs', { title: 'Курс $& доллара и $$' })
    expect(documentTitle(s, dollar)).toBe('Курс $& доллара и $$ — Ремонт у Ивана')
    expect(head(s, dollar)).toContain('<title>Курс $&amp; доллара и $$ — Ремонт у Ивана</title>')
  })

  it('описание страницы главнее описания сайта; пустого нет вовсе', () => {
    const s = site({ description: 'Ремонт квартир в Твери' })
    expect(head(s, page('ceny'))).toContain(
      '<meta name="description" content="Ремонт квартир в Твери">',
    )
    const own = page('ceny', { content: { blocks: [], seo: { description: 'Цены "под ключ"' } } })
    expect(head(s, own)).toContain('<meta name="description" content="Цены &quot;под ключ&quot;">')
    expect(head(site(), page('ceny'))).not.toContain('name="description"')
  })

  it('canonical и og:url — адрес с косой чертой, как отдаёт сервер', () => {
    const html = head(site(), page('ceny'))
    expect(canonicalPath('index')).toBe('/')
    expect(html).toContain('<link rel="canonical" href="https://remont.example/ceny/">')
    expect(html).toContain('<meta property="og:url" content="https://remont.example/ceny/">')
    expect(head(site(), page('index'))).toContain('href="https://remont.example/"')
  })

  it('без адреса сайта нет canonical, og:url и og:image', () => {
    const html = head(site({ ogImage: ogId }, null), page('ceny'))
    expect(html).not.toContain('canonical')
    expect(html).not.toContain('og:url')
    expect(html).not.toContain('og:image')
  })

  it('Open Graph: язык, название, картинка JPEG около 1200 px абсолютным адресом', () => {
    const html = head(site({ ogImage: ogId, language: 'kk' }), page('ceny'))
    expect(html).toContain('<meta property="og:site_name" content="Ремонт &amp; Ко">')
    expect(html).toContain('<meta property="og:locale" content="kk_KZ">')
    expect(html).toContain(
      `<meta property="og:image" content="https://remont.example/media/${ogId}/1440.jpg">`,
    )
    expect(html).toContain('<meta property="og:image:width" content="1440">')
    expect(html).toContain('<meta name="twitter:card" content="summary_large_image">')
  })

  it('картинка соцсетей без JPEG и PNG — WebP', () => {
    expect(socialImage(media[logoId] ?? { width: 1, height: 1, variants: [] })?.format).toBe('webp')
  })

  it('robots: скрытый сайт — noindex, nofollow; noindex страницы и 404 — noindex без canonical', () => {
    const hidden = head(site({ hideFromSearch: true }), page('ceny'))
    expect(hidden).toContain('<meta name="robots" content="noindex, nofollow">')
    expect(hidden).not.toContain('canonical')
    expect(hidden).not.toContain('og:url')

    // Скрытой странице не нужен ни canonical, ни og:url — даже заданный руками
    const noindex = page('ceny', {
      content: { blocks: [], seo: { noindex: true, canonical: '/uslugi/' } },
    })
    expect(head(site(), noindex)).toContain('<meta name="robots" content="noindex">')
    expect(head(site(), noindex)).not.toContain('canonical')
    expect(head(site(), noindex)).not.toContain('og:url')
    const notFound = page('404', { content: defaultNotFoundContent() })
    expect(head(site(), notFound)).toContain('<meta name="robots" content="noindex">')
    expect(head(site(), notFound)).not.toContain('canonical')
    expect(head(site(), notFound)).not.toContain('og:url')

    expect(head(site(), page('ceny'))).not.toContain('name="robots"')
  })

  it('SEO-заголовок страницы — в title и og:title целиком, без шаблона сайта', () => {
    const s = site({ titleTemplate: '%s — Ремонт & Ко' })
    const own = page('ceny', {
      content: { blocks: [], seo: { title: 'Цены на ремонт квартир в Твери за м²' } },
    })
    const html = head(s, own)
    expect(html).toContain('<title>Цены на ремонт квартир в Твери за м²</title>')
    expect(html).toContain(
      '<meta property="og:title" content="Цены на ремонт квартир в Твери за м²">',
    )
    // Без SEO-заголовка og:title — заголовок страницы: название сайта и так в og:site_name
    expect(head(s, page('ceny'))).toContain('<meta property="og:title" content="Цены">')
  })

  it('свои заголовок, описание и alt картинки для соцсетей — в og, поиску — свои', () => {
    const own = page('ceny', {
      content: {
        blocks: [],
        seo: {
          title: 'Цены на ремонт',
          description: 'Для поиска',
          shareTitle: 'Сколько стоит ремонт? Считаем за минуту',
          shareDescription: 'Для превью в Telegram',
          image: { mediaId: ogId },
          imageAlt: 'Комната после ремонта',
        },
      },
    })
    const html = head(site(), own)
    expect(html).toContain('<title>Цены на ремонт</title>')
    expect(html).toContain('<meta name="description" content="Для поиска">')
    expect(html).toContain(
      '<meta property="og:title" content="Сколько стоит ремонт? Считаем за минуту">',
    )
    expect(html).toContain('<meta property="og:description" content="Для превью в Telegram">')
    expect(html).toContain('<meta property="og:image:alt" content="Комната после ремонта">')
    // Картинка без описания — без og:image:alt, а не с именем файла
    const plain = page('ceny', { content: { blocks: [], seo: { image: { mediaId: ogId } } } })
    expect(head(site(), plain)).not.toContain('og:image:alt')
    // Карточка из заголовка — описание сам заголовок
    expect(head(site(), page('ceny'))).toContain('<meta property="og:image:alt" content="Цены">')
  })

  it('цвет строки браузера — роль темы, по умолчанию фон', () => {
    expect(head(site(), page('ceny'))).toContain(
      `<meta name="theme-color" content="${defaultTheme.colors.background}">`,
    )
    const accent = { ...site(), theme: { ...defaultTheme, browserColor: 'accent' as const } }
    expect(head(accent, page('ceny'))).toContain(
      `<meta name="theme-color" content="${defaultTheme.colors.accent}">`,
    )
  })

  it('картинка страницы главнее картинки сайта', () => {
    const own = page('ceny', { content: { blocks: [], seo: { image: { mediaId: logoId } } } })
    const html = head(site({ ogImage: ogId }), own)
    expect(html).toContain(
      `<meta property="og:image" content="https://remont.example/media/${logoId}/480.webp">`,
    )
    expect(html).not.toContain(ogId)
  })

  it('ни своей картинки, ни картинки сайта — карточка из заголовка с версией в адресе', () => {
    const s = site()
    expect(needsOgCard(s, page('ceny'))).toBe(true)
    const version = ogCardVersion(pageOgCard(s, page('ceny')))
    const html = head(s, page('ceny'))
    expect(html).toContain(
      `<meta property="og:image" content="https://remont.example/og/ceny.png?v=${version}">`,
    )
    expect(html).toContain('<meta property="og:image:width" content="1200">')
    expect(html).toContain('<meta property="og:image:height" content="630">')
    // Заголовок поменяли — адрес другой
    expect(head(s, page('ceny', { title: 'Прайс' }))).not.toContain(version)
    // Карточки нет у 404 и рамок кабинета и поиска, при картинке сайта и без адреса сайта
    expect(needsOgCard(s, page('404', { content: defaultNotFoundContent() }))).toBe(false)
    expect(needsOgCard(s, page('search', { frame: true }))).toBe(false)
    expect(needsOgCard(site({ ogImage: ogId }), page('ceny'))).toBe(false)
    expect(needsOgCard(site({}, null), page('ceny'))).toBe(false)
  })

  it('canonical страницы: путь — на домене сайта, https — как есть, og:url тот же', () => {
    const path = page('akciya-2', { content: { blocks: [], seo: { canonical: '/akciya/' } } })
    expect(head(site(), path)).toContain(
      '<link rel="canonical" href="https://remont.example/akciya/">',
    )
    expect(head(site(), path)).toContain(
      '<meta property="og:url" content="https://remont.example/akciya/">',
    )
    const other = page('ceny', {
      content: { blocks: [], seo: { canonical: 'https://partner.example/ceny?a=1&b=2' } },
    })
    expect(head(site(), other)).toContain(
      '<link rel="canonical" href="https://partner.example/ceny?a=1&amp;b=2">',
    )
    // noindex главнее: у скрытой страницы canonical нет
    const hidden = page('ceny', {
      content: { blocks: [], seo: { canonical: '/a/', noindex: true } },
    })
    expect(head(site(), hidden)).not.toContain('canonical')
  })

  it('коды проверки прав и иконки — только когда заданы', () => {
    const html = head(
      site({ verification: { yandex: '0a1b2c3d4e5f6a7b', google: 'abc_DEF-123' }, icon: ogId }),
      page('index'),
    )
    expect(html).toContain('<meta name="yandex-verification" content="0a1b2c3d4e5f6a7b">')
    expect(html).toContain('<meta name="google-site-verification" content="abc_DEF-123">')
    expect(html).toContain('<link rel="icon" href="/favicon.ico" sizes="16x16 32x32 48x48">')
    expect(html).toContain('<link rel="manifest" href="/manifest.webmanifest">')

    const plain = head(site(), page('index'))
    expect(plain).not.toContain('verification')
    expect(plain).not.toContain('favicon')
    // Без иконки браузер не просит /favicon.ico: его нет в релизе, запрос ушёл бы в API
    expect(plain).toContain('<link rel="icon" href="data:,">')
    expect(html).not.toContain('data:,')
  })
})

describe('JSON-LD организации', () => {
  it('нет названия — нет разметки', () => {
    expect(organizationJsonLd(site(), page('index'), media)).toBeUndefined()
  })

  it('часы работы, диапазон цен и область обслуживания относятся только к местному бизнесу', () => {
    const localBusiness = {
      openingHours: {
        Monday: { opens: '09:00', closes: '17:00' },
        Friday: { opens: '20:00', closes: '02:00' },
      },
      priceRange: '500–1500 ₽',
      areaServed: 'Тверь и область',
    }
    const data = (type: string) =>
      jsonLd(
        organizationJsonLd(
          site({ organization: { name: 'Ремонт', type }, localBusiness }),
          page('index'),
          media,
        ),
      )
    expect(data('LocalBusiness')).toMatchObject({
      ...{ priceRange: localBusiness.priceRange, areaServed: localBusiness.areaServed },
      openingHoursSpecification: [
        {
          '@type': 'OpeningHoursSpecification',
          dayOfWeek: 'https://schema.org/Monday',
          opens: '09:00',
          closes: '17:00',
        },
        {
          '@type': 'OpeningHoursSpecification',
          dayOfWeek: 'https://schema.org/Friday',
          opens: '20:00',
          closes: '02:00',
        },
      ],
    })
    for (const key of ['priceRange', 'areaServed', 'openingHoursSpecification'])
      expect(data('Organization')).not.toHaveProperty(key)
  })

  it('только заполненное, логотип абсолютным адресом, реквизиты', () => {
    const tag = organizationJsonLd(
      site({
        organization: {
          type: 'LocalBusiness',
          name: 'ООО «Ремонт»',
          logo: logoId,
          phone: '+7 900 123-45-67',
          address: { city: 'Тверь' },
          socials: ['https://vk.com/remont'],
          inn: '6950000000',
          ogrn: '1026900000000',
        },
      }),
      page('index'),
      media,
    )
    const json = JSON.parse(
      tag?.replace('<script type="application/ld+json">', '').replace('</script>', '') ?? '',
    )
    expect(json).toEqual({
      '@context': 'https://schema.org',
      '@type': 'LocalBusiness',
      '@id': 'https://remont.example/#organization',
      name: 'ООО «Ремонт»',
      url: 'https://remont.example',
      logo: `https://remont.example/media/${logoId}/480.webp`,
      telephone: '+7 900 123-45-67',
      address: { '@type': 'PostalAddress', addressLocality: 'Тверь' },
      sameAs: ['https://vk.com/remont'],
      taxID: '6950000000',
      identifier: { '@type': 'PropertyValue', propertyID: 'ОГРН', value: '1026900000000' },
    })
  })

  it('SVG-логотип — файлом image.svg', () => {
    const svgId = '33333333-3333-4333-8333-333333333333'
    const svgMedia: MediaMap = {
      [svgId]: {
        width: 120,
        height: 40,
        variants: [{ format: 'svg', width: 120, height: 40, url: `/media/${svgId}/image.svg` }],
      },
    }
    const tag = organizationJsonLd(
      site({ organization: { name: 'ООО «Ремонт»', logo: svgId } }),
      page('index'),
      svgMedia,
    )
    expect(tag).toContain(`"logo":"https://remont.example/media/${svgId}/image.svg"`)
  })

  it('название с </script> не закрывает тег раньше времени', () => {
    const tag = organizationJsonLd(
      site({ organization: { name: 'Ремонт</script><b>' } }),
      page('index'),
      media,
    )
    expect(tag?.match(/<\/script>/g)).toHaveLength(1)
    expect(tag).toContain('\\u003c/script\\u003e')
  })

  describe('с блоком «Контакты»', () => {
    const contacts = (props: Record<string, unknown>) =>
      PageContent.parse({ blocks: [{ id: 'kontakty', type: 'contacts', props }] })
    const parse = (tag: string | undefined) =>
      JSON.parse(
        tag?.replace('<script type="application/ld+json">', '').replace('</script>', '') ?? '',
      )
    const blockProps = {
      phone: '+7 342 000-00-00',
      email: 'info@remont.example',
      address: 'Пермь, Ленина, 50',
      coordinates: '58.0105, 56.2502',
      markup: true,
    }

    it('на странице контактов — та же организация, дополненная данными блока', () => {
      const s = site({ organization: { type: 'LocalBusiness', name: 'Ремонт' } })
      const json = parse(
        organizationJsonLd(s, page('kontakty', { content: contacts(blockProps) }), media),
      )
      expect(json).toEqual({
        '@context': 'https://schema.org',
        '@type': 'LocalBusiness',
        '@id': 'https://remont.example/#organization',
        name: 'Ремонт',
        url: 'https://remont.example',
        telephone: '+7 342 000-00-00',
        email: 'info@remont.example',
        address: { '@type': 'PostalAddress', streetAddress: 'Пермь, Ленина, 50' },
        hasMap: 'https://yandex.ru/maps/?pt=56.2502,58.0105&z=17&l=map',
      })
    })

    it('данные «SEO → Организация» главнее; у организации нет hasMap', () => {
      const s = site({
        organization: { name: 'Ремонт', phone: '+7 900 111-11-11', address: { city: 'Пермь' } },
      })
      const json = parse(
        organizationJsonLd(s, page('kontakty', { content: contacts(blockProps) }), media),
      )
      expect(json.telephone).toBe('+7 900 111-11-11')
      expect(json.email).toBe('info@remont.example')
      expect(json.address).toEqual({ '@type': 'PostalAddress', addressLocality: 'Пермь' })
      expect(json.hasMap).toBeUndefined()
    })

    it('адрес-заглушка из примера блока в разметку не идёт', () => {
      const s = site({ organization: { type: 'LocalBusiness', name: 'Ремонт' } })
      const { coordinates: _, ...withoutPoint } = blockProps
      const placeholder = { ...withoutPoint, address: '[Город, улица, дом, офис]' }
      const json = parse(
        organizationJsonLd(s, page('kontakty', { content: contacts(placeholder) }), media),
      )
      expect(json.address).toBeUndefined()
      expect(json.hasMap).toBeUndefined()
      expect(json.telephone).toBe('+7 342 000-00-00')
    })

    it('без флажка, без названия, вне индекса — разметки на странице нет', () => {
      const s = site({ organization: { name: 'Ремонт' } })
      const off = contacts({ ...blockProps, markup: false })
      expect(organizationJsonLd(s, page('kontakty', { content: off }), media)).toBeUndefined()
      const on = contacts(blockProps)
      expect(organizationJsonLd(site(), page('kontakty', { content: on }), media)).toBeUndefined()
      const hidden = site({ organization: { name: 'Ремонт' }, hideFromSearch: true })
      expect(organizationJsonLd(hidden, page('kontakty', { content: on }), media)).toBeUndefined()
      expect(organizationJsonLd(s, page('kontakty'), media)).toBeUndefined()
    })
  })
})

describe('robots.txt и sitemap.xml', () => {
  it('открытый сайт: закрыт только /api/, Яндексу — Clean-param, ссылка на sitemap', () => {
    expect(robotsTxt(site())).toBe(
      [
        'User-agent: *',
        'Disallow: /api/',
        '',
        'User-agent: Yandex',
        'Disallow: /api/',
        'Clean-param: sent',
        '',
        'Sitemap: https://remont.example/sitemap.xml',
        '',
      ].join('\n'),
    )
    expect(robotsTxt(site({}, null))).not.toContain('Sitemap')
  })

  it('скрытый сайт закрыт целиком и без sitemap', () => {
    expect(robotsTxt(site({ hideFromSearch: true, robotsRules: ['Allow: /'] }))).toBe(
      'User-agent: *\nDisallow: /\n',
    )
    expect(sitemapXml(site({ hideFromSearch: true }), [page('index')])).not.toContain('<url>')
  })

  it('правила сайта применяются и к Яндексу, и к остальным роботам', () => {
    const robotsRules = ['Disallow: /archive/', 'Allow: /archive/public/']
    const rules = ['Disallow: /api/', ...robotsRules].join('\n')
    expect(robotsTxt(site({ robotsRules }, null))).toBe(
      `User-agent: *\n${rules}\n\nUser-agent: Yandex\n${rules}\nClean-param: sent\n`,
    )
  })

  it('sitemap — главная первой, без noindex и 404, с датой публикации', () => {
    const windowSettings = {
      title: 'Запись',
      width: 'medium',
      surface: 'background',
      closeOnBackdrop: true,
    } as const
    const xml = sitemapXml(site(), [
      page('ceny'),
      page('index'),
      page('404'),
      page('skryta', { content: { blocks: [], seo: { noindex: true } } }),
      // canonical на другую страницу — в карте только канонические адреса
      page('kopiya', { content: { blocks: [], seo: { canonical: '/ceny/' } } }),
      page('svoya', {
        content: { blocks: [], seo: { canonical: 'https://remont.example/svoya/' } },
      }),
      // Служебные адреса из старой базы: /api/ закрыт в robots.txt, /500/ на сервере нет
      page('api'),
      page('500'),
      // Страница-окно скрыта по умолчанию; снятый флажок (noindex: false) открывает её
      page('zapis', { content: { blocks: [], window: windowSettings } }),
      page('okno-v-poiske', {
        content: { blocks: [], window: windowSettings, seo: { noindex: false } },
      }),
    ])
    expect(xml).toBe(
      [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
        '  <url><loc>https://remont.example/</loc><lastmod>2026-10-20</lastmod></url>',
        '  <url><loc>https://remont.example/ceny/</loc><lastmod>2026-10-20</lastmod></url>',
        '  <url><loc>https://remont.example/svoya/</loc><lastmod>2026-10-20</lastmod></url>',
        '  <url><loc>https://remont.example/okno-v-poiske/</loc><lastmod>2026-10-20</lastmod></url>',
        '</urlset>',
        '',
      ].join('\n'),
    )
  })

  it('старая страница /search в индексе, пока поиск выключен, а страницы внутри неё — всегда', () => {
    const indexed = (search: boolean) => {
      const s = site({}, undefined, search)
      const xml = sitemapXml(s, [page('search'), page('search/arhiv')])
      return ['search', 'search/arhiv'].filter((slug) => {
        const tags = head(s, page(slug))
        const open = tags.includes('rel="canonical"') && !tags.includes('noindex')
        expect(xml.includes(`/${slug}/</loc>`), slug).toBe(open)
        return open
      })
    }
    expect(indexed(false)).toEqual(['search', 'search/arhiv'])
    expect(indexed(true)).toEqual(['search/arhiv'])
  })

  it('без адреса сайта sitemap пустой: относительных адресов в нём не бывает', () => {
    expect(sitemapXml(site({}, null), [page('index')])).not.toContain('<url>')
  })
})

describe('манифест', () => {
  it('название, язык, цвета темы и PNG-иконки', () => {
    expect(JSON.parse(webManifest(site({ language: 'en' })))).toMatchObject({
      name: 'Ремонт & Ко',
      lang: 'en',
      start_url: '/',
      background_color: defaultTheme.colors.background,
      icons: [
        { src: '/icon-192.png', sizes: '192x192' },
        { src: '/icon-512.png', sizes: '512x512' },
      ],
    })
  })
})

describe('JSON-LD вопросов и ответов', () => {
  const faq = (id: string, items: { question: string; answer: string }[]) => ({
    id,
    type: 'faq',
    props: { items },
  })
  const withFaq = (slug = 'ceny', seo?: { noindex: boolean }) =>
    page(slug, {
      content: PageContent.parse({
        blocks: [
          faq('faq-1', [
            { question: 'Сколько стоит замер?', answer: 'Бесплатно.\n\nВ удобное время.' },
          ]),
          { id: 'cta', type: 'cta', props: { title: 'Ну?', button: { label: 'Да', href: '#a' } } },
          faq('faq-2', [{ question: 'Есть гарантия?', answer: 'Три <года> & больше' }]),
        ],
        ...(seo && { seo }),
      }),
    })
  const parse = (tag: string | undefined) =>
    JSON.parse(
      tag?.replace('<script type="application/ld+json">', '').replace('</script>', '') ?? '',
    )

  it('одна разметка FAQPage на страницу: вопросы всех блоков по порядку', () => {
    const tag = faqJsonLd(site(), withFaq())
    expect(parse(tag)).toEqual({
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: [
        {
          '@type': 'Question',
          name: 'Сколько стоит замер?',
          acceptedAnswer: { '@type': 'Answer', text: 'Бесплатно.\n\nВ удобное время.' },
        },
        {
          '@type': 'Question',
          name: 'Есть гарантия?',
          acceptedAnswer: { '@type': 'Answer', text: 'Три <года> & больше' },
        },
      ],
    })
    // Текст из блока не выходит из тега script
    expect(tag).not.toContain('<года>')
    expect(tag?.match(/<script/g)).toHaveLength(1)
  })

  it('без вопросов, вне индекса и на странице 404 разметки нет', () => {
    expect(faqJsonLd(site(), page('ceny'))).toBeUndefined()
    expect(faqJsonLd(site(), withFaq('ceny', { noindex: true }))).toBeUndefined()
    expect(faqJsonLd(site({ hideFromSearch: true }), withFaq())).toBeUndefined()
    expect(faqJsonLd(site(), withFaq('404'))).toBeUndefined()
  })
})
