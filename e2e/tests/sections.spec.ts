import { pageSlugParam } from '@averra/schema'
import { urls } from '../urls'
import { confirmDialog, editor, expect, siteScreen, sites, test } from './fixtures'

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
    if (saved.status !== 200) throw new Error(`Сохранение: ${saved.status}`)
    const published = await pages[':slug'].publish.$post({ param: param(slug), json: {} })
    expect(published.status).toBe(200)
    return (await saved.json()).id
  }
  const section = await add('uslugi', 'Услуги')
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
  expect(
    (await pages[':slug'].$delete({ param: param('uslugi'), query: { page: section } })).status,
  ).toBe(204)
  expect(await old('/uslugi/dizain/')).toEqual([301, '/dizain/'])
  expect((await request.get(`${urls.renderer}/uslugi/`)).status()).toBe(404)
  await page.goto(`${urls.renderer}/dizain/`)
  await expect(page.getByRole('heading', { name: 'Дизайн' })).toBeVisible()
  await expect(crumbs).toHaveCount(0)
})

test('страницы деревом: создать внутри раздела, перенести из списка и из редактора, удалить раздел', async ({
  page,
  request,
}) => {
  const screen = siteScreen(page)
  const ed = editor(page)
  const action = (row: string, name: string) => screen.row(row).getByRole('button', { name })

  await test.step('раздел и страница внутри него создаются из формы', async () => {
    await page.goto('/pages')
    await screen.newPage.title.fill('Вакансии')
    await screen.newPage.slug.fill('vakansii')
    await screen.newPage.submit.click()
    await expect(page).toHaveURL('/pages/vakansii')
    await ed.publishButton.click()
    await expect(ed.status).toHaveText(/^Опубликовано/)

    await page.goto('/pages')
    await action('Вакансии', 'Добавить страницу внутрь «Вакансии»').click()
    await expect(screen.newPage.title).toBeFocused()
    await expect(screen.newPage.section).toHaveValue('vakansii')
    await screen.newPage.title.fill('Мастер по плитке')
    await screen.newPage.slug.fill('plitka')
    await screen.newPage.submit.click()
    // Адрес редактора переживает перезагрузку: косая черта в нём закодирована
    await expect(page).toHaveURL('/pages/vakansii%2Fplitka')
    await page.reload()
    await expect(ed.pageTitle).toHaveValue('Мастер по плитке')
    await ed.publishButton.click()
    await expect(ed.status).toHaveText(/^Опубликовано/)
  })

  await test.step('на 1024 px плашка состояния не уходит под кнопки строки', async () => {
    const size = page.viewportSize()
    await page.setViewportSize({ width: 1024, height: 900 })
    await page.goto('/pages')
    await expect(screen.row('Мастер по плитке')).toBeVisible()
    const row = screen.row('Мастер по плитке')
    const state = await row.getByText('На сайте').boundingBox()
    const actions = await row.getByRole('cell').last().boundingBox()
    if (!state || !actions) throw new Error('В строке нет состояния или действий')
    expect(state.x + state.width).toBeLessThanOrEqual(actions.x)
    if (size) await page.setViewportSize(size)
  })

  await test.step('раздел сворачивается с клавиатуры, поиск находит страницу вместе с ним', async () => {
    await page.goto('/pages')
    await action('Вакансии', 'Свернуть раздел «Вакансии»').press('Enter')
    await expect(screen.row('Мастер по плитке')).toHaveCount(0)
    await expect(action('Вакансии', 'Развернуть раздел «Вакансии»')).toBeFocused()
    const search = page.getByRole('searchbox', { name: 'Найти страницу' })
    await search.fill('плитк')
    await expect(screen.pages.getByRole('rowheader')).toHaveText(['Вакансии', 'Мастер по плитке'])
    await search.clear()
    await action('Вакансии', 'Развернуть раздел «Вакансии»').press('Enter')
    await expect(screen.row('Мастер по плитке')).toBeVisible()
  })

  const old = async (path: string) => {
    const res = await request.get(`${urls.renderer}${path}`, { maxRedirects: 0 })
    return [res.status(), res.headers().location]
  }

  await test.step('перенос из списка: новые адреса видны заранее, старые ведут на них', async () => {
    await action('Вакансии', 'Раздел и адрес «Вакансии»').click()
    const dialog = page.getByRole('dialog', { name: 'Раздел и адрес: «Вакансии»' })
    await expect(dialog.getByLabel('Раздел', { exact: true })).toBeFocused()
    await dialog.getByLabel('Адрес', { exact: true }).fill('rabota')
    await expect(dialog.getByRole('list', { name: 'Сменятся два адреса' })).toContainText(
      '/rabota/plitka',
    )
    await dialog.getByRole('button', { name: 'Сменить адрес' }).click()
    await expect(dialog).toBeHidden()
    await expect(action('/rabota', 'Раздел и адрес «Вакансии»')).toBeFocused()
    expect(await old('/vakansii/plitka/')).toEqual([301, '/rabota/plitka/'])
  })

  await test.step('перенос из редактора: редактор остаётся открытым по новому адресу', async () => {
    await page.goto('/pages/rabota%2Fplitka')
    await page.getByRole('button', { name: /^SEO/ }).click()
    const button = page.getByRole('button', { name: 'Раздел и адрес' })
    await button.click()
    const dialog = page.getByRole('dialog', { name: 'Раздел и адрес: «Мастер по плитке»' })
    await dialog.getByLabel('Адрес', { exact: true }).fill('master-po-plitke')
    await dialog.getByRole('button', { name: 'Сменить адрес' }).click()
    await expect(page).toHaveURL('/pages/rabota%2Fmaster-po-plitke')
    await expect(button).toBeFocused()
    await expect(page.getByText('/rabota/master-po-plitke', { exact: true })).toBeVisible()
    await expect(ed.pageTitle).toHaveValue('Мастер по плитке')
    // Панель «SEO» с фокусом — только сразу после смены адреса, а не при каждой загрузке
    await expect
      .poll(() => page.evaluate<boolean>("'addressChanged' in (history.state ?? {})"))
      .toBe(false)
    await expect(button).toBeFocused()
    await page.reload()
    await expect(ed.pageTitle).toHaveValue('Мастер по плитке')
    await expect(button).toHaveCount(0)
  })

  await test.step('предпросмотр темы показывает крошки вложенной страницы, как сайт', async () => {
    await page.goto('/theme')
    const preview = page.getByRole('region', { name: 'Предпросмотр темы' })
    const crumbs = page
      .frameLocator('iframe[title="Предпросмотр темы"]')
      .getByRole('navigation', { name: 'Хлебные крошки' })
    await preview.getByLabel('Страница').selectOption('rabota/master-po-plitke')
    await expect(crumbs.getByRole('listitem')).toHaveText([
      'Главная',
      'Вакансии',
      'Мастер по плитке',
    ])
    await preview.getByLabel('Страница').selectOption('rabota')
    await expect(crumbs).toHaveCount(0)
  })

  await test.step('удаление раздела: вложенная остаётся и поднимается выше', async () => {
    await page.goto('/pages')
    await action('/rabota', 'Удалить «Вакансии»').click()
    const ask = confirmDialog(page)
    await expect(ask).toHaveAccessibleDescription(
      /Внутри неё есть страница «Мастер по плитке»\. Она останется и станет страницей без раздела, адрес станет \/master-po-plitke\./,
    )
    await ask.getByRole('button', { name: 'Удалить страницу' }).click()
    await expect(screen.row('Вакансии')).toHaveCount(0)
    await expect(screen.row('/master-po-plitke')).toBeVisible()
    await expect(page.getByRole('heading', { level: 2, name: 'Все страницы' })).toBeFocused()
    expect(await old('/rabota/master-po-plitke/')).toEqual([301, '/master-po-plitke/'])
  })
})
