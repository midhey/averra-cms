import { randomUUID } from 'node:crypto'
import sharp from 'sharp'
import { expect, mediaScreen, sites, test } from './fixtures'

const seo = [
  ['Поиск и соцсети', '/seo'],
  ['Разметка для поиска', '/seo/markup'],
  ['Аналитика', '/seo/analytics'],
  ['Организация', '/seo/organization'],
  ['Редиректы', '/seo/redirects'],
  ['Cookie и согласие', '/seo/cookies'],
] as const

for (const width of [390, 1366, 1920]) {
  test(`поиск по имени и использование в медиатеке при ширине ${width} px`, async ({
    page,
    demoSite,
  }, testInfo) => {
    const siteId = demoSite.id
    const site = sites[':siteId']
    const prefix = `вьюпорт-${randomUUID().slice(0, 8)}`
    const slug = `media-search-${width}`
    const param = { siteId, slug }
    const uploaded: string[] = []

    async function upload(name: string, background: string) {
      const buffer = await sharp({ create: { width: 128, height: 128, channels: 3, background } })
        .png()
        .toBuffer()
      const response = await site.media.$post({
        param: { siteId },
        form: { file: new File([new Uint8Array(buffer)], name, { type: 'image/png' }) },
      })
      if (response.status !== 201) throw new Error(`Медиа не загружено: ${response.status}`)
      const { id } = await response.json()
      uploaded.push(id)
      return id
    }

    try {
      const freeName = `${prefix}-свободный.png`
      const usedName = `${prefix}-занятый.png`
      await upload(freeName, 'white')
      const usedId = await upload(usedName, 'black')
      expect(
        (await site.pages.$post({ param: { siteId }, json: { slug, title: 'Черновик с фото' } }))
          .status,
      ).toBe(201)
      const saved = await site.pages[':slug'].$put({
        param,
        json: {
          title: 'Черновик с фото',
          content: {
            blocks: [
              {
                id: 'hero',
                type: 'hero',
                props: {
                  title: 'Тестовое фото',
                  variant: 'split',
                  image: { mediaId: usedId, alt: 'Тест' },
                },
              },
            ],
          },
        },
      })
      expect(saved.status).toBe(200)

      await page.setViewportSize({ width, height: 900 })
      const media = mediaScreen(page)
      await media.open()
      const files = page.getByRole('list', { name: 'Картинки сайта' })
      const search = page.getByRole('searchbox', { name: 'Имя файла' })
      const usage = page.getByRole('combobox', { name: 'Использование' })
      await search.fill(` ${prefix.toLocaleUpperCase('ru')} `)
      await expect(files.locator(':scope > li')).toHaveCount(2)
      await usage.selectOption('used')
      await expect(media.item(usedName)).toContainText('Черновик с фото')
      await expect(media.item(freeName)).toHaveCount(0)
      await usage.selectOption('unused')
      await expect(media.item(freeName)).toBeVisible()
      await expect(media.item(usedName)).toHaveCount(0)
      expect(await page.locator('html').evaluate((el) => el.scrollWidth)).toBeLessThanOrEqual(width)
      await testInfo.attach(`медиатека-${width}`, {
        body: await page.screenshot(),
        contentType: 'image/png',
      })
      await search.fill('файла-с-таким-именем-нет')
      await expect(page.getByRole('heading', { name: 'Файлы не найдены' })).toBeVisible()
      await page.getByRole('button', { name: 'Сбросить фильтры' }).click()
      await expect(media.item(usedName)).toBeVisible()
      await expect(media.item(freeName)).toBeVisible()
    } finally {
      await site.pages[':slug'].$delete({ param })
      for (const mediaId of uploaded)
        await site.media[':mediaId'].$delete({ param: { siteId, mediaId } })
    }
  })

  test(`все разделы SEO видны при ширине ${width} px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/seo')
    const nav = page.getByRole('navigation', { name: 'Разделы SEO' })
    await expect(nav.getByRole('link')).toHaveText(seo.map(([name]) => name))
    expect(await nav.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    for (const [name, url] of seo) {
      const link = nav.getByRole('link', { name, exact: true })
      const box = await link.boundingBox()
      expect(box && box.x >= 0 && box.x + box.width <= width).toBe(true)
      await link.click()
      await expect(page).toHaveURL(url)
      await expect(link).toHaveAttribute('aria-current', 'page')
    }
    expect(await page.locator('html').evaluate((el) => el.scrollWidth)).toBeLessThanOrEqual(width)
    await testInfo.attach(`seo-${width}`, {
      body: await page.screenshot(),
      contentType: 'image/png',
    })
  })
}

test('предпросмотр возвращает на ту же вкладку шапки и подвала при ширине 390 px', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 900 })
  await page.goto('/header')
  const trigger = page.getByRole('button', { name: 'Предпросмотр', exact: true })
  for (const [tab, label] of [
    ['Шапка', 'Предпросмотр шапки'],
    ['Подвал', 'Предпросмотр подвала'],
  ] as const) {
    const fieldTab = page.getByRole('tab', { name: tab, exact: true })
    await fieldTab.click()
    await trigger.click()
    const dialog = page.getByRole('dialog', { name: label })
    await expect(dialog).toBeVisible()
    await expect(dialog.getByTitle(label)).toBeVisible()
    await dialog.getByRole('button', { name: 'К настройкам' }).click()
    await expect(dialog).toBeHidden()
    await expect(trigger).toBeFocused()
    await expect(fieldTab).toHaveAttribute('aria-selected', 'true')
  }
})
