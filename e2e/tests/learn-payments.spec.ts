import { expect, test } from '@playwright/test'
import { urls } from '../urls'
import { clientIp, separateClientIps } from './client-ip'
import { completeLearnRegistration, enterLearnCode, requestLearnCode } from './learn-account'
import { shot, shotsEnabled } from './shots'

separateClientIps()

const course = '/learn.html/courses/e2e-english'
const lesson = `${course}/lessons/locked`

// Сценарий покупки идёт один раз на телефоне (390 px): логику оплаты держит payments.test.ts.
// Широкое окно (1366 px) нужно только раскладке: плашка «Платный · закрыт» в строку и урок без
// прокрутки вбок — окно переключается в тех же местах сценария
const width = 390
const wide = 1366

test('покупка, отмена и возврат доступа к курсу: телефон и широкое окно', async ({
  page: admin,
  browser,
}, testInfo) => {
  test.slow()
  await admin.setViewportSize({ width, height: 900 })
  // При повторе база прежняя: с тем же адресом шага «Новый ученик» уже не будет
  const email = `purchase-${testInfo.retry}@e2e.test`
  const title = 'Разговорная практика · e2e'
  const site = await admin.request.get('/api/site')
  expect(site.ok()).toBe(true)
  const { id: siteId } = await site.json()
  const sales = `/api/sites/${siteId}/learn/sales`
  const write = { headers: { origin: urls.admin } }
  const learner = await browser.newContext({
    baseURL: urls.admin,
    extraHTTPHeaders: clientIp(),
    viewport: { width, height: 895 },
  })
  let productId: string | undefined
  let noJs: Awaited<ReturnType<typeof browser.newContext>> | undefined
  let returning: Awaited<ReturnType<typeof browser.newContext>> | undefined
  try {
    const page = await learner.newPage()
    await page.goto(lesson)
    await expect(page.getByText('Урок откроется, когда преподаватель даст доступ.')).toBeVisible()
    await expect(page.getByRole('button', { name: /^Оплатить/ })).toHaveCount(0)

    await admin.goto('/products')
    await expect(admin.getByText('Тестовый режим', { exact: true })).toBeVisible()
    const configuration = admin.locator('details', { hasText: 'Приём оплаты' })
    // На телефоне настройки приёма оплаты свёрнуты под списком товаров
    await expect(admin.getByLabel('Путь к оферте')).toBeHidden()
    const productList = admin.getByRole('region', { name: 'Товары', exact: true })
    await expect(productList).toBeVisible()
    const listBox = await productList.boundingBox()
    const settingsBox = await configuration.boundingBox()
    expect(listBox && settingsBox && listBox.y < settingsBox.y).toBe(true)
    await configuration.locator('summary').click()
    await admin.getByLabel('Путь к оферте').fill('/oferta/')
    await admin.getByRole('button', { name: 'Сохранить оферту' }).click()
    await expect(admin.getByRole('button', { name: 'Сохранить оферту' })).toBeDisabled()
    await admin.getByRole('button', { name: 'Товар', exact: true }).click()
    await admin.getByLabel('Название товара').fill(title)
    await admin
      .getByLabel('Курс', { exact: true })
      .selectOption({ label: 'Английский для начинающих' })
    await admin.getByLabel('Что открывает').selectOption('unit')
    await admin.getByLabel('Юнит', { exact: true }).selectOption({ label: 'Разговорная практика' })
    await admin.getByLabel('Цена в рублях').fill('1490,50')
    await admin.getByRole('button', { name: 'Сохранить товар' }).click()
    await expect(admin.getByRole('button', { name: new RegExp(title) })).toBeVisible()
    // Id берём из списка через API: тело ответа, пойманного waitForResponse за прокси Vite,
    // Playwright иногда не отдаёт — тест висел до таймаута и оставлял товар другим сценариям
    const list = await admin.request.get(`${sales}/products`)
    expect(list.ok()).toBe(true)
    const { items } = (await list.json()) as { items: { id: string; title: string }[] }
    productId = items.find((item) => item.title === title)?.id
    expect(productId).toBeTruthy()

    await page.goto(course)
    const locked = page.getByRole('link', { name: /Разговор в классе.*Платный · закрыт/ })
    for (const size of [width, wide]) {
      await page.setViewportSize({ width: size, height: 895 })
      await expect(locked.getByText('Платный · закрыт')).toHaveCSS('white-space', 'nowrap')
    }
    await page.setViewportSize({ width, height: 895 })
    await page.getByRole('link', { name: 'Открыть доступ', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Разговор в классе', level: 1 })).toBeVisible()
    await expect(page.getByText('Тестовый режим оплаты: деньги не спишутся')).toBeVisible()
    await shot(page, testInfo.outputPath(`test-checkout-${width}.png`))
    // Широкие окна — только ради снимков: без E2E_SHOTS переключать окно незачем
    if (shotsEnabled) {
      for (const size of [wide, 1920]) {
        await page.setViewportSize({ width: size, height: 1000 })
        await shot(page, testInfo.outputPath(`test-checkout-${size}.png`))
      }
      await page.setViewportSize({ width, height: 895 })
    }
    await expect(page.getByRole('link', { name: 'условия оферты' })).toHaveAttribute(
      'href',
      `${urls.renderer}/oferta/`,
    )
    await page.getByRole('link', { name: 'Войти, чтобы оплатить' }).click()
    await requestLearnCode(page, email)
    const firstMail = await enterLearnCode(page, email)
    await completeLearnRegistration(page)
    await expect(page).toHaveURL(`${urls.admin}${lesson}`)
    await page.getByRole('button', { name: /^Оплатить/ }).click()
    await page.getByRole('link', { name: 'Отменить платёж' }).click()
    await expect(page.getByRole('heading', { name: 'Платёж отменён' })).toBeVisible()
    await page.getByRole('link', { name: 'Попробовать снова' }).click()

    await page.getByRole('button', { name: /^Оплатить/ }).click()
    await expect(page.getByRole('link', { name: 'Подтвердить оплату' })).toBeVisible()
    // Страница сразу уходит на оплату, и тело ответа POST Playwright уже не отдаёт:
    // ожидающий платёж ученика берём из продаж в админке
    const pending = await admin.request.get(`${sales}/payments`, {
      params: { q: email, status: 'pending', showTest: 'true' },
    })
    expect(pending.ok()).toBe(true)
    const waiting = (await pending.json()) as { items: { id: string }[] }
    const paymentId = waiting.items[0]?.id
    if (!paymentId) throw new Error('Ожидающий платёж не найден в продажах')
    const returnUrl = `${urls.admin}/pay/${paymentId}`
    returning = await browser.newContext({ baseURL: urls.admin, extraHTTPHeaders: clientIp() })
    const reopened = await returning.newPage()
    await reopened.goto(returnUrl)
    await reopened.getByRole('link', { name: 'Войти в кабинет' }).click()
    await requestLearnCode(reopened, email)
    await enterLearnCode(reopened, email, firstMail)
    await expect(reopened).toHaveURL(returnUrl)
    await expect(reopened.getByRole('heading', { name: 'Ждём подтверждения оплаты' })).toBeVisible()
    noJs = await browser.newContext({
      javaScriptEnabled: false,
      storageState: await learner.storageState(),
      viewport: { width, height: 895 },
    })
    const fallback = await noJs.newPage()
    await fallback.goto(returnUrl)
    await expect(fallback.getByRole('heading', { name: 'Ждём подтверждения оплаты' })).toBeVisible()
    await expect(fallback.getByRole('link', { name: 'Обновить статус' })).toBeVisible()
    await page.getByRole('link', { name: 'Подтвердить оплату' }).click()
    await expect(page.getByRole('heading', { name: 'Доступ открыт' })).toBeVisible()
    // Страница без JS обновляет себя сама раз в 5 с (meta refresh — проверяет payments.test.ts):
    // здесь не ждём, а обновляем, как это сделал бы браузер
    await fallback.reload()
    await expect(fallback.getByRole('heading', { name: 'Доступ открыт' })).toBeVisible()
    await expect(fallback.getByRole('link', { name: 'Начать' })).toHaveAttribute(
      'href',
      `${urls.admin}${lesson}`,
    )
    await page.getByRole('link', { name: 'Начать' }).click()
    await expect(page.getByText('Текст закрытого задания')).toBeVisible()
    for (const size of [width, wide]) {
      await page.setViewportSize({ width: size, height: 895 })
      expect(await page.locator('body').evaluate((el) => el.scrollWidth)).toBeLessThanOrEqual(size)
    }

    await admin.goto(`/sales?paymentId=${paymentId}`)
    const card = admin.getByRole('region', { name: 'Карточка платежа' })
    await card.getByLabel('Ссылка на чек').fill('https://receipt.example.test/first')
    await card.getByRole('button', { name: 'Чек выбит в «Мой налог»' }).click()
    await expect(card.getByRole('link', { name: 'Открыть чек' })).toBeVisible()
    await card.getByRole('button', { name: 'Вернуть деньги…' }).click()
    await admin.getByRole('button', { name: 'Вернуть деньги', exact: true }).click()
    await expect(card.getByText('Возврат', { exact: true }).first()).toBeVisible()
    await page.goto(lesson)
    await expect(page.getByRole('heading', { name: 'Разговор в классе', level: 1 })).toBeVisible()
    await expect(page.getByText('Текст закрытого задания')).toHaveCount(0)
  } finally {
    await returning?.close()
    await noJs?.close()
    await learner.close()
    if (productId) await admin.request.delete(`${sales}/products/${productId}`, write)
    await admin.request.put(`${sales}/settings`, { ...write, data: { offerPath: null } })
  }
})
