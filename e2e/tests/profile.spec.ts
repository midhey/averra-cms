import { contrastRatio, defaultTheme, relativeLuminance } from '@averra/schema'
import { editor, expect, sidebar, sites, test } from './fixtures'
import { disablePerson, guestContext, newMember, signInContext } from './people'
import { shot } from './shots'

test('тема профиля сохраняется после перезагрузки, системная следует за устройством', async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto('/profile')
  const root = page.locator('html')
  const theme = page.getByRole('group', { name: 'Режим', exact: true })
  // Без настройки сохраняется прежний светлый вид, даже при тёмной схеме устройства
  await expect(root).toHaveAttribute('data-theme', 'light')
  await expect(root).toHaveCSS('color-scheme', 'light')
  await theme.getByRole('radio', { name: 'Тёмный' }).check()
  await expect(root).toHaveAttribute('data-theme', 'dark')
  await expect(root).toHaveCSS('color-scheme', 'dark')
  await page.reload()
  await expect(root).toHaveAttribute('data-theme', 'dark')
  await expect(theme.getByRole('radio', { name: 'Тёмный' })).toBeChecked()
  await page.emulateMedia({ colorScheme: 'light' })
  await expect(root).toHaveCSS('color-scheme', 'dark')
  await theme.getByRole('radio', { name: 'Как в системе' }).check()
  await expect(root).toHaveAttribute('data-theme', 'system')
  await expect(root).toHaveCSS('color-scheme', 'light')
  await page.emulateMedia({ colorScheme: 'dark' })
  await expect(root).toHaveCSS('color-scheme', 'dark')
  await page.reload()
  await expect(root).toHaveAttribute('data-theme', 'system')
  await expect(root).toHaveCSS('color-scheme', 'dark')
  await theme.getByRole('radio', { name: 'Светлый', exact: true }).check()
  await expect(root).toHaveCSS('color-scheme', 'light')
  await page.setViewportSize({ width: 375, height: 812 })
  expect(
    await page.evaluate<number>(
      'document.documentElement.scrollWidth - document.documentElement.clientWidth',
    ),
  ).toBeLessThanOrEqual(0)
})

test('оформление профиля берёт опубликованные цвета и восстанавливает их до ответа API', async ({
  page,
  demoSite,
}, testInfo) => {
  const themeApi = sites[':siteId'].theme
  const param = { siteId: demoSite.id }
  const theme = {
    ...defaultTheme,
    radius: 'large',
    colors: {
      background: '#f3ece0',
      surface: '#fbf7f0',
      text: '#1e2b25',
      muted: '#5b645e',
      accent: '#213d32',
      onAccent: '#fbf7f0',
      border: '#d6cdbb',
    },
    focus: '#b85418',
  } as const
  expect((await themeApi.$put({ param, json: theme })).status).toBe(200)
  expect((await themeApi.publish.$post({ param })).status).toBe(200)

  await page.goto('/profile')
  const root = page.locator('html')
  const select = page.getByRole('group', { name: 'Оформление', exact: true })
  const branded = select.getByRole('radio', { name: 'В цветах сайта' })
  const mode = page.getByRole('group', { name: 'Режим', exact: true })
  const name = page.getByRole('textbox', { name: 'Имя', exact: true })
  const save = page.getByRole('button', { name: 'Сохранить имя' })
  await expect(select.getByRole('radio', { name: 'Averra', exact: true })).toBeChecked()
  await branded.check()
  await expect(root).toHaveCSS('--color-action', theme.colors.accent)
  await name.fill('Проверка оформления')
  await expect(save).toHaveCSS('background-color', 'rgb(33, 61, 50)')
  await expect(save).toHaveCSS('border-top-left-radius', '16px')

  const colors = await save.evaluate((element) => {
    const style = element.ownerDocument.defaultView?.getComputedStyle(element)
    if (!style) throw new Error('Стили кнопки недоступны')
    const hex = (rgb: string) =>
      `#${(rgb.match(/\d+/gu) ?? [])
        .map((channel) => Number(channel).toString(16).padStart(2, '0'))
        .join('')}`
    return [hex(style.color), hex(style.backgroundColor)] as const
  })
  expect(contrastRatio(...colors)).toBeGreaterThanOrEqual(4.5)

  const shellBackground = await page
    .locator('body')
    .evaluate(
      (body) => body.ownerDocument.defaultView?.getComputedStyle(body).backgroundColor ?? '',
    )
  const detail = `**/api/sites/${demoSite.id}`
  const allowSite = Promise.withResolvers<void>()
  // Удерживаемые запросы отпускаем до unroute: иначе Playwright сам завершит их раньше обработчика
  const held: Promise<void>[] = []
  await page.route(detail, (route) => {
    const released = allowSite.promise.then(() => route.continue())
    held.push(released)
    return released
  })
  try {
    await Promise.all([page.waitForRequest(detail), page.reload({ waitUntil: 'domcontentloaded' })])
    await expect(page.locator('style[data-admin-global]')).toHaveCount(1)
    await expect(root).toHaveCSS('background-color', shellBackground)
    await expect(root).toHaveCSS('--color-primary', theme.colors.accent)
  } finally {
    allowSite.resolve()
    await Promise.all(held)
    await page.unroute(detail)
  }
  await expect(branded).toBeChecked()

  await mode.getByRole('radio', { name: 'Как в системе' }).check()
  await page.emulateMedia({ colorScheme: 'dark' })
  await expect(root).toHaveCSS('color-scheme', 'dark')
  const dark = await root.evaluate(
    (element) =>
      element.ownerDocument.defaultView
        ?.getComputedStyle(element)
        .getPropertyValue('--color-primary')
        .trim() ?? '',
  )
  expect(relativeLuminance(dark)).toBeGreaterThan(relativeLuminance(theme.colors.accent))
  await expect(root).toHaveCSS('--color-primary-text', '#000000')
  await page.emulateMedia({ colorScheme: 'light' })
  await expect(root).toHaveCSS('--color-primary', theme.colors.accent)
  for (const width of [1920, 1366, 390]) {
    await page.setViewportSize({ width, height: 900 })
    await shot(
      page.getByRole('region', { name: 'Вид админки' }),
      testInfo.outputPath(`profile-site-${width}.png`),
    )
    expect(
      await root.evaluate((element) => element.scrollWidth - element.clientWidth),
    ).toBeLessThanOrEqual(0)
  }
  await page.setViewportSize({ width: 1366, height: 900 })

  const draftAccent = '#7f272e'
  expect(
    (
      await themeApi.$put({
        param,
        json: { ...theme, colors: { ...theme.colors, accent: draftAccent } },
      })
    ).status,
  ).toBe(200)
  await page.getByRole('link', { name: 'Тема', exact: true }).click()
  await expect(
    page.getByRole('textbox', { name: 'Акцент (кнопки, ссылки)', exact: true }),
  ).toHaveValue(draftAccent)
  const preview = page.frameLocator('iframe[title="Предпросмотр темы"]')
  await expect(preview.locator('html')).toHaveCSS('--color-accent', draftAccent)
  await expect(root).toHaveCSS('--color-primary', theme.colors.accent)
  await page.getByRole('button', { name: 'Опубликовать', exact: true }).click()
  await expect(root).toHaveCSS('--color-primary', draftAccent)
})

test('тёмная админка сохраняет светлую схему страниц и писем в предпросмотре', async ({ page }) => {
  await page.goto('/profile')
  await page.getByRole('radio', { name: 'Тёмный' }).check()
  await editor(page).open()
  await expect(page.locator('html')).toHaveCSS('color-scheme', 'dark')
  await expect(page.getByTitle('Предпросмотр страницы', { exact: true })).toHaveCSS(
    'color-scheme',
    'light',
  )
  const preview = page.frameLocator('iframe[title="Предпросмотр страницы"]')
  await expect(preview.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(preview.locator('html')).not.toHaveAttribute('data-theme', 'dark')

  await page.goto('/mail')
  const article = page
    .getByRole('region', { name: 'Шаблоны писем' })
    .getByRole('article')
    .filter({
      has: page.getByRole('heading', { name: 'Проверка почты', exact: true }),
    })
  await article.getByText('Редактировать письмо «Проверка почты»', { exact: true }).click()
  await article.getByRole('button', { name: 'Обновить предпросмотр' }).click()
  await expect(article.getByTitle('Предпросмотр письма «Проверка почты»')).toHaveCSS(
    'color-scheme',
    'light',
  )
  await expect(article.frameLocator('iframe').locator('body')).toContainText('Почта работает')
})

// Профиль — у каждого, кто вошёл: имя, смена своего пароля и «Выйти на других устройствах».
// Владелец e2e тут не годится: смена пароля и выход везде погасили бы его сессию для остальных
// тестов, поэтому — свой участник

test('имя меняется в профиле и сразу видно в панели; на 375 px без прокрутки вбок', async ({
  browser,
  demoSite,
}) => {
  const member = await newMember(browser, demoSite, 'editor', 'Ольга Старое')
  try {
    const page = await member.context.newPage()
    await page.goto('/')
    await page.getByRole('link', { name: 'Профиль' }).click()
    await expect(page).toHaveURL('/profile')
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Профиль')
    await expect(page.getByText(member.email)).toBeVisible()

    const name = page.getByRole('textbox', { name: 'Имя' })
    await name.fill('')
    await page.getByRole('button', { name: 'Сохранить имя' }).click()
    await expect(name).toBeFocused()
    await expect(page.getByText('Введите имя')).toBeVisible()
    await name.fill('Ольга Новая')
    await page.getByRole('button', { name: 'Сохранить имя' }).click()
    await expect(page.getByRole('status').filter({ hasText: 'Имя сохранено' })).toBeVisible()
    // Панель берёт имя из того же кеша: без перезагрузки
    await expect(page.getByText('Ольга Новая', { exact: true })).toBeVisible()

    await page.setViewportSize({ width: 375, height: 812 })
    const overflow = await page.evaluate<number>(
      'document.documentElement.scrollWidth - document.documentElement.clientWidth',
    )
    expect(overflow).toBeLessThanOrEqual(0)
  } finally {
    await disablePerson(demoSite.id, member)
  }
})

test('смена пароля: неверный текущий — у поля; после смены старый не подходит, второй браузер — на вход', async ({
  browser,
  demoSite,
}) => {
  const member = await newMember(browser, demoSite, 'client')
  // Второй вход того же человека — свой браузер со своей сессией
  const laptop = await guestContext(browser)
  try {
    expect(await signInContext(laptop, member.email, member.password)).toBe(200)
    const there = await laptop.newPage()
    await there.goto('/pages')
    await expect(there.getByRole('heading', { level: 1 })).toHaveText('Страницы')
    const page = await member.context.newPage()
    await page.goto('/profile')
    const form = page.getByRole('form', { name: 'Сменить пароль' })
    await form.getByLabel('Текущий пароль').fill('не-тот-пароль-совсем')
    await form.getByLabel('Новый пароль', { exact: true }).fill('новый-пароль-e2e-1')
    await form.getByLabel('Новый пароль ещё раз').fill('новый-пароль-e2e-2')
    await form.getByRole('button', { name: 'Сменить пароль' }).click()
    await expect(form.getByText('Пароли не совпадают')).toBeVisible()

    await form.getByLabel('Новый пароль ещё раз').fill('новый-пароль-e2e-1')
    await form.getByRole('button', { name: 'Сменить пароль' }).click()
    await expect(form.getByLabel('Текущий пароль')).toBeFocused()
    await expect(form.getByText('Неверный пароль')).toBeVisible()

    await form.getByLabel('Текущий пароль').fill(member.password)
    await form.getByRole('button', { name: 'Сменить пароль' }).click()
    await expect(form.getByRole('status')).toContainText('Пароль изменён')
    // Этот браузер работает дальше
    await page.reload()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Профиль')
    // Второй браузер — на вход при первом же переходе
    await sidebar(there).section('Медиатека').click()
    await expect(there).toHaveURL(/\/login/)
    // Старый пароль больше не подходит, новый — да
    expect(await signInContext(laptop, member.email, member.password)).toBe(401)
    expect(await signInContext(laptop, member.email, 'новый-пароль-e2e-1')).toBe(200)
  } finally {
    await laptop.close()
    await disablePerson(demoSite.id, member)
  }
})

test('«Выйти на других устройствах»: второй браузер — на вход, этот остаётся', async ({
  browser,
  demoSite,
}) => {
  const member = await newMember(browser, demoSite, 'editor')
  const laptop = await guestContext(browser)
  try {
    expect(await signInContext(laptop, member.email, member.password)).toBe(200)
    const there = await laptop.newPage()
    await there.goto('/pages')
    await expect(there.getByRole('heading', { level: 1 })).toHaveText('Страницы')

    const page = await member.context.newPage()
    await page.goto('/profile')
    const sessions = page.getByRole('region', { name: 'Входы' })
    await expect(sessions).toContainText('Кроме этого браузера, админка открыта ещё: 1.')
    await sessions.getByRole('button', { name: 'Выйти на других устройствах' }).click()
    const ask = page.getByRole('alertdialog', { name: 'Выйти на других устройствах?' })
    await expect(ask.getByRole('button', { name: 'Отмена' })).toBeFocused()
    await ask.getByRole('button', { name: 'Выйти на других устройствах' }).click()
    await expect(sessions.getByRole('status')).toContainText('завершено входов — 1')
    await expect(sessions).toContainText('Админка открыта только здесь.')

    // Тот браузер — на вход при первом же переходе, этот — работает
    await sidebar(there).section('Медиатека').click()
    await expect(there).toHaveURL(/\/login/)
    await page.reload()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Профиль')
  } finally {
    await laptop.close()
    await disablePerson(demoSite.id, member)
  }
})
