import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { form } from '@averra/schema'
import { publishDir, urls } from '../urls'
import { expect, sites, test } from './fixtures'
import { addRecord, addServicesAndPortfolio, savePage } from './records-site'
import { serveRelease } from './release-server'

// Записи на сайте: страница услуги из шаблона, прежний адрес, список портфолио с фильтром. Сайт
// работает без JavaScript, поэтому фильтр проверяется в браузере, где скрипты выключены

async function fill(siteId: string) {
  await addServicesAndPortfolio(siteId)
  const remont = await addRecord(siteId, 'uslugi', 'remont', 'Ремонт квартир под ключ', {
    price: 'от 9 000 ₽ за м²',
    short: 'Берём на себя всё: от демонтажа до мебели.',
    included: [{ text: 'Замер и смета' }, { text: 'Закупка материалов' }],
  })
  const dizayn = await addRecord(siteId, 'uslugi', 'dizayn', 'Дизайн-проект')
  const flat = await addRecord(siteId, 'portfolio', 'kvartira', 'Квартира, 64 м²', {
    service: [remont],
    year: '2026',
  })
  await addRecord(siteId, 'portfolio', 'studiya', 'Студия, 28 м²', { service: [dizayn] })
  await addRecord(siteId, 'portfolio', 'dacha', 'Дача без услуги')
  return { remont, flat }
}

test('страница записи из шаблона, крошки, список и прежний адрес', async ({
  page,
  request,
  demoSite,
}) => {
  const siteId = demoSite.id
  const { remont, flat } = await fill(siteId)

  await page.goto(`${urls.renderer}/uslugi/remont/`)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Ремонт квартир под ключ')
  await expect(page.getByText('от 9 000 ₽ за м²')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Что входит' })).toBeVisible()
  await expect(
    page.getByRole('navigation', { name: 'Хлебные крошки' }).getByRole('listitem'),
  ).toHaveText(['Главная', 'Услуги', 'Ремонт квартир под ключ'])
  // Незаполненного описания и работ на странице нет — вместе с заголовками
  await expect(page.getByRole('heading', { name: 'Описание' })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Примеры таких работ' })).toHaveCount(0)

  // Работу отметили в услуге — у неё появился список, карточка ведёт на страницу работы
  const record = sites[':siteId'].records[':id']
  const current = await record.$get({ param: { siteId, id: remont } })
  if (current.status !== 200) throw new Error(`Запись: ${current.status}`)
  const { title, content, updatedAt } = await current.json()
  const saved = await record.$put({
    param: { siteId, id: remont },
    json: { title, updatedAt, content: { values: { ...content.values, works: [flat] } } },
  })
  expect(saved.status).toBe(200)
  const published = await record.publish.$post({ param: { siteId, id: remont }, json: {} })
  expect(published.status).toBe(200)
  await page.reload()
  await expect(page.getByRole('link', { name: 'Всё портфолио' })).toHaveAttribute(
    'href',
    '/portfolio/',
  )
  await page.getByRole('link', { name: 'Квартира, 64 м²' }).click()
  await expect(page).toHaveURL(`${urls.renderer}/portfolio/kvartira/`)

  // Адрес сменили: прежний отвечает переадресацией, шаблон своего адреса на сайте не имеет
  const moved = await record.move.$post({
    param: { siteId, id: remont },
    json: { slug: 'remont-kvartir' },
  })
  expect(moved.status).toBe(200)
  const old = await request.get(`${urls.renderer}/uslugi/remont/`, { maxRedirects: 0 })
  expect([old.status(), old.headers().location]).toEqual([301, '/uslugi/remont-kvartir/'])
  expect((await request.get(`${urls.renderer}/-uslugi/`)).status()).toBe(404)
})

test('@smoke собранный сайт: страницы записей и фильтр портфолио без JavaScript', async ({
  browser,
  demoSite,
}) => {
  test.setTimeout(180_000)
  await fill(demoSite.id)
  const release = join(publishDir, demoSite.id, 'current')
  const works = join(release, 'portfolio', 'index.html')
  await expect
    .poll(async () => (existsSync(works) ? readFile(works, 'utf8') : ''), { timeout: 120_000 })
    .toContain('Дача без услуги')
  const server = await serveRelease(release)
  const context = await browser.newContext({ javaScriptEnabled: false, locale: 'ru-RU' })
  try {
    const page = await context.newPage()
    await page.goto(`${server.url}/portfolio/`)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Портфолио')
    // Раздел записей — верхний уровень, но крошки у него есть, как у записей внутри
    await expect(
      page.getByRole('navigation', { name: 'Хлебные крошки' }).getByRole('listitem'),
    ).toHaveText(['Главная', 'Портфолио'])
    const filter = page.getByRole('group', { name: 'Услуга' })
    const cards = page.getByRole('list').last().getByRole('listitem')
    const option = (name: string) => filter.getByRole('radio', { name })
    await expect(option('Все работы')).toBeChecked()
    await expect(cards).toHaveCount(3)

    await option('Дизайн-проект').click()
    await expect(cards).toHaveCount(1)
    await expect(cards).toContainText('Студия, 28 м²')

    // Клавиатура: группа — одна остановка Tab, стрелки выбирают
    await option('Все работы').focus()
    await page.keyboard.press('Space')
    await expect(cards).toHaveCount(3)
    await page.keyboard.press('ArrowRight')
    await expect(option('Ремонт квартир под ключ')).toBeFocused()
    await expect(cards).toHaveCount(1)
    await expect(cards).toContainText('Квартира, 64 м²')
    // Следующий Tab — уже карточка, а скрытые фильтром в порядок не попадают
    await page.keyboard.press('Tab')
    await expect(page.getByRole('link', { name: 'Квартира, 64 м²' })).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Квартира, 64 м²')
  } finally {
    await context.close()
    server.close()
  }
})

test('заявка с собранной страницы записи: «Спасибо» там же, в карточке — название и адрес записи', async ({
  page,
  browser,
  demoSite,
}) => {
  test.setTimeout(180_000)
  const siteId = demoSite.id
  await addServicesAndPortfolio(siteId)
  await savePage(siteId, '-uslugi', 'Услуги', [
    { id: 'record', type: 'record-hero', props: {} },
    { id: 'zayavka', type: 'form', props: form.example },
  ])
  const remont = await addRecord(siteId, 'uslugi', 'remont', 'Ремонт квартир под ключ')
  await addRecord(siteId, 'uslugi', 'dizayn', 'Дизайн-проект')
  const release = join(publishDir, siteId, 'current')
  const built = join(release, 'uslugi', 'remont', 'index.html')
  // Форма у страниц записей общая: чья это страница, API узнаёт по id записи в адресе формы
  await expect
    .poll(async () => (existsSync(built) ? readFile(built, 'utf8') : ''), { timeout: 120_000 })
    .toContain(`r=${remont}`)
  const server = await serveRelease(release)
  const context = await browser.newContext({
    javaScriptEnabled: false,
    storageState: { cookies: [], origins: [] },
    locale: 'ru-RU',
    extraHTTPHeaders: { 'x-forwarded-for': `10.22.0.${Date.now() % 250}` },
  })
  const name = `Заявка с услуги ${Date.now()}`
  try {
    const site = await context.newPage()
    await site.goto(`${server.url}/uslugi/remont/`)
    const lead = site.getByRole('form', { name: form.example.title })
    await lead.getByLabel('Имя').fill(name)
    await lead.getByLabel('Телефон').fill('+7 900 111-22-33')
    await lead.getByLabel('Я согласен на обработку персональных данных').check()
    await lead.getByRole('button', { name: 'Отправить заявку' }).click()
    await expect(site.getByText('Спасибо! Заявка отправлена')).toBeVisible()
    expect(new URL(site.url()).pathname).toBe('/uslugi/remont/')
  } finally {
    await context.close()
    server.close()
  }
  await page.goto('/leads')
  const row = page
    .getByRole('list', { name: 'Список заявок' })
    .getByRole('link')
    .filter({ hasText: name })
  await expect(row).toContainText('Ремонт квартир под ключ · форма')
  await row.click()
  await expect(page.getByRole('article', { name })).toContainText(
    'страница «Ремонт квартир под ключ» /uslugi/remont',
  )
})
