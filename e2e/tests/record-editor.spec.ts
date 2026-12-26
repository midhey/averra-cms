import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import sharp from 'sharp'
import { publishDir } from '../urls'
import { editor, expect, sites, test } from './fixtures'
import { addRecord, addServicesAndPortfolio } from './records-site'
import { serveRelease } from './release-server'
import { shot } from './shots'

// Записи в редакторе страниц: шаблон страницы записи с предпросмотром на настоящей записи, список
// записей на обычной странице, пункт меню на запись — и всё это на собранном сайте без JavaScript

/** Фото из двух цветов: пустая заглушка на снимке не отличалась бы от непришедшей картинки */
async function photo(siteId: string, from: string, to: string) {
  const data = await sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient></defs><rect width="1200" height="800" fill="url(#g)"/></svg>`,
    ),
  )
    .png()
    .toBuffer()
  const uploaded = await sites[':siteId'].media.$post({
    param: { siteId },
    form: {
      file: new File([new Uint8Array(data)], `foto-${randomUUID().slice(0, 8)}.png`, {
        type: 'image/png',
      }),
    },
  })
  if (uploaded.status !== 201) throw new Error(`Фото: ${uploaded.status}`)
  return { mediaId: (await uploaded.json()).id, alt: 'Комната после ремонта' }
}

async function fill(siteId: string) {
  await addServicesAndPortfolio(siteId)
  const flat = await addRecord(
    siteId,
    'portfolio',
    'kvartira',
    'Квартира на Комсомольском, 64 м²',
    {
      photos: [{ image: await photo(siteId, '#d8c7b0', '#8a7560') }],
      year: '2026',
    },
  )
  await addRecord(siteId, 'uslugi', 'remont', 'Ремонт квартир под ключ', {
    photo: await photo(siteId, '#c9d6cf', '#6b8579'),
    price: 'от 9 000 ₽ за м²',
    short: 'Берём на себя всё: от демонтажа до мебели.',
    included: [{ text: 'Замер и смета' }, { text: 'Закупка и доставка материалов' }],
    works: [flat],
  })
  await addRecord(siteId, 'uslugi', 'dizayn', 'Дизайн-проект интерьера', {
    photo: await photo(siteId, '#ccd2e0', '#5d6b8c'),
    price: 'от 2 500 ₽ за м²',
    short: 'Планировка, визуализация и рабочие чертежи.',
  })
  await addRecord(siteId, 'uslugi', 'priemka', 'Приёмка квартиры в новостройке', {
    photo: await photo(siteId, '#e2cfc4', '#a0705a'),
    price: '6 000 ₽',
    short: 'Проверим всё до подписания акта.',
  })
}

const noOverflow = async (page: Page) =>
  expect(await page.evaluate('document.documentElement.scrollWidth - innerWidth')).toBeLessThan(1)

test('@smoke шаблон записи, список на главной и пункт меню — от редактора до сайта', async ({
  page,
  browser,
  demoSite,
}, testInfo) => {
  test.setTimeout(240_000)
  const siteId = demoSite.id
  await fill(siteId)
  await page.setViewportSize({ width: 1440, height: 1000 })
  const ed = editor(page)

  await test.step('шаблон открывается из типа и показан на записи, которую можно сменить', async () => {
    await page.goto('/record-types/uslugi')
    await page.getByRole('link', { name: 'Открыть шаблон в редакторе' }).click()
    await expect(
      page.getByRole('heading', { level: 1, name: 'Шаблон записи: Услуги' }),
    ).toBeVisible()
    await expect(ed.pageTitle).toHaveCount(0)
    const title = ed.preview.getByRole('heading', { level: 1 })
    await expect(title).toHaveText('Ремонт квартир под ключ')
    await expect(ed.preview.getByRole('link', { name: 'Всё портфолио' })).toBeVisible()
    await shot(page, testInfo.outputPath('template-1440.png'))
    const record = page.getByRole('combobox', { name: 'Запись в предпросмотре' })
    await record.selectOption({ label: 'Дизайн-проект интерьера' })
    await expect(title).toHaveText('Дизайн-проект интерьера')
    // Работ у этой услуги нет — на сайте не будет и заголовка списка
    await expect(ed.preview.getByRole('heading', { name: 'Примеры таких работ' })).toHaveCount(0)
    await record.selectOption({ label: 'Ремонт квартир под ключ' })
    await expect(ed.status).toHaveText('Опубликовано')
  })

  await test.step('свой заголовок поля сразу виден, публикация шаблона', async () => {
    await ed.selectBlock('Запись: поля')
    await ed.inspector.getByLabel('Заголовок').first().fill('Что вы получите')
    await expect(ed.preview.getByRole('heading', { name: 'Что вы получите' })).toBeVisible()
    await shot(page, testInfo.outputPath('template-fields-1440.png'))
    await ed.selectBlock('Список записей')
    await expect(ed.inspector.getByRole('radio', { name: 'Из поля записи' })).toBeChecked()
    await shot(page, testInfo.outputPath('template-relation-1440.png'))
    await ed.publishButton.click()
    await expect(ed.status).toHaveText(/^Опубликовано/)
  })

  await test.step('список записей на главной: поля — как в макете', async () => {
    await ed.open()
    await ed.selectBlock('Преимущества')
    await ed.addBlockButton.click()
    await expect(ed.addBlockDialog.getByRole('button', { name: /^Запись: / })).toHaveCount(0)
    await page.keyboard.press('Escape')
    await ed.addBlock('Список записей')
    await expect(ed.field('Заголовок')).toHaveValue('Услуги')
    await ed.field('Заголовок').fill('Чем мы можем помочь')
    await ed.field('Сколько').fill('3')
    await ed.field('Кнопка под списком').fill('Все услуги')
    const cards = ed.preview.getByRole('listitem').filter({ hasText: '₽' })
    await expect(cards).toHaveCount(3)
    await expect(ed.preview.getByRole('link', { name: 'Все услуги' })).toBeVisible()
    await ed.preview.getByRole('link', { name: 'Все услуги' }).scrollIntoViewIfNeeded()
    await shot(page, testInfo.outputPath('block-1440.png'))
    await ed.inspector.getByRole('checkbox', { name: 'Цена' }).uncheck()
    await expect(cards).toHaveCount(0)
    await ed.inspector.getByRole('checkbox', { name: 'Цена' }).check()
    await expect(cards).toHaveCount(3)
    await ed.publishButton.click()
    await expect(ed.status).toHaveText(/^Опубликовано/)
  })

  await test.step('«Тема» показывает страницу записи', async () => {
    await page.goto('/theme')
    await page.getByRole('combobox', { name: 'Страница', exact: true }).selectOption('-uslugi')
    const preview = page.frameLocator('iframe[title="Предпросмотр темы"]')
    await expect(preview.getByRole('heading', { level: 1 })).toHaveText('Ремонт квартир под ключ')
    await shot(page, testInfo.outputPath('theme-1440.png'))
  })

  await test.step('пункт меню ведёт на запись', async () => {
    await page.goto('/header')
    await page.getByRole('tab', { name: 'Меню' }).click()
    await page.getByRole('button', { name: 'Пункт меню', exact: true }).click()
    const item = page.getByRole('list', { name: 'Пункты меню' }).getByRole('listitem')
    await item.getByRole('textbox', { name: 'Подпись', exact: true }).fill('Дизайн')
    await item
      .getByRole('combobox', { name: 'Куда ведёт' })
      .selectOption({ label: 'Дизайн-проект интерьера' })
    await page.getByRole('button', { name: 'Опубликовать' }).click()
    await expect(page.getByText(/Шапка опубликована/)).toBeVisible()
  })

  await test.step('собранный сайт без JavaScript', async () => {
    const release = join(publishDir, siteId, 'current')
    const built = async (path: string) => {
      const file = join(release, path, 'index.html')
      return existsSync(file) ? readFile(file, 'utf8') : ''
    }
    await expect.poll(() => built(''), { timeout: 120_000 }).toMatch(/Дизайн<\/a>/)
    await expect
      .poll(() => built('uslugi/remont'), { timeout: 60_000 })
      .toContain('Что вы получите')
    const server = await serveRelease(release)
    const context = await browser.newContext({ javaScriptEnabled: false, locale: 'ru-RU' })
    try {
      const visitor = await context.newPage()
      await visitor.goto(server.url)
      await expect(visitor.getByRole('heading', { name: 'Чем мы можем помочь' })).toBeVisible()
      await visitor.getByRole('banner').getByRole('link', { name: 'Дизайн', exact: true }).click()
      await expect(visitor.getByRole('heading', { level: 1 })).toHaveText('Дизайн-проект интерьера')
      await visitor.goto(server.url)
      await visitor.getByRole('main').getByRole('link', { name: 'Все услуги' }).click()
      await expect(visitor.getByRole('heading', { level: 1 })).toHaveText('Услуги')
    } finally {
      await context.close()
      server.close()
    }
  })
})

test('телефон: шаблон записи и поля списка помещаются', async ({ page, demoSite }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await fill(demoSite.id)
  await page.goto('/pages/-uslugi')
  const tabs = page.getByRole('tablist', { name: 'Части редактора' })
  const ed = editor(page)
  await expect(tabs.getByRole('tab', { name: 'Шапка' })).toBeVisible()
  await noOverflow(page)
  await shot(page, testInfo.outputPath('template-blocks-390.png'))

  await tabs.getByRole('tab', { name: 'Предпросмотр' }).click()
  await expect(ed.preview.getByRole('heading', { level: 1 })).toHaveText('Ремонт квартир под ключ')
  const record = page.getByRole('combobox', { name: 'Запись в предпросмотре' })
  const box = await record.boundingBox()
  expect(box?.height).toBeGreaterThanOrEqual(44)
  await noOverflow(page)
  await shot(page, testInfo.outputPath('template-390.png'))

  await tabs.getByRole('tab', { name: 'Блоки' }).click()
  await ed.selectBlock('Список записей')
  await expect(ed.inspector.getByLabel('Ссылка рядом с заголовком')).toHaveValue('Всё портфолио')
  await noOverflow(page)
  await shot(page, testInfo.outputPath('block-390.png'), { fullPage: true })
  // Панель публикации — под рукой и здесь
  await expect(page.getByRole('region', { name: 'Публикация' })).toBeInViewport()
})
