import { expect, test } from '@playwright/test'
import { urls } from '../urls'
import { clientIp, separateClientIps } from './client-ip'
import { completeLearnRegistration, enterLearnCode, requestLearnCode } from './learn-account'
import { shot, shotsEnabled } from './shots'

separateClientIps()

const course = '/learn.html/courses/e2e-english'
const lesson = `${course}/lessons/locked`

for (const width of [390, 1366]) {
  test(`покупка, отмена и возврат доступа к курсу при ширине ${width} px`, async ({
    page: admin,
    browser,
  }, testInfo) => {
    test.slow()
    await admin.setViewportSize({ width, height: 900 })
    const email = `purchase-${width}@e2e.test`
    const title = `Разговорная практика · ${width}`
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
      if (width === 390) {
        await expect(admin.getByLabel('Путь к оферте')).toBeHidden()
        const list = admin.getByRole('region', { name: 'Товары', exact: true })
        await expect(list).toBeVisible()
        const listBox = await list.boundingBox()
        const settingsBox = await configuration.boundingBox()
        expect(listBox && settingsBox && listBox.y < settingsBox.y).toBe(true)
        await configuration.locator('summary').click()
      }
      await admin.getByLabel('Путь к оферте').fill('/oferta/')
      await admin.getByRole('button', { name: 'Сохранить оферту' }).click()
      await expect(admin.getByRole('button', { name: 'Сохранить оферту' })).toBeDisabled()
      await admin.getByRole('button', { name: 'Товар', exact: true }).click()
      await admin.getByLabel('Название товара').fill(title)
      await admin
        .getByLabel('Курс', { exact: true })
        .selectOption({ label: 'Английский для начинающих' })
      await admin.getByLabel('Что открывает').selectOption('unit')
      await admin
        .getByLabel('Юнит', { exact: true })
        .selectOption({ label: 'Разговорная практика' })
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
      await expect(locked.getByText('Платный · закрыт')).toHaveCSS('white-space', 'nowrap')
      await page.getByRole('link', { name: 'Открыть доступ', exact: true }).click()
      await expect(page.getByRole('heading', { name: 'Разговор в классе', level: 1 })).toBeVisible()
      await expect(page.getByText('Тестовый режим оплаты: деньги не спишутся')).toBeVisible()
      await shot(page, testInfo.outputPath(`test-checkout-${width}.png`))
      // Ширина 1920 — только ради снимка: без E2E_SHOTS переключать окно незачем
      if (width === 1366 && shotsEnabled) {
        await page.setViewportSize({ width: 1920, height: 1000 })
        await shot(page, testInfo.outputPath('test-checkout-1920.png'))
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
      await expect(
        reopened.getByRole('heading', { name: 'Ждём подтверждения оплаты' }),
      ).toBeVisible()
      noJs = await browser.newContext({
        javaScriptEnabled: false,
        storageState: await learner.storageState(),
        viewport: { width, height: 895 },
      })
      const fallback = await noJs.newPage()
      await fallback.goto(returnUrl)
      await expect(
        fallback.getByRole('heading', { name: 'Ждём подтверждения оплаты' }),
      ).toBeVisible()
      await expect(fallback.getByRole('link', { name: 'Обновить статус' })).toBeVisible()
      await page.getByRole('link', { name: 'Подтвердить оплату' }).click()
      await expect(page.getByRole('heading', { name: 'Доступ открыт' })).toBeVisible()
      await expect(fallback.getByRole('heading', { name: 'Доступ открыт' })).toBeVisible({
        timeout: 12_000,
      })
      await expect(fallback.getByRole('link', { name: 'Начать' })).toHaveAttribute(
        'href',
        `${urls.admin}${lesson}`,
      )
      await page.getByRole('link', { name: 'Начать' }).click()
      await expect(page.getByText('Текст закрытого задания')).toBeVisible()
      expect(await page.locator('body').evaluate((el) => el.scrollWidth)).toBeLessThanOrEqual(width)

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
}
