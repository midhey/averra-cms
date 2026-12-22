import { urls } from '../urls'
import { clientIp } from './client-ip'
import { expect, sites, test } from './fixtures'
import { ensureLearnPolicy } from './learn-account'
import { waitForMail } from './mailbox'
import { shot } from './shots'

// Личный кабинет сайта целиком: владелец включает его в админке, посетитель без JavaScript входит по
// коду, отправляет заявку и видит её у себя

test('@smoke посетитель без JavaScript входит в кабинет и видит свою заявку', async ({
  page,
  browser,
  demoSite,
}) => {
  await ensureLearnPolicy()
  const param = { siteId: demoSite.id, slug: 'zapis' }
  await sites[':siteId'].pages.$post({
    param: { siteId: demoSite.id },
    json: { slug: param.slug, title: 'Запись', template: 'empty' },
  })
  const field = { type: 'text', required: false } as const
  const saved = await sites[':siteId'].pages[':slug'].$put({
    param,
    json: {
      title: 'Запись',
      content: {
        blocks: [
          {
            id: 'lead',
            type: 'form',
            props: {
              title: 'Запись на пробный урок',
              fields: [
                { ...field, name: 'name', label: 'Имя' },
                { ...field, name: 'telegram', label: 'Ник в Telegram' },
              ],
              policyUrl: '/privacy',
            },
          },
        ],
      },
    },
  })
  expect(saved.status).toBe(200)
  expect((await sites[':siteId'].pages[':slug'].publish.$post({ param, json: {} })).status).toBe(
    200,
  )

  await page.goto('/cabinet')
  await expect(page.getByText('Всё готово: почта отправляет письма')).toBeVisible()
  await page.getByRole('switch', { name: 'Кабинет на сайте' }).check()
  await page.getByRole('button', { name: 'Сохранить' }).click()
  await expect(page.getByText('Сохранено. Сайт пересобирается')).toBeVisible()

  const email = `visitor-${Date.now()}@example.test`
  const context = await browser.newContext({
    javaScriptEnabled: false,
    baseURL: urls.renderer,
    viewport: { width: 390, height: 844 },
    storageState: { cookies: [], origins: [] },
    extraHTTPHeaders: clientIp(),
  })
  const visitor = await context.newPage()
  await visitor.goto('/account')
  await visitor.getByLabel('Почта').fill(email)
  await visitor.getByRole('button', { name: 'Получить код' }).click()
  await expect(visitor.getByRole('heading', { name: 'Введите код' })).toBeVisible()
  const code = (await waitForMail(email, 'Код входа')).text.match(/^\d{6}$/m)?.[0] ?? ''
  await visitor.getByLabel('Код из письма').fill(code)
  await visitor.getByRole('button', { name: 'Войти' }).click()

  await visitor.getByLabel('Имя').fill('Анна')
  await expect(visitor.getByRole('checkbox')).not.toBeChecked()
  await visitor.getByRole('checkbox', { name: /Даю согласие/ }).check()
  await visitor.getByRole('button', { name: 'Создать кабинет' }).click()
  await expect(visitor.getByRole('heading', { name: 'Анна, здравствуйте!' })).toBeVisible()
  await expect(visitor.getByRole('heading', { name: 'Заявок пока нет' })).toBeVisible()

  await visitor.getByRole('link', { name: 'Оставить заявку' }).click()
  await visitor.getByLabel('Имя').fill('Анна')
  await visitor.getByLabel('Ник в Telegram').fill('@anna_k')
  await visitor.getByRole('checkbox').check()
  await visitor.getByRole('button', { name: 'Отправить' }).click()
  await expect(visitor).toHaveURL(/sent=lead/)

  await visitor.goto('/account')
  const requests = visitor.getByRole('region', { name: 'Мои заявки' })
  await expect(requests.getByText('@anna_k')).toBeVisible()
  await expect(requests.getByText('Получена')).toBeVisible()

  await visitor.getByRole('link', { name: 'Профиль' }).click()
  await visitor.getByLabel('Имя').fill('Анна Котова')
  await visitor.getByRole('button', { name: 'Сохранить' }).click()
  await expect(visitor.getByText('Имя сохранено')).toBeVisible()
  await visitor.getByRole('button', { name: 'Выйти', exact: true }).click()
  await expect(visitor.getByRole('heading', { name: 'Вход в кабинет' })).toBeVisible()
  await context.close()

  // Владелец видит человека
  await page.reload()
  const row = page.getByRole('row', { name: new RegExp(email) })
  await expect(row).toContainText('Анна Котова')
})

test('кабинет выключен — на сайте нет ни страницы, ни пункта', async ({ request, demoSite }) => {
  expect(demoSite.id).toBeTruthy()
  expect((await request.get(`${urls.renderer}/account`)).status()).toBe(404)
})

test('вход по ключу устройства: предложение после кода, вход без письма, удаление ключа', async ({
  browser,
  demoSite,
}, testInfo) => {
  await ensureLearnPolicy()
  const settings = await sites[':siteId'].settings.$patch({
    param: { siteId: demoSite.id },
    json: { cabinet: { enabled: true, headerLink: true } },
  })
  expect(settings.status).toBe(200)
  const context = await browser.newContext({
    baseURL: urls.renderer,
    viewport: { width: 390, height: 844 },
    storageState: { cookies: [], origins: [] },
    extraHTTPHeaders: clientIp(),
  })
  const visitor = await context.newPage()
  // Виртуальное устройство с отпечатком: окно ключа браузера отвечает само
  const cdp = await context.newCDPSession(visitor)
  await cdp.send('WebAuthn.enable')
  await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  })
  const blocked: string[] = []
  visitor.on('console', (message) => {
    if (message.text().includes('Content Security Policy')) blocked.push(message.text())
  })
  const both = async (name: string) => {
    await shot(visitor, testInfo.outputPath(`${name}-390.png`), { fullPage: true })
    await visitor.setViewportSize({ width: 1440, height: 900 })
    await shot(visitor, testInfo.outputPath(`${name}-1440.png`), { fullPage: true })
    await visitor.setViewportSize({ width: 390, height: 844 })
  }

  const email = `passkey-${Date.now()}@example.test`
  await visitor.goto('/account')
  const byKey = visitor.getByRole('button', { name: 'Войти по отпечатку или лицу' })
  await expect(byKey).toBeVisible()
  await both('account-login')
  // Ключа ещё нет — понятный отказ, вход по коду рядом
  await visitor.getByLabel('Почта').fill(email)
  await visitor.getByRole('button', { name: 'Получить код' }).click()
  const code = (await waitForMail(email, 'Код входа')).text.match(/^\d{6}$/m)?.[0] ?? ''
  await visitor.getByLabel('Код из письма').fill(code)
  await visitor.getByRole('button', { name: 'Войти' }).click()
  await visitor.getByLabel('Имя').fill('Анна')
  await visitor.getByRole('checkbox', { name: /Даю согласие/ }).check()
  await visitor.getByRole('button', { name: 'Создать кабинет' }).click()

  await expect(visitor.getByRole('heading', { name: 'Входить без кода?' })).toBeVisible()
  await both('account-passkey')
  await visitor.getByRole('button', { name: 'Включить' }).click()
  await expect(visitor.getByRole('heading', { name: 'Анна, здравствуйте!' })).toBeVisible()

  await visitor.getByRole('button', { name: 'Выйти', exact: true }).click()
  await byKey.click()
  await expect(visitor.getByRole('heading', { name: 'Анна, здравствуйте!' })).toBeVisible()

  await visitor.getByRole('link', { name: 'Профиль' }).click()
  await expect(visitor.getByText('Отпечаток или лицо · добавлен')).toBeVisible()
  await both('account-profile')
  await visitor.getByRole('button', { name: 'Добавить это устройство' }).click()
  await expect(visitor.getByRole('alert')).toHaveText('Это устройство уже добавлено')
  await visitor.getByRole('button', { name: /Удалить ключ/ }).click()
  await expect(visitor.getByText('Отпечаток или лицо · добавлен')).toHaveCount(0)

  await visitor.getByRole('button', { name: 'Выйти', exact: true }).click()
  await byKey.click()
  await expect(visitor.getByRole('alert')).toHaveText(
    'Этот ключ не подошёл. Войдите по коду из письма',
  )
  await both('account-refused')
  expect(blocked).toEqual([])
  await context.close()
})
