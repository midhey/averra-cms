import { describe, expect, it } from 'vitest'
import { defaultNotFoundContent, PageContent } from './page'
import { ROBOTS_RULES_MAX, RobotsRules } from './search-markup'
import {
  applyTitleTemplate,
  findRedirect,
  Ga4Id,
  MetrikaId,
  newSiteSettings,
  normalizeRedirectPath,
  Organization,
  Redirects,
  readSiteSettings,
  redirectLocation,
  redirectsTo,
  redirectTableIssues,
  SITE_ROOT_FILES,
  SiteSettingsPatch,
  SiteUrl,
  settingsMediaIds,
  TitleTemplate,
  VerificationCode,
} from './site-settings'

const mediaId = '11111111-1111-4111-8111-111111111111'

const issuesOf = (result: { error?: { issues: { path: PropertyKey[]; message: string }[] } }) =>
  (result.error?.issues ?? []).map((issue) => ({
    path: issue.path.join('.'),
    message: issue.message,
  }))

describe('настройки по умолчанию', () => {
  it('пустые настройки из базы — открытый сайт без аналитики и редиректов', () => {
    const settings = readSiteSettings({})
    expect(settings).toMatchObject({
      titleTemplate: '',
      description: '',
      language: 'ru',
      url: '',
      ogImage: null,
      icon: null,
      hideFromSearch: false,
      verification: { yandex: '', google: '' },
      analytics: { metrika: '', ga4: '' },
      organization: { type: 'Organization', name: '', socials: [] },
      redirects: [],
    })
  })

  it('новый сайт установки скрыт от поисковиков, пока его делают', () => {
    expect(newSiteSettings().hideFromSearch).toBe(true)
  })

  it('лишние ключи из базы (их записала более новая версия) отбрасываются, а не роняют чтение', () => {
    const settings = readSiteSettings({
      description: 'Ремонт',
      future: true,
      analytics: { metrika: '12345678', yandexAds: 'x' },
      organization: { name: 'ООО «Ремонт»', address: { city: 'Тверь', floor: 3 } },
    })
    expect(settings.description).toBe('Ремонт')
    expect(settings.analytics).toEqual({ metrika: '12345678', ga4: '' })
    expect(settings.organization.address).toEqual({
      street: '',
      city: 'Тверь',
      region: '',
      postalCode: '',
    })
    expect(settings).not.toHaveProperty('future')
  })

  it('непонятное значение поля (его записала более новая версия) — значение по умолчанию', () => {
    const invalid: string[] = []
    const stored = {
      description: 'Ремонт',
      language: 'pl',
      analytics: { metrika: 'alert(1)', ga4: 'G-ABCDEF' },
      redirects: [{ from: '/a', to: '/a' }],
    }
    const settings = readSiteSettings(stored, (field) => invalid.push(field))
    expect(settings).toMatchObject({
      description: 'Ремонт',
      language: 'ru',
      // Группа целиком: в скрипт не попадёт ни одно значение из непонятной группы
      analytics: { metrika: '', ga4: '' },
      redirects: [],
    })
    expect(invalid.toSorted()).toEqual(['analytics', 'language', 'redirects'])
    // Переданное не меняется: в базе поле останется для версии, которая его понимает
    expect(stored.language).toBe('pl')
  })

  it('картинки настроек — OG, иконка и логотип', () => {
    const other = '22222222-2222-4222-8222-222222222222'
    const settings = readSiteSettings({
      ogImage: mediaId,
      icon: other,
      organization: { name: 'Ремонт', logo: mediaId },
    })
    expect(settingsMediaIds(settings)).toEqual([mediaId, other, mediaId])
  })
})

describe('SiteSettingsPatch', () => {
  it('принимает часть полей и не подставляет остальные', () => {
    const patch = SiteSettingsPatch.parse({ description: 'Ремонт квартир' })
    expect(patch).toEqual({ description: 'Ремонт квартир' })
  })

  it('не принимает лишние поля: опечатка не пройдёт молча', () => {
    expect(SiteSettingsPatch.safeParse({ descriptoin: 'x' }).success).toBe(false)
  })

  it('группа заменяется целиком: недостающее в ней — по умолчанию', () => {
    expect(SiteSettingsPatch.parse({ analytics: { metrika: '98765432' } })).toEqual({
      analytics: { metrika: '98765432', ga4: '' },
    })
  })

  it('старые настройки получают поисковое имя сайта, обычный путь и пустые дополнительные поля', () => {
    expect(readSiteSettings({})).toMatchObject({
      searchMarkup: { siteName: '', alternateNames: [], breadcrumbs: true, homeLabel: '' },
      localBusiness: { openingHours: {}, priceRange: '', areaServed: '' },
      robotsRules: [],
      learnReferenceSeo: { title: '', description: '' },
    })
    expect(
      SiteSettingsPatch.parse({ searchMarkup: { siteName: ' Школа ', alternateNames: [' ШО '] } }),
    ).toEqual({
      searchMarkup: { siteName: 'Школа', alternateNames: ['ШО'], breadcrumbs: true, homeLabel: '' },
    })
  })

  it('ограничивает SEO справочника и проверяет оба времени в каждом заполненном дне', () => {
    const invalid = SiteSettingsPatch.safeParse({
      localBusiness: { openingHours: { Friday: { opens: '25:00' } } },
      learnReferenceSeo: { title: 'А'.repeat(121), description: 'Б'.repeat(301) },
    })
    expect(issuesOf(invalid).map(({ path }) => path)).toEqual([
      'localBusiness.openingHours.Friday.opens',
      'localBusiness.openingHours.Friday.closes',
      'learnReferenceSeo.title',
      'learnReferenceSeo.description',
    ])
  })
})

describe('правила robots.txt', () => {
  it('пропускает только правила с путями и ограничивает число строк', () => {
    const rules = ['Disallow: /архив/', 'Allow: /архив/публичное/']
    expect(RobotsRules.parse(rules)).toEqual(rules)
    expect(RobotsRules.safeParse(Array(ROBOTS_RULES_MAX + 1).fill(rules[0])).success).toBe(false)
  })

  it.each([
    'User-agent: Yandex',
    'Sitemap: https://other.example/sitemap.xml',
    'Disallow: ',
    'Disallow: //other.example/',
    'Disallow: /archive/\nUser-agent: *',
    'Disallow: /archive/ # комментарий',
    'Allow: /api/',
    'Allow: /%61pi/public/',
  ])('отклоняет недопустимую директиву %s', (rule) => {
    expect(RobotsRules.safeParse([rule]).success).toBe(false)
  })
})

describe('шаблон заголовка', () => {
  it.each(['', '%s — Ремонт', 'Ремонт | %s'])('принимает «%s»', (template) => {
    expect(TitleTemplate.safeParse(template).success).toBe(true)
  })

  it.each(['Ремонт', '%s — %s'])('отклоняет «%s»: %s должен быть ровно один', (template) => {
    expect(TitleTemplate.safeParse(template).error?.issues[0]?.message).toMatch(/ровно один раз/)
  })

  it('подставляет заголовок страницы, а пустой шаблон оставляет его как есть', () => {
    expect(applyTitleTemplate('%s — Ремонт', 'Цены')).toBe('Цены — Ремонт')
    expect(applyTitleTemplate('', 'Цены')).toBe('Цены')
  })

  it('заголовок со знаком доллара подставляется как есть: $& и $` — не шаблоны замены', () => {
    const template = '%s — Ремонт у Ивана'
    expect(applyTitleTemplate(template, 'Курс $& доллара')).toBe('Курс $& доллара — Ремонт у Ивана')
    expect(applyTitleTemplate(template, "Тариф $' B")).toBe("Тариф $' B — Ремонт у Ивана")
    expect(applyTitleTemplate(template, 'Цена $$ и $`')).toBe('Цена $$ и $` — Ремонт у Ивана')
  })
})

describe('адрес сайта', () => {
  it('хранится одним видом: https, домен строчными, без косой черты', () => {
    expect(SiteUrl.parse('https://Example.RU/')).toBe('https://example.ru')
    expect(SiteUrl.parse('  ')).toBe('')
  })

  it.each([
    'http://example.ru',
    'https://example.ru/catalog',
    'https://example.ru/?a=1',
    'https://user:pass@example.ru',
    'https://example.ru:8443',
    'https://localhost',
    'example.ru',
  ])('отклоняет %s', (url) => {
    expect(SiteUrl.safeParse(url).error?.issues[0]?.message).toMatch(/https:\/\/ и домен/)
  })
})

describe('коды и счётчики', () => {
  it('код подтверждения вынимается из вставленного мета-тега', () => {
    expect(
      VerificationCode.parse('<meta name="yandex-verification" content="0a1b2c3d4e5f6a7b" />'),
    ).toBe('0a1b2c3d4e5f6a7b')
    expect(VerificationCode.parse(' abc_DEF-123 ')).toBe('abc_DEF-123')
  })

  it('код с кавычками и скобками не пройдёт: он уходит в атрибут', () => {
    expect(VerificationCode.safeParse('abc"><script>').success).toBe(false)
    expect(VerificationCode.safeParse('<meta content="a"b">').success).toBe(false)
  })

  it('счётчик Метрики — только цифры, GA4 — G- и латиница', () => {
    expect(MetrikaId.safeParse('98765432').success).toBe(true)
    expect(MetrikaId.safeParse('9876543x').success).toBe(false)
    expect(MetrikaId.safeParse("1);alert('x")).toEqual(expect.objectContaining({ success: false }))
    expect(Ga4Id.parse('g-abc123def4')).toBe('G-ABC123DEF4')
    expect(Ga4Id.safeParse('UA-12345-1').success).toBe(false)
    expect(Ga4Id.safeParse("G-1');alert('").success).toBe(false)
  })
})

describe('организация', () => {
  it('без названия, но с телефоном — ошибка у названия', () => {
    const result = Organization.safeParse({ phone: '+7 900 123-45-67' })
    expect(issuesOf(result)).toEqual([{ path: 'name', message: expect.stringMatching(/название/) }])
  })

  it('проверяет реквизиты и ссылки на соцсети', () => {
    const result = Organization.safeParse({
      name: 'ООО «Ремонт»',
      inn: '123',
      ogrn: '12345',
      socials: ['http://vk.com/remont', 'javascript:alert(1)'],
      address: { postalCode: '1700' },
    })
    expect(issuesOf(result).map((issue) => issue.path)).toEqual([
      'address.postalCode',
      'socials.0',
      'socials.1',
      'inn',
      'ogrn',
    ])
  })

  it('пустая организация — разметки нет, ошибок нет', () => {
    expect(Organization.parse({}).name).toBe('')
  })
})

describe('редиректы', () => {
  const parse = (redirects: { from: string; to: string }[]) => Redirects.safeParse(redirects)

  it('нормализует «откуда»: без косой черты в конце и раскодированным', () => {
    const result = Redirects.parse([
      { from: '/old/', to: '/new' },
      { from: '/%D1%86%D0%B5%D0%BD%D1%8B', to: 'https://example.ru/price?ref=1' },
    ])
    expect(result.map((redirect) => redirect.from)).toEqual(['/old', '/цены'])
  })

  it.each([
    ['не путь', 'old', /с \/ в начале/],
    ['чужой сайт', '//evil.example/x', /с \/ в начале/],
    ['с параметрами', '/old?id=1', /Без \?/],
    ['главная', '/', /С главной/],
    ['служебный путь', '/media/x', /Служебные/],
    ['служебный путь без хвоста', '/api', /Служебные/],
    ['шрифты темы', '/_fonts/golos-text-cyrillic-400-normal-0123456789.woff2', /Служебные/],
  ])('отклоняет «откуда»: %s', (_, from, message) => {
    expect(issuesOf(parse([{ from, to: '/new' }]))[0]?.message).toMatch(message)
  })

  it.each([
    'http://example.ru',
    'javascript:alert(1)',
    'new',
    '//evil.example',
    // Браузер читает \ как /: это ссылки на чужой домен под видом пути
    '/\\evil.example',
    '/\\/evil.example',
    '/a\\b',
    '/a\u0000b',
    'https://example.ru\\@evil.example',
  ])('отклоняет «куда» %j', (to) => {
    expect(issuesOf(parse([{ from: '/old', to }]))[0]?.message).toMatch(/Путь на этом сайте/)
  })

  it('отклоняет «откуда» с обратной косой чертой', () => {
    expect(issuesOf(parse([{ from: '/\\old', to: '/new' }]))[0]?.message).toMatch(/с \/ в начале/)
  })

  it('отклоняет «куда» с повреждённым символом', () => {
    expect(issuesOf(parse([{ from: '/old', to: '/a\uD800' }]))[0]?.message).toMatch(
      /повреждённый символ/,
    )
  })

  it.each(SITE_ROOT_FILES)('служебный файл %s не перенаправить', (from) => {
    expect(issuesOf(parse([{ from, to: '/new' }]))[0]?.message).toMatch(/служебный файл/)
  })

  it('ссылка https на свой же домен — тоже петля, если её узнаёт sameSitePath', () => {
    const redirects = Redirects.parse([
      { from: '/a', to: 'https://Example.ru/b?x=1' },
      { from: '/b', to: '/a' },
      { from: '/c', to: 'https://example.ru/c/' },
      { from: '/d', to: 'https://example.ru' },
      { from: '/e', to: 'https://example.ruby/e' },
    ])
    // Без адреса сайта такие ссылки внешние: схема их пропускает
    expect(redirectTableIssues(redirects)).toEqual([])
    // Подставной разбор адреса: настоящий, на URL, — у API (modules/settings/same-site.ts)
    const sameSitePath = (href: string) => {
      const match = /^https:\/\/example\.ru(?=[/?#]|$)(.*)$/i.exec(href)
      if (!match) return undefined
      const rest = match[1] ?? ''
      return rest.startsWith('/') ? rest : `/${rest}`
    }
    expect(redirectTableIssues(redirects, sameSitePath)).toEqual([
      { index: 0, field: 'to', message: 'Петля: цепочка редиректов от /a возвращается на /a' },
      { index: 1, field: 'to', message: 'Петля: цепочка редиректов от /b возвращается на /b' },
      { index: 2, field: 'to', message: 'Редирект ведёт сам на себя' },
    ])
  })

  it('Location: кириллица кодируется, закодированное и ASCII — как есть', () => {
    expect(redirectLocation('/цены?x=1#т')).toBe('/%D1%86%D0%B5%D0%BD%D1%8B?x=1#%D1%82')
    expect(redirectLocation('https://пример.рф/a')).toBe(
      'https://%D0%BF%D1%80%D0%B8%D0%BC%D0%B5%D1%80.%D1%80%D1%84/a',
    )
    expect(redirectLocation('/%D1%86?a=b')).toBe('/%D1%86?a=b')
  })

  it('Location: строка запроса исходного адреса переходит в «куда», если у него своей нет', () => {
    expect(redirectLocation('/new', '?utm_source=x&utm_medium=cpc')).toBe(
      '/new?utm_source=x&utm_medium=cpc',
    )
    expect(redirectLocation('/цены#прайс', '?utm_source=x')).toBe(
      '/%D1%86%D0%B5%D0%BD%D1%8B?utm_source=x#%D0%BF%D1%80%D0%B0%D0%B9%D1%81',
    )
    expect(redirectLocation('https://example.org/a', 'utm_source=x')).toBe(
      'https://example.org/a?utm_source=x',
    )
    // Своя строка запроса у «куда» — главнее; пустая исходная ничего не меняет
    expect(redirectLocation('/ceny?from=old', '?utm_source=x')).toBe('/ceny?from=old')
    expect(redirectLocation('/new', '?')).toBe('/new')
    expect(redirectLocation('/new', '')).toBe('/new')
  })

  it('дубль «откуда» — ошибка у второго, даже если отличается косой чертой', () => {
    expect(
      issuesOf(
        parse([
          { from: '/old', to: '/a' },
          { from: '/old/', to: '/b' },
        ]),
      ),
    ).toEqual([{ path: '1.from', message: 'Этот адрес уже есть в таблице выше' }])
  })

  it('редирект на себя и петли не проходят, цепочка без петли — проходит', () => {
    expect(issuesOf(parse([{ from: '/a', to: '/a/?x=1' }]))[0]?.message).toBe(
      'Редирект ведёт сам на себя',
    )
    const loop = issuesOf(
      parse([
        { from: '/a', to: '/b' },
        { from: '/b', to: '/c' },
        { from: '/c', to: '/a#top' },
      ]),
    )
    expect(loop.map((issue) => issue.path)).toEqual(['0.to', '1.to', '2.to'])
    expect(loop[0]?.message).toMatch(/Петля/)
    expect(
      parse([
        { from: '/a', to: '/b' },
        { from: '/b', to: 'https://example.ru/a' },
      ]).success,
    ).toBe(true)
  })

  it('находит редиректы, которые ведут на путь страницы: путём и ссылкой на свой сайт', () => {
    const redirects = Redirects.parse([
      { from: '/akciya', to: '/sale/?utm_source=mail' },
      { from: '/old', to: 'https://example.ru/sale#top' },
      { from: '/other', to: 'https://other.ru/sale' },
      { from: '/similar', to: '/sale-2024' },
      { from: '/cyr', to: '/скидки' },
    ])
    const sameSite = (href: string) =>
      href.startsWith('https://example.ru/') ? href.slice('https://example.ru'.length) : undefined
    expect(redirectsTo(redirects, '/sale', sameSite).map(({ from }) => from)).toEqual([
      '/akciya',
      '/old',
    ])
    // Без адреса сайта ссылка https считается внешней
    expect(redirectsTo(redirects, '/sale').map(({ from }) => from)).toEqual(['/akciya'])
    expect(redirectsTo(redirects, '/%D1%81%D0%BA%D0%B8%D0%B4%D0%BA%D0%B8')).toHaveLength(1)
  })

  it('регистр латиницы не важен, точное совпадение главнее; кириллица — как записана', () => {
    const redirects = Redirects.parse([
      { from: '/Old-Page', to: '/new' },
      { from: '/promo', to: '/lower' },
      { from: '/PROMO', to: '/upper' },
      { from: '/Цены', to: '/prices' },
    ])
    expect(findRedirect(redirects, '/old-page')).toBe('/new')
    expect(findRedirect(redirects, '/OLD-PAGE/')).toBe('/new')
    expect(findRedirect(redirects, '/PROMO')).toBe('/upper')
    expect(findRedirect(redirects, '/promo')).toBe('/lower')
    // Ни одного точного — первая строка таблицы без учёта регистра
    expect(findRedirect(redirects, '/Promo')).toBe('/lower')
    expect(findRedirect(redirects, '/Цены')).toBe('/prices')
    expect(findRedirect(redirects, '/цены')).toBeUndefined()
  })

  it('совпадение без учёта регистра не уводит в петлю', () => {
    // /sale без регистра совпал бы с /Sale и вёл бы сам на себя
    expect(findRedirect(Redirects.parse([{ from: '/Sale', to: '/sale' }]), '/sale')).toBeUndefined()
    expect(findRedirect(Redirects.parse([{ from: '/Sale', to: '/sale' }]), '/Sale')).toBe('/sale')
    const chain = Redirects.parse([
      { from: '/a', to: '/B' },
      { from: '/b', to: '/a' },
    ])
    // Точное /a → /B работает: дальше браузер придёт на /B, и там петля бы замкнулась — её нет
    expect(findRedirect(chain, '/a')).toBe('/B')
    expect(findRedirect(chain, '/B')).toBeUndefined()
    // Цепочка без петли — как обычно
    const ok = Redirects.parse([
      { from: '/old', to: '/middle' },
      { from: '/middle', to: '/new' },
    ])
    expect(findRedirect(ok, '/OLD')).toBe('/middle')
  })

  it('находит редирект по пути запроса в любом написании', () => {
    const redirects = Redirects.parse([{ from: '/старый', to: '/new' }])
    expect(findRedirect(redirects, '/%D1%81%D1%82%D0%B0%D1%80%D1%8B%D0%B9/')).toBe('/new')
    expect(findRedirect(redirects, '/другой')).toBeUndefined()
    // Не UTF-8 остаётся закодированным, одинокий % — это знак процента
    expect(normalizeRedirectPath('/%e0%a4%A')).toBe('/%E0%A4%25A')
    expect(normalizeRedirectPath('/100%')).toBe('/100%25')
  })

  // Закодированный пробел раскодировался в «/old page», а при следующем чтении та же схема его
  // отклоняла — и вместе с ним всю таблицу (issue #21)
  it('закодированный пробел в «откуда» переживает сохранение и чтение из базы', () => {
    const [saved] = Redirects.parse([{ from: '/old%20page', to: '/new' }])
    expect(saved?.from).toBe('/old%20page')
    const settings = readSiteSettings({ redirects: [saved] })
    expect(settings.redirects).toEqual([{ from: '/old%20page', to: '/new' }])
    // Hono отдаёт путь запроса раскодированным, рендерер — закодированным: оба находят редирект
    expect(findRedirect(settings.redirects, '/old page')).toBe('/new')
    expect(findRedirect(settings.redirects, '/old%20page/')).toBe('/new')
  })

  it('пробел, набранный как есть, кодируется; переводы строки, ? и # — нет', () => {
    expect(Redirects.parse([{ from: '/old page', to: '/new' }])[0]?.from).toBe('/old%20page')
    for (const from of ['/a\nb', '/a?b', '/a#b']) {
      expect(parse([{ from, to: '/new' }]).success, from).toBe(false)
    }
  })

  it('кириллица в «откуда» — закодированная и набранная — хранится одинаково и читается из базы', () => {
    const [encoded, typed] = Redirects.parse([
      { from: '/%D1%81%D1%82%D0%B0%D1%80%D1%8B%D0%B9', to: '/new' },
      { from: '/цены 2024', to: '/ceny' },
    ])
    expect([encoded?.from, typed?.from]).toEqual(['/старый', '/цены%202024'])
    expect(readSiteSettings({ redirects: [encoded, typed] }).redirects).toHaveLength(2)
  })

  it('сохранённое «откуда» при повторной проверке не меняется', () => {
    const inputs = [
      '/old%20page',
      '/old page',
      '/%D1%81%D1%82%D0%B0%D1%80%D1%8B%D0%B9%20%D0%B0%D0%B4%D1%80%D0%B5%D1%81',
      '/a%2520b',
      '/x%2541',
      '/a%2Fb',
      '/a%2fb',
      '/%3Fq',
      '/%23top',
      '/a%5Cb',
      '/a%0Ab',
      '/a%C2%A0b',
      '/%E0%A4%A',
      '/100%',
      '/скидки%21',
    ]
    for (const from of inputs) {
      const once = Redirects.safeParse([{ from, to: '/new' }])
      expect(once.success, from).toBe(true)
      const stored = once.data?.[0]?.from
      expect(Redirects.parse([{ from: stored, to: '/new' }])[0]?.from, from).toBe(stored)
    }
  })

  it('прежняя версия записала «откуда» раскодированным с пробелом — редирект читается и работает', () => {
    const settings = readSiteSettings({ redirects: [{ from: '/old page', to: '/new' }] })
    expect(settings.redirects).toEqual([{ from: '/old%20page', to: '/new' }])
    expect(findRedirect(settings.redirects, '/old%20page')).toBe('/new')
  })

  it('путь запроса от Hono (раскодированный %5C) находит редирект с закодированной \\', () => {
    const redirects = Redirects.parse([{ from: '/a%5Cb', to: '/new' }])
    expect(redirects[0]?.from).toBe('/a%5Cb')
    expect(findRedirect(redirects, '/a\\b')).toBe('/new')
    expect(findRedirect(redirects, '/a%5cb')).toBe('/new')
  })

  it('лишний ключ в строке редиректа (его добавила более новая версия) убирается, строка остаётся', () => {
    const invalid: string[] = []
    const settings = readSiteSettings(
      {
        redirects: [
          { from: '/a', to: '/x', status: 302 },
          { from: '/b', to: '/y' },
        ],
      },
      (field) => invalid.push(field),
    )
    expect(settings.redirects).toEqual([
      { from: '/a', to: '/x' },
      { from: '/b', to: '/y' },
    ])
    expect(invalid).toEqual([])
  })

  it('непонятная строка таблицы в базе пропускается одна, остальные редиректы действуют', () => {
    const invalid: [string, number | undefined][] = []
    const settings = readSiteSettings(
      {
        description: 'Ремонт',
        redirects: [
          { from: '/a', to: '/x' },
          { from: '/api/old', to: '/x' },
          { from: '/b', to: '/y' },
          { from: '/c', to: 'ftp://example.ru' },
          { from: '/b', to: '/z' },
        ],
      },
      (field, row) => invalid.push([field, row]),
    )
    expect(settings.description).toBe('Ремонт')
    expect(settings.redirects).toEqual([
      { from: '/a', to: '/x' },
      { from: '/b', to: '/y' },
    ])
    expect(invalid.toSorted((a, b) => (a[1] ?? 0) - (b[1] ?? 0))).toEqual([
      ['redirects', 1],
      ['redirects', 3],
      ['redirects', 4],
    ])
  })
})

describe('страница', () => {
  it('описание и noindex страницы необязательны', () => {
    expect(PageContent.parse({ blocks: [] })).toEqual({ blocks: [] })
    expect(PageContent.parse({ blocks: [], seo: { noindex: true } }).seo).toEqual({
      noindex: true,
    })
    expect(PageContent.safeParse({ blocks: [], seo: { robots: 'none' } }).success).toBe(false)
  })

  it('стандартная страница 404 проходит схему и скрыта от поисковиков', () => {
    const content = defaultNotFoundContent()
    expect(content.blocks[0]).toMatchObject({
      type: 'hero',
      props: { title: 'Страница не найдена' },
    })
    expect(content.seo?.noindex).toBe(true)
    // Стандартная — с полной шапкой, своя новая — служебная, с короткой
    expect(content.shortHeader).toBeUndefined()
    expect(defaultNotFoundContent({ shortHeader: true }).shortHeader).toBe(true)
  })
})
