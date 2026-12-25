import { randomUUID } from 'node:crypto'
import { defaultTheme, demoPage, demoPageTitle } from '@averra/schema'
import type { Locator } from '@playwright/test'
import sharp from 'sharp'
import { urls } from '../urls'
import { demo, expect, sites, test } from './fixtures'
import { shot } from './shots'

// Предпросмотр на экранах «Тема», «Шапка и подвал» и «Скрипт сайта» — та же страница, что на сайте:
// с фон-картинкой темы и блоками курсов, и в обычной рамке, и в рамке со скриптами

test('предпросмотры показывают фон темы и блоки курсов, как опубликованная страница', async ({
  page,
  demoSite,
}, testInfo) => {
  const param = { siteId: demoSite.id }
  const site = sites[':siteId']
  const data = await sharp({
    create: { width: 64, height: 64, channels: 3, background: '#d9e8d0' },
  })
    .png()
    .toBuffer()
  const uploaded = await site.media.$post({
    param,
    form: {
      file: new File([new Uint8Array(data)], `fon-${randomUUID().slice(0, 8)}.png`, {
        type: 'image/png',
      }),
    },
  })
  if (uploaded.status !== 201) throw new Error(`Картинка не загружена: ${uploaded.status}`)
  const { id: mediaId } = await uploaded.json()
  const theme = { ...defaultTheme, background: { mediaId, size: 'tile' as const } }
  expect((await site.theme.$put({ param, json: theme })).status).toBe(200)
  expect((await site.theme.publish.$post({ param })).status).toBe(200)
  const main = { ...param, slug: 'index' }
  const programme = {
    id: 'course',
    type: 'course-programme' as const,
    props: { courseSlug: 'e2e-english' },
  }
  const content = { blocks: [programme, ...demoPage.blocks] }
  expect(
    (await site.pages[':slug'].$put({ param: main, json: { title: demoPageTitle, content } }))
      .status,
  ).toBe(200)
  expect((await site.pages[':slug'].publish.$post({ json: {}, param: main })).status).toBe(200)

  /** Есть ли у страницы фон-картинка из медиатеки и как она лежит */
  const background = (body: Locator) =>
    body.evaluate((node) => {
      const style = node.ownerDocument.defaultView?.getComputedStyle(node)
      return [style?.backgroundImage.includes('/media/'), style?.backgroundRepeat]
    })
  await page.goto(urls.renderer)
  const heading = { name: 'Программа курса' }
  await expect(page.getByRole('heading', heading)).toBeVisible()
  const onSite = await background(page.locator('body'))
  expect(onSite).toEqual([true, 'repeat'])

  for (const { path, title, sandbox } of [
    { path: '/theme', title: 'Предпросмотр темы', sandbox: false },
    { path: '/header', title: 'Предпросмотр шапки', sandbox: false },
    { path: '/script', title: 'Предпросмотр главной', sandbox: false },
    { path: '/script', title: 'Главная со скриптами', sandbox: true },
  ]) {
    await test.step(`${path}: ${title}`, async () => {
      await page.goto(path)
      if (sandbox) await page.getByRole('switch', { name: 'Выполнять скрипты' }).check()
      const frame = page.frameLocator(`iframe[title="${title}"]`)
      await expect(frame.getByRole('heading', { name: demo.heroTitle })).toBeVisible()
      await expect.soft(frame.getByRole('heading', heading), 'блок курса').toBeVisible()
      expect.soft(await background(frame.locator('body')), 'фон темы').toEqual(onSite)
      await shot(page, testInfo.outputPath(`${path.slice(1)}-${sandbox ? 'scripts' : 'plain'}.png`))
    })
  }
})
