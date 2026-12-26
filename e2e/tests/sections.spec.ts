import { pageSlugParam } from '@averra/schema'
import { urls } from '../urls'
import { expect, sites, test } from './fixtures'

/** Первый экран с картинкой не нужен: проверяются адреса и крошки */
const content = (title: string) => ({
  blocks: [{ id: 'hero', type: 'hero' as const, props: { variant: 'centered' as const, title } }],
})

test('@smoke раздел и вложенная страница: крошки, перенос со старым адресом, удаление раздела', async ({
  page,
  request,
  demoSite,
}) => {
  const siteId = demoSite.id
  const pages = sites[':siteId'].pages
  const param = (slug: string) => ({ siteId, slug: pageSlugParam(slug) })
  const add = async (slug: string, title: string) => {
    expect((await pages.$post({ param: { siteId }, json: { slug, title } })).status).toBe(201)
    const saved = await pages[':slug'].$put({
      param: param(slug),
      json: { title, content: content(title) },
    })
    expect(saved.status).toBe(200)
    const published = await pages[':slug'].publish.$post({ param: param(slug), json: {} })
    expect(published.status).toBe(200)
  }
  await add('uslugi', 'Услуги')
  await add('uslugi/remont', 'Ремонт квартир')

  const crumbs = page.getByRole('navigation', { name: 'Хлебные крошки' })
  await page.goto(`${urls.renderer}/uslugi/remont/`)
  await expect(crumbs.getByRole('listitem')).toHaveText(['Главная', 'Услуги', 'Ремонт квартир'])
  await expect(crumbs.locator('[aria-current="page"]')).toHaveText('Ремонт квартир')
  await crumbs.getByRole('link', { name: 'Услуги' }).click()
  await expect(page).toHaveURL(`${urls.renderer}/uslugi/`)
  // У страницы верхнего уровня крошек нет
  await expect(page.getByRole('heading', { name: 'Услуги' })).toBeVisible()
  await expect(crumbs).toHaveCount(0)

  // Черновик по ссылке показывает те же крошки
  const link = await sites[':siteId']['preview-links'].$post({
    param: { siteId },
    json: { name: 'Крошки', days: 1 },
  })
  if (link.status !== 201) throw new Error(`Ссылка на черновики: ${link.status}`)
  await page.goto(`${(await link.json()).url}uslugi/remont/`)
  const draft = page.frameLocator('iframe[title="Черновик сайта"]')
  await expect(
    draft.getByRole('navigation', { name: 'Хлебные крошки' }).getByRole('listitem'),
  ).toHaveText(['Главная', 'Услуги', 'Ремонт квартир'])

  const old = async (path: string) => {
    const res = await request.get(`${urls.renderer}${path}`, { maxRedirects: 0 })
    return [res.status(), res.headers().location]
  }
  const moved = await pages[':slug'].move.$post({
    param: param('uslugi/remont'),
    json: { parent: null, segment: 'remont-kvartir' },
  })
  expect(moved.status).toBe(200)
  expect(await old('/uslugi/remont/?utm_source=e2e')).toEqual([
    301,
    '/remont-kvartir/?utm_source=e2e',
  ])

  // Раздел удаляется, вложенная страница поднимается на уровень выше и отвечает со старого адреса
  await add('uslugi/dizain', 'Дизайн')
  expect((await pages[':slug'].$delete({ param: param('uslugi') })).status).toBe(204)
  expect(await old('/uslugi/dizain/')).toEqual([301, '/dizain/'])
  expect((await request.get(`${urls.renderer}/uslugi/`)).status()).toBe(404)
  await page.goto(`${urls.renderer}/dizain/`)
  await expect(page.getByRole('heading', { name: 'Дизайн' })).toBeVisible()
  await expect(crumbs).toHaveCount(0)
})
