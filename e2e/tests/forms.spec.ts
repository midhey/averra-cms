import { readFile } from 'node:fs/promises'
import { demoPage, demoPageTitle, form, MAIN_PAGE_SLUG } from '@averra/schema'
import type { Browser } from '@playwright/test'
import { e2eOwner, urls } from '../urls'
import { editor, expect, ownerApi, sites, test } from './fixtures'
import { waitForMail } from './mailbox'

// Форма заявки на опубликованном сайте без JavaScript: посетитель отправляет обычную HTML-форму
// в API, видит «Спасибо» по якорю #…-sent (CSS :target), заявка — в разделе «Заявки» админки,
// письма — в файловом ящике e2e. Ловушка для ботов отвечает тем же «Спасибо», но ничего не пишет

const DEMO_SITE_NAME = 'Демо: ремонт квартир'
const SUCCESS = 'Спасибо! Заявка отправлена, мы скоро свяжемся с вами.'

let visitorCount = 0

test('метки переживают переход по сайту: обычный POST сохраняет источник в карточке', async ({
  page,
  browser,
  demoSite,
}) => {
  const pagesApi = sites[':siteId'].pages[':slug']
  const slug = 'utm-contact'
  const home = { siteId: demoSite.id, slug: MAIN_PAGE_SLUG }
  const contact = { siteId: demoSite.id, slug }
  expect(
    (
      await pagesApi.$put({
        param: home,
        json: {
          title: demoPageTitle,
          content: {
            blocks: [
              {
                id: 'go',
                type: 'hero',
                props: { title: 'Запишитесь', button: { label: 'К форме', href: `/${slug}` } },
              },
            ],
          },
        },
      })
    ).status,
  ).toBe(200)
  expect((await pagesApi.publish.$post({ json: {}, param: home })).status).toBe(200)
  expect(
    (
      await pagesApi.$put({
        param: contact,
        json: {
          title: 'Контакты',
          content: {
            blocks: [{ id: 'utm-form', type: 'form', props: form.example }],
          },
        },
      })
    ).status,
  ).toBe(200)
  expect((await pagesApi.publish.$post({ json: {}, param: contact })).status).toBe(200)
  const context = await browser.newContext({
    javaScriptEnabled: true,
    storageState: { cookies: [], origins: [] },
    extraHTTPHeaders: { 'x-forwarded-for': `10.21.0.${++visitorCount}` },
  })
  const marker = `Источник ${Date.now()}`
  try {
    const visitorPage = await context.newPage()
    await visitorPage.goto(`${urls.renderer}/?utm_source=ya&utm_campaign=x`)
    // Ожидаем выполнение внешнего модуля до ухода со страницы.
    await expect
      .poll(() => visitorPage.evaluate(() => sessionStorage.getItem('averra_lead_attribution')))
      .toContain('ya')
    await visitorPage.getByRole('link', { name: 'К форме', exact: true }).click()
    const leadForm = visitorPage.getByRole('form', { name: form.example.title })
    await expect(leadForm.locator('input[name="_av_utm_source"]')).toHaveValue('ya')
    await leadForm.getByLabel('Имя').fill(marker)
    await leadForm.getByLabel('Телефон').fill('+7 900 111-22-33')
    await leadForm.getByLabel('Я согласен на обработку персональных данных').check()
    await leadForm.getByRole('button', { name: 'Отправить заявку' }).click()
    await expect(visitorPage.getByText(SUCCESS)).toBeVisible()
  } finally {
    await context.close()
  }
  await page.goto('/leads')
  await page
    .getByRole('list', { name: 'Список заявок' })
    .getByRole('link')
    .filter({ hasText: marker })
    .click()
  const source = page
    .getByRole('article', { name: marker })
    .getByRole('region', { name: 'Источник' })
  await expect(source.getByText('ya', { exact: true })).toHaveCount(2)
  await expect(source.getByText('x', { exact: true })).toBeVisible()
  await expect(source.getByText(`${urls.renderer}/${slug}`, { exact: true })).toBeVisible()
  const summary = page.getByRole('region', { name: 'Сводка заявок' })
  await expect(
    summary
      .getByRole('table', { name: 'По источнику' })
      .getByRole('rowheader', { name: 'ya', exact: true }),
  ).toBeVisible()
  await summary.getByRole('tab', { name: '7 дней' }).click()
  await expect(summary.getByRole('tab', { name: '7 дней' })).toHaveAttribute(
    'aria-selected',
    'true',
  )
})

/**
 * Посетитель сайта: свой контекст браузера без JavaScript и без входа в админку. Свой
 * X-Forwarded-For (API e2e доверяет прокси): лимит заявок с одного IP не делится между тестами
 */
async function visitor(browser: Browser, path = '') {
  visitorCount += 1
  const context = await browser.newContext({
    javaScriptEnabled: false,
    storageState: { cookies: [], origins: [] },
    locale: 'ru-RU',
    extraHTTPHeaders: { 'x-forwarded-for': `10.20.${Date.now() % 250}.${visitorCount}` },
  })
  const page = await context.newPage()
  await page.goto(`${urls.renderer}${path}`)
  return { context, page, form: page.getByRole('form', { name: form.example.title }) }
}

test('@smoke форма без JavaScript: посетитель отправляет — видит «Спасибо», заявка в админке, письма ушли', async ({
  page,
  browser,
}) => {
  // Владелец ставит форму из каталога и публикует: пример блока готов к работе
  const ed = editor(page)
  await ed.open()
  await ed.addBlock('Форма заявки')
  await expect(ed.inspector.getByRole('heading', { name: 'Форма заявки' })).toBeVisible()
  await expect(ed.field('Ссылка на политику конфиденциальности')).toHaveValue('/privacy')
  await ed.publishButton.click()
  await expect(ed.status).toHaveText('Опубликовано. Обнови сайт, чтобы увидеть')

  const email = `visitor-${Date.now()}@e2e.test`
  const site = await visitor(browser)
  try {
    await site.form.getByLabel('Имя').fill('Анна Тестова')
    await site.form.getByLabel('Телефон').fill('+7 900 123-45-67')
    await site.form.getByLabel('Почта').fill(email)
    await site.form.getByLabel('Комментарий').fill('Нужен ремонт ванной\nЗвонить после 18:00')
    await site.form.getByLabel('Я согласен на обработку персональных данных').check()
    await site.form.getByRole('button', { name: 'Отправить заявку' }).click()

    // 303 из API вернул на ту же страницу с якорем: CSS показывает «Спасибо» и прячет форму
    await expect(site.page).toHaveURL(`${urls.renderer}/?sent=form-1#form-1-sent`)
    await expect(site.page.getByText(SUCCESS)).toBeVisible()
    await expect(site.form).toBeHidden()
  } finally {
    await site.context.close()
  }

  // Письмо владельцу: тема без ввода посетителя, Reply-To — посетитель, все поля
  const notice = await waitForMail(e2eOwner.email, `Новая заявка с сайта «${DEMO_SITE_NAME}»`)
  expect(notice.text).toContain('Имя: Анна Тестова')
  expect(notice.text).toContain('Комментарий: Нужен ремонт ванной\n  Звонить после 18:00')
  expect(notice.replyTo).toBe(email)
  // Подтверждение посетителю — фиксированный текст без того, что он ввёл
  const confirmation = await waitForMail(email, `Заявка получена — ${DEMO_SITE_NAME}`)
  expect(confirmation.text).not.toContain('Анна')

  // Заявка в админке: счётчик новых в панели, список, карточка рядом, «обработана»
  await page.goto('/')
  const leadsLink = page
    .getByRole('navigation', { name: 'Разделы сайта' })
    .getByRole('link', { name: /^Заявки/ })
  await expect(leadsLink).toContainText(/новых: \d+/)
  await leadsLink.click()
  await expect(page.getByRole('heading', { level: 1, name: 'Заявки' })).toBeVisible()
  await page
    .getByRole('list', { name: 'Список заявок' })
    .getByRole('link')
    .filter({ hasText: 'Анна Тестова' })
    .first()
    .click()
  const card = page.getByRole('article', { name: 'Анна Тестова' })
  await expect(card).toBeVisible()
  await expect(card.getByText(email)).toBeVisible()
  await expect(card.getByText(/Я согласен на обработку персональных данных/)).toBeVisible()
  await expect(card.getByRole('link', { name: 'Ответить письмом' })).toHaveAttribute(
    'href',
    new RegExp(`^mailto:${email.replace(/[.]/g, '\\.')}\\?subject=`),
  )
  await page.getByRole('button', { name: 'Отметить обработанной' }).click()
  await expect(page.getByRole('status')).toHaveText('Заявка обработана')
  await expect(page.getByRole('button', { name: 'Вернуть в новые' })).toBeVisible()
})

test('ловушка для ботов: «Спасибо» на экране, но заявки и писем нет', async ({
  browser,
  demoSite,
}) => {
  // Форма на опубликованной главной — через API, быстрее, чем через редактор
  const param = { siteId: demoSite.id, slug: MAIN_PAGE_SLUG }
  const page = sites[':siteId'].pages[':slug']
  const content = {
    blocks: [...demoPage.blocks, { id: 'lead', type: 'form' as const, props: form.example }],
  }
  expect((await page.$put({ param, json: { title: demoPageTitle, content } })).status).toBe(200)
  expect((await page.publish.$post({ json: {}, param })).status).toBe(200)

  const marker = `Бот ${Date.now()}`
  const email = `bot-${Date.now()}@e2e.test`
  const site = await visitor(browser)
  try {
    await site.form.getByLabel('Имя').fill(marker)
    await site.form.getByLabel('Телефон').fill('+7 900 000-00-00')
    await site.form.getByLabel('Почта').fill(email)
    await site.form.getByLabel('Я согласен на обработку персональных данных').check()
    // Ловушку человек не видит (она за краем экрана и скрыта от диктора), а бот заполняет
    await site.page.locator('input[name="website"]').fill('https://spam.example', { force: true })
    await site.form.getByRole('button', { name: 'Отправить заявку' }).click()
    await expect(site.page).toHaveURL(`${urls.renderer}/?sent=lead#lead-sent`)
    await expect(site.page.getByText(SUCCESS)).toBeVisible()
  } finally {
    await site.context.close()
  }

  // Заявка и письма пишутся в одной транзакции с ответом: проверять можно сразу
  const leads = await ownerApi.sites[':siteId'].leads.$get({
    param: { siteId: demoSite.id },
    query: {},
  })
  if (leads.status !== 200) throw new Error(`Список заявок: ${leads.status}`)
  const { items } = await leads.json()
  expect(JSON.stringify(items)).not.toContain(marker)
  const outbox = await ownerApi.mail.outbox.$get()
  expect(JSON.stringify(await outbox.json())).not.toContain(email)
})

test('форма на неглавной странице без JavaScript: после отправки — та же страница и «Спасибо»', async ({
  browser,
  demoSite,
}) => {
  // Браузер шлёт в API Referer без пути («http://сайт/»): API возвращает на страницу формы
  // по её адресу из маршрута приёма, а не на главную
  const slug = `o-nas-${Date.now()}`
  const param = { siteId: demoSite.id, slug }
  const page = sites[':siteId'].pages[':slug']
  const content = {
    blocks: [{ id: 'about-form', type: 'form' as const, props: form.example }],
  }
  expect((await page.$put({ param, json: { title: 'О нас', content } })).status).toBe(200)
  expect((await page.publish.$post({ json: {}, param })).status).toBe(200)

  const site = await visitor(browser, `/${slug}`)
  try {
    await site.form.getByLabel('Имя').fill('Пётр Со Страницы')
    await site.form.getByLabel('Телефон').fill('+7 900 765-43-21')
    await site.form.getByLabel('Я согласен на обработку персональных данных').check()
    await site.form.getByRole('button', { name: 'Отправить заявку' }).click()
    await expect(site.page).toHaveURL(`${urls.renderer}/${slug}?sent=about-form#about-form-sent`)
    await expect(site.page.getByText(SUCCESS)).toBeVisible()
    await expect(site.form).toBeHidden()
  } finally {
    await site.context.close()
  }
})

test('«Скачать CSV» в разделе «Заявки» скачивает файл потоком из API: BOM, колонки, заявка', async ({
  page,
  browser,
  demoSite,
}) => {
  const param = { siteId: demoSite.id, slug: MAIN_PAGE_SLUG }
  const pageApi = sites[':siteId'].pages[':slug']
  const content = {
    blocks: [...demoPage.blocks, { id: 'csv-form', type: 'form' as const, props: form.example }],
  }
  expect((await pageApi.$put({ param, json: { title: demoPageTitle, content } })).status).toBe(200)
  expect((await pageApi.publish.$post({ json: {}, param })).status).toBe(200)

  const marker = `Выгрузка ${Date.now()}`
  const site = await visitor(browser)
  try {
    await site.form.getByLabel('Имя').fill(marker)
    await site.form.getByLabel('Телефон').fill('+7 900 111-22-33')
    await site.form.getByLabel('Я согласен на обработку персональных данных').check()
    await site.form.getByRole('button', { name: 'Отправить заявку' }).click()
    await expect(site.page.getByText(SUCCESS)).toBeVisible()
  } finally {
    await site.context.close()
  }

  await page.goto('/leads')
  await expect(page.getByRole('heading', { level: 1, name: 'Заявки' })).toBeVisible()
  const downloading = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Скачать CSV' }).click()
  const download = await downloading
  expect(download.suggestedFilename()).toMatch(/^leads-\d{4}-\d{2}-\d{2}\.csv$/)
  const bytes = await readFile(await download.path())
  // BOM: иначе Excel прочтёт UTF-8 как Windows-1251
  expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
  const [header, ...rows] = bytes.toString('utf8').slice(1).split('\r\n')
  expect(header).toMatch(/^"Дата \(МСК\)";"Статус";"Страница";"Форма";.*"Имя";.*"Телефон"/)
  const row = rows.find((line) => line.includes(`"${marker}"`))
  expect(row).toContain(`"'+7 900 111-22-33"`)
  await expect(page.getByRole('status')).toHaveText('Файл CSV со всеми заявками скачан')
})

test('контакт по способу связи: «Telegram» и «ab» браузер не пускает, телефон из букв — страница ошибки сервера', async ({
  browser,
  demoSite,
}) => {
  const slug = `zapis-${Date.now()}`
  const param = { siteId: demoSite.id, slug }
  const props = {
    ...form.example,
    title: 'Запись на урок',
    fields: [
      { name: 'name', type: 'name' as const, label: 'Как тебя зовут', required: true },
      {
        name: 'channel',
        type: 'select' as const,
        label: 'Где удобнее общаться',
        required: true,
        options: [
          { label: 'Telegram', contact: 'telegram' as const },
          { label: 'Телефон', contact: 'phone' as const },
        ],
      },
      {
        name: 'contact',
        type: 'text' as const,
        label: 'Как с тобой связаться',
        required: true,
        contactBy: 'channel',
      },
    ],
  }
  const pageApi = sites[':siteId'].pages[':slug']
  const content = { blocks: [{ id: 'sign', type: 'form' as const, props }] }
  expect((await pageApi.$put({ param, json: { title: 'Запись', content } })).status).toBe(200)
  expect((await pageApi.publish.$post({ json: {}, param })).status).toBe(200)

  const marker = `Контакт ${Date.now()}`
  const site = await visitor(browser, `/${slug}`)
  const signup = site.page.getByRole('form', { name: 'Запись на урок' })
  const fill = async (channel: string, contact: string) => {
    await signup.getByLabel('Как тебя зовут').fill(marker)
    await signup.getByLabel('Где удобнее общаться').selectOption(channel)
    await signup.getByLabel('Как с тобой связаться').fill(contact)
    await signup.getByLabel('Я согласен на обработку персональных данных').check()
    await signup.getByRole('button', { name: 'Отправить заявку' }).click()
  }
  try {
    // Слишком короткое останавливает браузер: поле не проходит pattern, заявка не уходит
    const posts: string[] = []
    site.page.on('request', (request) => {
      if (request.method() === 'POST') posts.push(request.url())
    })
    await fill('Telegram', 'ab')
    const contact = signup.getByLabel('Как с тобой связаться')
    expect(
      await contact.evaluate(
        (input) =>
          (input as unknown as { validity: { patternMismatch: boolean } }).validity.patternMismatch,
      ),
    ).toBe(true)
    await expect(contact).toHaveAttribute('title', /Не короче 5 знаков/)
    // Дать браузеру время отправить, если бы он собирался: запроса быть не должно
    await site.page.waitForTimeout(500)
    expect(posts).toEqual([])
    // Длинное, но не телефон: браузер пропустил, вид связи знает только сервер
    await site.page.goto(`${urls.renderer}/${slug}`)
    await fill('Телефон', 'abcdefgh')
    await expect(site.page.getByText('Заявка не отправлена')).toBeVisible()
    await expect(
      site.page.getByText('Как с тобой связаться — Похоже, в номере не хватает цифр'),
    ).toBeVisible()
    // Верный ник — заявка принята
    await site.page.goto(`${urls.renderer}/${slug}`)
    await fill('Telegram', '@nickname')
    await expect(site.page).toHaveURL(`${urls.renderer}/${slug}?sent=sign#sign-sent`)
  } finally {
    await site.context.close()
  }

  const leads = await ownerApi.sites[':siteId'].leads.$get({
    param: { siteId: demoSite.id },
    query: {},
  })
  if (leads.status !== 200) throw new Error(`Список заявок: ${leads.status}`)
  const { items } = await leads.json()
  // Из трёх попыток сохранилась одна — с верным контактом
  expect(JSON.stringify(items).split(marker).length - 1).toBe(1)
  expect(JSON.stringify(items)).toContain('@nickname')
})
