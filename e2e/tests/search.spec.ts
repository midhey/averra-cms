import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  type HeaderInput,
  HeaderLayout,
  SEARCH_FRAME_PATH,
  SEARCH_INDEX_FILE,
} from '@averra/schema'
import type { Locator, Page } from '@playwright/test'
import sharp from 'sharp'
import { publishDir, urls } from '../urls'
import { expect, sites, test } from './fixtures'
import { addRecord, addServicesAndPortfolio, savePage } from './records-site'
import { serveRelease } from './release-server'
import { shot } from './shots'

// Поиск по сайту: владелец включает его переключателем в «Шапке и подвале», на собранном сайте
// лупа ведёт на /search, и поиск работает без JavaScript. Отдельно — лупа во всех раскладках шапки:
// на 390 и 360 px строка не переносится. Выключенный поиск — обычная 404 по /search

const menu: NonNullable<HeaderInput['menu']> = [
  { label: 'Услуги', page: 'uslugi' },
  { label: 'Портфолио', page: 'portfolio' },
  { label: 'О студии', page: 'o-studii' },
  { label: 'Контакты', page: 'kontakty' },
]

async function addPages(siteId: string) {
  for (const [slug, title, text] of [
    ['uslugi', 'Услуги', 'Ремонт ванной комнаты и квартир под ключ'],
    ['portfolio', 'Портфолио', 'Ванная в сером камне и санузел в новостройке'],
    ['o-studii', 'О студии', 'Отдельно плиточники для ванных, отдельно электрики'],
    ['kontakty', 'Контакты', 'Приезжаем на замер по городу'],
  ] as const) {
    const created = await sites[':siteId'].pages.$post({ param: { siteId }, json: { slug, title } })
    expect(created.status, `страница ${slug}`).toBe(201)
    await savePage(siteId, slug, title, [
      { id: 'hero', type: 'hero', props: { variant: 'centered', title, subtitle: text } },
    ])
  }
}

/** Страница, что начинается с «Первого экрана» на фото: над ней шапка прозрачная */
async function addPhotoPage(siteId: string) {
  const data = await sharp({
    create: { width: 1600, height: 900, channels: 3, background: '#3d4a44' },
  })
    .jpeg()
    .toBuffer()
  const uploaded = await sites[':siteId'].media.$post({
    param: { siteId },
    form: { file: new File([new Uint8Array(data)], 'foto.jpg', { type: 'image/jpeg' }) },
  })
  if (uploaded.status !== 201) throw new Error(`Фото: ${uploaded.status}`)
  const image = { mediaId: (await uploaded.json()).id, alt: 'Кухня' }
  const title = 'Кухни, в которых хочется готовить'
  const created = await sites[':siteId'].pages.$post({
    param: { siteId },
    json: { slug: 'foto', title },
  })
  expect(created.status).toBe(201)
  await savePage(siteId, 'foto', title, [
    { id: 'top', type: 'hero', props: { variant: 'cover', title, image } },
    { id: 'about', type: 'text', props: { body: 'О нас. '.repeat(400) } },
  ])
}

/** Шапка сразу на сайте */
async function publishHeader(siteId: string, header: HeaderInput) {
  const api = sites[':siteId'].header
  const saved = await api.$put({ param: { siteId }, json: header })
  expect(saved.status, await saved.text()).toBe(200)
  expect((await api.publish.$post({ param: { siteId } })).status).toBe(200)
}

const siteHeader = (page: Page) => page.locator('header[data-site-header]')
const magnifier = (page: Page) =>
  siteHeader(page).getByRole('link', { name: 'Поиск по сайту', exact: true })

const noHorizontalScroll = async (page: Page) =>
  (await page.evaluate(
    'document.documentElement.scrollWidth - document.documentElement.clientWidth',
  )) === 0

/** Лупа 44×44, названные части стоят с ней в одну строку, не накладываясь и не вылезая из окна */
async function expectOneRow(page: Page, parts: Record<string, Locator>, where: string) {
  const search = await magnifier(page).boundingBox()
  if (!search) throw new Error(`нет лупы: ${where}`)
  expect([search.width, search.height], `размер лупы: ${where}`).toEqual([44, 44])
  const width = page.viewportSize()?.width ?? 0
  const boxes = [{ name: 'лупа', ...search }]
  for (const [name, part] of Object.entries(parts)) {
    const box = await part.boundingBox()
    if (!box) throw new Error(`нет части «${name}»: ${where}`)
    const center = box.y + box.height / 2
    expect(center, `«${name}» в строке лупы: ${where}`).toBeGreaterThan(search.y - 4)
    expect(center, `«${name}» в строке лупы: ${where}`).toBeLessThan(search.y + search.height + 4)
    boxes.push({ name, ...box })
  }
  for (const [index, a] of boxes.entries()) {
    expect(a.x, `«${a.name}» в окне слева: ${where}`).toBeGreaterThanOrEqual(0)
    expect(a.x + a.width, `«${a.name}» в окне справа: ${where}`).toBeLessThanOrEqual(width)
    for (const b of boxes.slice(index + 1)) {
      const apart = a.x + a.width <= b.x + 0.5 || b.x + b.width <= a.x + 0.5
      expect(apart, `«${a.name}» и «${b.name}» не накладываются: ${where}`).toBe(true)
    }
  }
  expect(await noHorizontalScroll(page), `без горизонтальной прокрутки: ${where}`).toBe(true)
}

test('лупа во всех раскладках шапки: от телефона до 1440 px строка не переносится', async ({
  page,
  demoSite,
}, testInfo) => {
  test.slow()
  const siteId = demoSite.id
  await addPages(siteId)
  const settings = await sites[':siteId'].settings.$patch({
    param: { siteId },
    json: {
      name: 'Ремонтная студия',
      cabinet: { enabled: true, headerLink: true },
      organization: { name: 'Ремонтная студия', phone: '+7 (342) 000-00-00' },
    },
  })
  expect(settings.status, await settings.text()).toBe(200)

  const button = { label: 'Вызвать замерщика', mobileLabel: 'Замер', page: 'kontakty' }
  const variants: [string, HeaderInput][] = [
    ...HeaderLayout.options.map((layout): [string, HeaderInput] => [
      layout,
      { layout, menu, button, phone: true, search: true },
    ]),
    ['button-in-row', { menu, button, phone: true, search: true, look: { mobileButton: 'row' } }],
    // Без подписи для телефона: длинный текст кнопки переносится по словам
    [
      'long-button-in-row',
      {
        menu,
        button: { ...button, mobileLabel: '' },
        phone: true,
        search: true,
        look: { mobileButton: 'row' },
      },
    ],
  ]
  for (const [name, header] of variants) {
    await publishHeader(siteId, header)
    for (const width of [1440, 390, 360]) {
      const where = `${name}-${width}`
      await page.setViewportSize({ width, height: 800 })
      await page.goto(`${urls.renderer}/`)
      const row = siteHeader(page)
      const desktop = width >= 1024
      const parts: Record<string, Locator> = {
        название: row.locator('a[href="/"]').first(),
        кабинет: row.getByRole('link', { name: 'Кабинет' }),
      }
      if (!desktop && name !== 'minimal') parts.меню = row.locator('summary')
      if (desktop || header.look?.mobileButton === 'row') {
        const short = !desktop && name !== 'long-button-in-row'
        parts.кнопка = row.getByRole('link', { name: short ? button.mobileLabel : button.label })
      }
      await expectOneRow(page, parts, where)
      await shot(row, testInfo.outputPath(`${where}.png`))
    }
  }

  // Между телефоном и 48rem с длинным названием кнопка в строке не сжимается в столбик по букве
  const named = await sites[':siteId'].settings.$patch({
    param: { siteId },
    json: { name: 'Студия ремонта и дизайна Ивановой' },
  })
  expect(named.status).toBe(200)
  await publishHeader(siteId, {
    menu,
    button,
    phone: true,
    search: true,
    look: { mobileButton: 'row' },
  })
  for (const width of [640, 720, 767, 768, 769, 1023]) {
    const where = `long-name-in-row-${width}`
    await page.setViewportSize({ width, height: 800 })
    await page.goto(`${urls.renderer}/`)
    const row = siteHeader(page)
    const link = row.getByRole('link', { name: button.mobileLabel })
    await expectOneRow(page, { кнопка: link, меню: row.locator('summary') }, where)
    expect((await link.boundingBox())?.height, `кнопка в одну строку: ${where}`).toBeLessThan(50)
    const menuBox = await row.locator('summary').boundingBox()
    const right = width - (menuBox?.x ?? 0) - (menuBox?.width ?? 0)
    expect(right, `поле справа от «Меню»: ${where}`).toBeGreaterThanOrEqual(15.5)
    await shot(row, testInfo.outputPath(`${where}.png`))
  }

  // Липкая, собранная и прозрачная: на фото первого экрана и после прокрутки лупа на месте
  await addPhotoPage(siteId)
  await publishHeader(siteId, { menu, button, search: true, condense: true, overlay: true })
  for (const width of [1440, 390, 360]) {
    await page.setViewportSize({ width, height: 600 })
    await page.goto(`${urls.renderer}/foto/`)
    const header = siteHeader(page)
    await expect(header).toHaveAttribute('data-overlay', '')
    await expectOneRow(page, { название: header.locator('a[href="/"]').first() }, `фото-${width}`)
    await shot(page, testInfo.outputPath(`overlay-${width}.png`))
    await page.evaluate('window.scrollTo(0, 900)')
    await expect(header).toHaveAttribute('data-condensed', '')
    await expect(magnifier(page)).toBeInViewport()
    // Шапка въезжает и проявляет фон переходом: меряем и снимаем, когда он закончился
    await header.evaluate(async (el) => {
      await Promise.allSettled(
        el
          .getAnimations({ subtree: true })
          .map((animation: { finished: Promise<unknown> }) => animation.finished),
      )
    })
    await expectOneRow(page, { название: header.locator('a[href="/"]').first() }, `ниже-${width}`)
    await shot(page, testInfo.outputPath(`condensed-${width}.png`))
  }
})

type Scene = 'vannaya' | 'kuhnya' | 'sanuzel' | 'kvartira'

/** Картинка вместо фото: плитка, пол и предмет комнаты — на снимках выдачи видно, чьё фото где */
async function addPhoto(siteId: string, scene: Scene, alt: string) {
  const [wall, floor, thing] = {
    vannaya: ['#9aa7a6', '#6f6a63', '<rect x="260" y="470" width="680" height="220" rx="110"/>'],
    sanuzel: ['#c7cfd0', '#8b7d6b', '<circle cx="600" cy="520" r="170"/>'],
    kuhnya: ['#d9d2c3', '#7a5c43', '<rect x="180" y="430" width="840" height="260" rx="12"/>'],
    kvartira: ['#dfe3dc', '#a5835f', '<rect x="300" y="380" width="600" height="310" rx="40"/>'],
  }[scene]
  const tiles = Array.from({ length: 11 }, (_, i) => `M${i * 120} 0V650`)
    .concat(Array.from({ length: 6 }, (_, i) => `M0 ${i * 120}H1200`))
    .join('')
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="900">
<rect width="1200" height="900" fill="${wall}"/><path d="${tiles}" stroke="#fff" stroke-width="5" opacity="0.6"/>
<rect y="650" width="1200" height="250" fill="${floor}"/><g fill="#f4f2ee">${thing}</g></svg>`
  const data = await sharp(Buffer.from(svg)).jpeg().toBuffer()
  const uploaded = await sites[':siteId'].media.$post({
    param: { siteId },
    form: {
      file: new File([new Uint8Array(data)], `${scene}.jpg`, { type: 'image/jpeg' }),
    },
  })
  if (uploaded.status !== 201) throw new Error(`Фото: ${uploaded.status}`)
  return { mediaId: (await uploaded.json()).id, alt }
}

/** В наборе «Портфолио» краткого текста нет: владелец добавил его, как на макете выдачи */
async function addShortToPortfolio(siteId: string) {
  const type = sites[':siteId']['record-types'][':key']
  const param = { siteId, key: 'portfolio' }
  const current = await type.$get({ param })
  if (current.status !== 200) throw new Error(`Тип «Портфолио»: ${current.status}`)
  const { title, accusative, section, ownPages, fields } = await current.json()
  const short = { type: 'textarea' as const, name: 'short', label: 'Коротко', inCard: true }
  const saved = await type.$put({
    param,
    json: {
      title,
      accusative,
      section: section?.slug ?? null,
      ownPages,
      fields: [...fields, short],
    },
  })
  expect(saved.status, await saved.text()).toBe(200)
}

/** Сайт с макета: услуги, портфолио, «О студии», контакты и закрытая от поисковиков «Спасибо» */
async function addStudio(siteId: string) {
  await addServicesAndPortfolio(siteId)
  await addShortToPortfolio(siteId)
  const bath = await addRecord(siteId, 'uslugi', 'vannaya', 'Ремонт ванной комнаты', {
    photo: await addPhoto(siteId, 'vannaya', 'Ванная'),
    price: 'От 180 000 ₽',
    short: 'Плитка, сантехника и гидроизоляция за три недели.',
  })
  const flat = await addRecord(siteId, 'uslugi', 'kvartira', 'Ремонт квартир под ключ', {
    photo: await addPhoto(siteId, 'kvartira', 'Квартира'),
    short: 'Берём на себя всё, и кухню, и ванную: от демонтажа до расстановки мебели.',
  })
  await addRecord(siteId, 'portfolio', 'seryy-kamen', 'Ванная в сером камне', {
    photos: [{ image: await addPhoto(siteId, 'vannaya', 'Ванная в камне') }],
    short: 'Керамогранит под камень, душ без поддона и тёплый пол.',
  })
  await addRecord(siteId, 'portfolio', 'novostroyka', 'Санузел в новостройке', {
    photos: [{ image: await addPhoto(siteId, 'sanuzel', 'Санузел') }],
    service: [bath],
    short: 'Раздвинули стену и поставили стиральную машину в нишу.',
  })
  await addRecord(siteId, 'portfolio', 'kuhnya', 'Кухня с островом', {
    photos: [{ image: await addPhoto(siteId, 'kuhnya', 'Кухня') }],
    service: [flat],
    short: 'Убрали перегородку и поставили остров с мойкой.',
  })

  for (const [slug, title, body, noindex] of [
    [
      'o-studii',
      'О студии',
      'У каждой бригады своя работа: отдельно плиточники для ванных, отдельно электрики.',
    ],
    ['kontakty', 'Контакты', 'Приезжаем на замер по городу в день обращения.'],
    ['spasibo', 'Заявка принята', 'Перезвоним и обсудим вашу ванную комнату.', true],
  ] as const) {
    const created = await sites[':siteId'].pages.$post({ param: { siteId }, json: { slug, title } })
    expect(created.status, `страница ${slug}`).toBe(201)
    const page = sites[':siteId'].pages[':slug']
    const param = { siteId, slug }
    const saved = await page.$put({
      param,
      json: {
        title,
        content: {
          blocks: [{ id: 'text', type: 'text', props: { title, body } }],
          ...(noindex && { seo: { noindex } }),
        },
      },
    })
    expect(saved.status, `черновик ${slug}`).toBe(200)
    expect((await page.publish.$post({ param, json: {} })).status, `публикация ${slug}`).toBe(200)
  }
}

/** Тема с макета — «Ремонтная студия» */
async function publishStudioTheme(siteId: string) {
  const theme = sites[':siteId'].theme
  const saved = await theme.$put({
    param: { siteId },
    json: {
      colors: {
        background: '#ffffff',
        surface: '#f2f5f3',
        text: '#17211d',
        muted: '#55625c',
        accent: '#1f6650',
        onAccent: '#ffffff',
        border: '#d5ddd8',
      },
      fonts: { heading: 'golos-text', body: 'golos-text' },
      radius: 'medium',
    },
  })
  expect(saved.status, await saved.text()).toBe(200)
  expect((await theme.publish.$post({ param: { siteId } })).status).toBe(200)
}

test('@smoke поиск: включить переключателем, и собранный сайт находит без JavaScript', async ({
  page,
  browser,
  demoSite,
}, testInfo) => {
  test.setTimeout(420_000)
  const siteId = demoSite.id
  const named = await sites[':siteId'].settings.$patch({
    param: { siteId },
    json: { name: 'Ремонтная студия' },
  })
  expect(named.status).toBe(200)
  await addStudio(siteId)
  await publishStudioTheme(siteId)
  const button = { label: 'Вызвать замерщика', page: 'kontakty' }
  await publishHeader(siteId, { menu, button })

  // Сборки идут по очереди, и в папке ещё может лежать релиз прошлого теста: ждём тот, где уже
  // есть записи этого теста и эта шапка
  const release = join(publishDir, siteId, 'current')
  const read = (file: string) => readFile(join(release, file), 'utf8').catch(() => '')
  const frame = join(SEARCH_FRAME_PATH, 'index.html')
  await expect
    .poll(
      async () =>
        (await read('portfolio/novostroyka/index.html')).includes(button.label) &&
        (await read(frame)) === '',
      { timeout: 180_000 },
    )
    .toBe(true)

  const site = await serveRelease(release)
  const context = await browser.newContext({
    locale: 'ru-RU',
    javaScriptEnabled: false,
    viewport: { width: 1440, height: 900 },
  })
  try {
    const visitor = await context.newPage()
    // Поиск выключен — лупы нет, а /search такая же 404, как любой незнакомый адрес
    const off = await visitor.goto(`${site.url}/search?q=ванная`)
    expect(off?.status()).toBe(404)
    await expect(visitor.getByRole('searchbox')).toHaveCount(0)
    await expect(magnifier(visitor)).toHaveCount(0)

    await page.goto('/header')
    const toggle = page.getByRole('switch', { name: 'Поиск по сайту' })
    await expect(toggle).not.toBeChecked()
    await toggle.check()
    const section = toggle.locator('xpath=ancestor::section[1]')
    await page.setViewportSize({ width: 390, height: 844 })
    await expect(toggle).toBeVisible()
    expect(await noHorizontalScroll(page)).toBe(true)
    await shot(section, testInfo.outputPath('admin-switch-390.png'))
    await page.setViewportSize({ width: 1440, height: 900 })
    await shot(section, testInfo.outputPath('admin-switch-1440.png'))
    await shot(page, testInfo.outputPath('admin-preview-1440.png'))
    await page.getByRole('button', { name: 'Опубликовать', exact: true }).click()
    await expect(page.getByText(/Шапка опубликована/)).toBeVisible()
    await expect
      .poll(
        async () =>
          (await read(frame)) !== '' &&
          (await read(SEARCH_INDEX_FILE)).includes('Санузел в новостройке') &&
          (await read('index.html')).includes('href="/search"'),
        { timeout: 180_000 },
      )
      .toBe(true)

    await visitor.goto(site.url)
    await magnifier(visitor).click()
    await expect(visitor).toHaveURL(`${site.url}/search`)
    await expect(magnifier(visitor)).toHaveAttribute('aria-current', 'page')
    const field = visitor.getByRole('searchbox', { name: 'Что найти' })
    const find = async (query: string) => {
      await field.fill(query)
      await visitor.getByRole('button', { name: 'Найти' }).click()
    }
    const heading = visitor.getByRole('heading', { level: 2 })
    const results = visitor.getByRole('main').locator('li[id] > a')
    const names = results.locator('.name')

    await find('ванная')
    await expect(heading).toHaveText('По запросу «ванная» нашлось 5')
    // Сначала слово в названии, потом в описании, потом только в тексте (связь с услугой). «Заявка принята» закрыта от поисковиков
    await expect(names).toHaveText([
      'Ремонт ванной комнаты',
      'Ванная в сером камне',
      'Ремонт квартир под ключ',
      'О студии',
      'Санузел в новостройке',
    ])
    // Другая форма слова находится и подсвечивается целиком
    await expect(results.filter({ hasText: 'О студии' }).locator('mark')).toHaveText('ванных')
    await expect(results.first().locator('mark')).toHaveText('ванной')
    await expect(results.first().locator('img')).toBeVisible()
    const chips = visitor.getByRole('navigation', { name: 'Где искать' })
    await expect(chips.getByRole('link')).toHaveText([
      'Всё 5',
      'Услуги 2',
      'Портфолио 2',
      'Страницы 1',
    ])
    for (const width of [1440, 390]) {
      await visitor.setViewportSize({ width, height: width === 390 ? 844 : 900 })
      expect(await noHorizontalScroll(visitor), `выдача ${width}`).toBe(true)
      await shot(visitor, testInfo.outputPath(`results-${width}.png`), { fullPage: true })
      await shot(siteHeader(visitor), testInfo.outputPath(`header-${width}.png`))
    }

    await chips.getByRole('link', { name: 'Портфолио 2' }).click()
    await expect(names).toHaveText(['Ванная в сером камне', 'Санузел в новостройке'])
    await expect(chips.getByRole('link', { name: 'Портфолио 2' })).toHaveAttribute(
      'aria-current',
      'true',
    )
    // Счётчики и заголовок — по всему запросу, а не по выбранному виду
    await expect(chips.getByRole('link', { name: 'Всё 5' })).toBeVisible()
    await expect(heading).toHaveText('По запросу «ванная» нашлось 5')
    for (const width of [390, 1440]) {
      await visitor.setViewportSize({ width, height: width === 390 ? 844 : 900 })
      await shot(visitor, testInfo.outputPath(`filter-${width}.png`), { fullPage: true })
    }

    await find('бассейн')
    await expect(heading).toHaveText('По запросу «бассейн» ничего не нашлось')
    const sections = visitor.getByRole('navigation', { name: 'Разделы' }).getByRole('link')
    await expect(sections).toHaveText(['Услуги', 'Портфолио', 'О студии', 'Контакты'])
    for (const width of [1440, 390]) {
      await visitor.setViewportSize({ width, height: width === 390 ? 844 : 900 })
      expect(await noHorizontalScroll(visitor), `пусто ${width}`).toBe(true)
      await shot(visitor, testInfo.outputPath(`empty-${width}.png`), { fullPage: true })
    }
    await sections.filter({ hasText: 'О студии' }).click()
    await expect(visitor).toHaveURL(`${site.url}/o-studii/`)
  } finally {
    await context.close()
    site.close()
  }
})
