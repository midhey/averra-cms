import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { type HeaderInput, HeaderLayout, SEARCH_FRAME_PATH } from '@averra/schema'
import type { Locator, Page } from '@playwright/test'
import sharp from 'sharp'
import { publishDir, urls } from '../urls'
import { expect, sites, test } from './fixtures'
import { savePage } from './records-site'
import { serveRelease } from './release-server'
import { shot } from './shots'

// Поиск по сайту: владелец включает его переключателем в «Шапке и подвале», на собранном сайте
// лупа ведёт на /search, и поиск работает без JavaScript. Отдельно — лупа во всех раскладках шапки:
// на 390 и 360 px строка не переносится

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

test('лупа во всех раскладках шапки: на 1440, 390 и 360 px строка не переносится', async ({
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

test('включить поиск переключателем, опубликовать — на сайте он находит без JavaScript', async ({
  page,
  browser,
  demoSite,
}, testInfo) => {
  test.slow()
  const siteId = demoSite.id
  await addPages(siteId)
  await publishHeader(siteId, { menu })

  await page.goto('/header')
  const toggle = page.getByRole('switch', { name: 'Поиск по сайту' })
  await toggle.check()
  const section = toggle.locator('xpath=ancestor::section[1]')
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(toggle).toBeVisible()
  expect(await noHorizontalScroll(page)).toBe(true)
  await shot(section, testInfo.outputPath('admin-switch-390.png'))
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.getByRole('button', { name: 'Опубликовать', exact: true }).click()
  await expect(page.getByText(/Шапка опубликована/)).toBeVisible()
  await shot(page, testInfo.outputPath('admin-preview-1440.png'))

  const release = join(publishDir, siteId, 'current')
  // Сборки идут по очереди, и в папке ещё может лежать релиз прошлого теста (там тоже был поиск,
  // но с кнопкой): ждём сборку именно этой шапки
  const built = async () => {
    const [home, frame] = await Promise.all(
      ['index.html', join(SEARCH_FRAME_PATH, 'index.html')].map((file) =>
        readFile(join(release, file), 'utf8').catch(() => ''),
      ),
    )
    return (
      Boolean(frame) &&
      Boolean(home?.includes('href="/search"')) &&
      !home?.includes('Вызвать замерщика')
    )
  }
  await expect.poll(built, { timeout: 120_000 }).toBe(true)
  const site = await serveRelease(release)
  const context = await browser.newContext({
    locale: 'ru-RU',
    javaScriptEnabled: false,
    viewport: { width: 390, height: 844 },
  })
  try {
    const visitor = await context.newPage()
    await visitor.goto(site.url)
    await magnifier(visitor).click()
    await expect(visitor).toHaveURL(`${site.url}/search`)
    await expect(magnifier(visitor)).toHaveAttribute('aria-current', 'page')
    await visitor.getByRole('searchbox', { name: 'Что найти' }).fill('ванная')
    await visitor.getByRole('button', { name: 'Найти' }).click()
    await expect(visitor.getByRole('heading', { level: 2 })).toHaveText(
      /По запросу «ванная» нашлось \d+/,
    )
    await expect(visitor.getByRole('link', { name: /О студии/ }).last()).toBeVisible()
    await shot(visitor, testInfo.outputPath('results-390.png'), { fullPage: true })

    await visitor.getByRole('searchbox', { name: 'Что найти' }).fill('бассейн')
    await visitor.getByRole('button', { name: 'Найти' }).click()
    await expect(visitor.getByRole('heading', { level: 2 })).toHaveText(
      'По запросу «бассейн» ничего не нашлось',
    )
  } finally {
    await context.close()
    site.close()
  }
})
