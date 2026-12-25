import { fileURLToPath } from 'node:url'
import { expect, type Page, test } from '@playwright/test'
import { ownerStateFile, urls } from '../urls'
import { clientIp, separateClientIps } from './client-ip'
import { completeLearnRegistration, enterLearnCode, requestLearnCode } from './learn-account'
import { openLessonPart } from './learn-lesson'
import { shot } from './shots'

separateClientIps()

// Действие без срока ждёт до таймаута теста (90 с), и в отчёте не видно, где встало: 15 с хватит
// любому шагу кабинета. Навигации нужен свой срок: Playwright ставит контексту navigationTimeout 0,
// и он приоритетнее actionTimeout, так что goto и reload без него ждали бы все 90 с. Трасса
// упавшей попытки — чтобы поймать редкое зависание в CI (выгружается и при зелёном повторе)
test.use({
  storageState: { cookies: [], origins: [] },
  actionTimeout: 15_000,
  navigationTimeout: 15_000,
  trace: 'retain-on-failure',
})

test.describe('Раскладка списка учеников', () => {
  test.use({ storageState: fileURLToPath(ownerStateFile) })

  test('на широком экране видны все столбцы, на телефоне строки становятся карточками', async ({
    page,
  }, info) => {
    const email = 'overview-expiring@e2e.test'
    await page.setViewportSize({ width: 1440, height: 960 })
    await page.goto(`/students?q=${email}`)
    const list = page.getByRole('group', { name: 'Список учеников', exact: true })
    const row = list.getByRole('row').filter({ hasText: email })
    const link = row.getByRole('link', { name: new RegExp(email) })
    const access = row.getByRole('cell').nth(1).locator('[title]')
    const card = page.getByRole('complementary', { name: 'Ученик с истекающим доступом' })

    for (const width of [1440, 1920, 375]) {
      const mobile = width === 375
      await page.setViewportSize({ width, height: mobile ? 812 : 960 })
      await expect(link).toBeVisible()
      await expect(row).toHaveCSS('display', mobile ? 'flex' : 'table-row')
      expect(await list.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
      await expect(access).toHaveCSS('white-space', 'nowrap')
      await expect(access).toHaveCSS('text-overflow', 'ellipsis')
      await expect(access).toHaveAttribute('title', /до /)
      if (!mobile) {
        await expect(link).toHaveAttribute('aria-current', /true|page/)
        await expect(row).toHaveCSS('box-shadow', 'none')
        await expect(card.getByRole('form', { name: 'Открыть доступ' })).toBeVisible()
      }
      await shot(page, info.outputPath(`students-${width}.png`), { fullPage: true })
    }
    await link.click()
    await expect(page.getByRole('link', { name: 'К списку учеников' })).toBeVisible()
    await expect(card.getByRole('form', { name: 'Открыть доступ' })).toBeVisible()
    await shot(page, info.outputPath('student-375.png'), { fullPage: true })
  })
})

test.describe('Состав урока в админке', () => {
  test.use({ storageState: fileURLToPath(ownerStateFile) })

  test('длинное объяснение не расширяет документ', async ({ page }, testInfo) => {
    const text = 'Проверим, что из наблюдений можно получить общее правило. '.repeat(22).trim()
    await page.route('**/api/sites/*/learn/courses/e2e-english/lessons/open', async (route) => {
      const response = await route.fetch()
      const lesson = await response.json()
      lesson.draft.blocks.unshift({ id: 'long-note', type: 'theory', props: { text } })
      await route.fulfill({ response, json: lesson })
    })
    await page.setViewportSize({ width: 390, height: 895 })
    await page.goto('/courses/e2e-english/lessons/open')
    await expect(page.getByRole('tab', { name: 'Состав', selected: true })).toBeVisible()
    const row = page
      .getByRole('navigation', { name: 'Состав урока' })
      .getByTitle(`Теория · ${text}`)
    await expect(row).toBeVisible()
    for (const width of [390, 1366, 1920]) {
      await page.setViewportSize({ width, height: 895 })
      await expect
        .poll(() =>
          page.evaluate<boolean>(
            'document.scrollingElement.scrollWidth <= document.scrollingElement.clientWidth',
          ),
        )
        .toBe(true)
      await row.scrollIntoViewIfNeeded()
      await shot(page, testInfo.outputPath(`lesson-outline-${width}.png`))
    }
  })
})

async function enterLearn(page: Page, email: string, after?: string) {
  await page.goto(`${urls.admin}/learn.html/login`)
  await requestLearnCode(page, email)
  const sentAt = await enterLearnCode(page, email, after)
  if (!after) await completeLearnRegistration(page)
  await expect(page.getByRole('heading', { name: 'Мой аккаунт' })).toBeVisible()
  await expect(page.getByText(email, { exact: true })).toBeVisible()
  return sentAt
}

test('регистрация по отдельному адресу, смена почты и аккаунт на телефоне', async ({
  page,
}, testInfo) => {
  test.slow()
  async function capture(name: string) {
    for (const width of [1920, 1366, 390]) {
      await page.setViewportSize({ width, height: 895 })
      expect(await page.locator('body').evaluate((body) => body.scrollWidth)).toBeLessThanOrEqual(
        width,
      )
      await shot(page, testInfo.outputPath(`${name}-${width}.png`))
    }
  }

  await page.goto('/learn.html/login')
  await expect(page.getByLabel('Электронная почта')).toBeVisible()
  await capture('learn-login')
  await page.getByRole('link', { name: 'Зарегистрироваться' }).click()
  await expect(page).toHaveURL(/\/learn\.html\/register$/)
  const address = page.getByLabel('Электронная почта')
  // Число элементов перед полем зависит от шапки темы, поэтому идём Tab до поля.
  const addressId = await address.getAttribute('id')
  const focused = async () => (await page.evaluate('document.activeElement?.id')) === addressId
  for (let key = 0; key < 10 && !(await focused()); key++) await page.keyboard.press('Tab')
  await expect(address).toBeFocused()
  await expect(address).toHaveCSS('outline-style', 'none')
  await expect(address.locator('..')).toHaveCSS('outline-style', 'solid')
  await page.getByRole('button', { name: 'Получить код' }).click()
  await expect(address).toHaveAttribute('aria-invalid', 'true')
  await expect(page.getByRole('alert')).toBeVisible()

  // Заполняем значение без события input, как это может сделать менеджер автозаполнения.
  // Строковая функция в locator.evaluate не вызывается, поэтому ищем поле по id.
  const field = `document.getElementById(${JSON.stringify(addressId)})`
  const floatingAboveValue = () =>
    page.evaluate(`(() => {
      const el = ${field}
      const label = el?.labels?.[0]
      return Boolean(
        el && label && label.getBoundingClientRect().bottom <= el.getBoundingClientRect().top,
      )
    })()`) as Promise<boolean>
  await page.evaluate(`${field}.value = "learn-autofill@e2e.test"`)
  await expect.poll(floatingAboveValue).toBe(true)
  const textZoom = await page.addStyleTag({ content: 'html { font-size: 200%; }' })
  await expect.poll(floatingAboveValue).toBe(true)
  expect(await page.locator('body').evaluate((body) => body.scrollWidth)).toBeLessThanOrEqual(390)
  await textZoom.evaluate((el) => el.remove())

  await requestLearnCode(page, 'learn-mistyped@e2e.test')
  const code = page.getByLabel('Код из письма')
  await expect(code).toBeFocused()
  await expect(page.getByRole('button', { name: 'Отправить код ещё раз' })).toBeDisabled()
  await code.fill('123')
  await page.getByRole('button', { name: 'Войти', exact: true }).click()
  await expect(code).toHaveAttribute('aria-invalid', 'true')
  await expect(page.getByRole('alert')).toHaveText('Введите шесть цифр из письма')
  await page.getByRole('button', { name: 'Изменить почту' }).click()
  await expect(address).toBeFocused()
  await expect(address).toHaveValue('learn-mistyped@e2e.test')

  // При повторе база прежняя: с тем же адресом шага «Новый ученик» уже не будет
  const email = `learn-register-${testInfo.retry}@e2e.test`
  await requestLearnCode(page, email)
  await expect(code).toHaveValue('')
  await expect(page.getByText(email, { exact: true })).toBeVisible()
  await capture('learn-code')
  await enterLearnCode(page, email)
  const heading = page.getByRole('heading', { name: 'Новый ученик' })
  await expect(heading).toBeFocused()
  await expect(heading).toHaveCSS('outline-style', 'none')
  const theme = await page.request.get('/api/learn/app/theme')
  expect(theme.ok()).toBe(true)
  const { account } = await theme.json()
  await expect(page.getByRole('link', { name: /^политике/ })).toHaveAttribute(
    'href',
    account.policyUrl,
  )
  await capture('learn-register')
  await page.getByLabel('Как к вам обращаться').fill('Анна')
  await completeLearnRegistration(page)

  await expect(page.getByText(email, { exact: true })).toBeVisible()
  await expect(
    page.getByRole('region', { name: 'Мой доступ' }).getByText('Бесплатные уроки').first(),
  ).toBeVisible()
  const menu = page.getByText('Меню', { exact: true })
  await menu.click()
  const profileLink = page
    .getByRole('navigation', { name: 'Кабинет ученика' })
    .getByRole('link', { name: 'Анна', exact: true })
  await expect(profileLink).toHaveAttribute('href', '/learn.html/profile')
  await expect(profileLink.locator('[aria-hidden="true"]')).toHaveText('А')
  await menu.click()
  await expect(page.getByRole('button', { name: 'Выйти', exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Скачать мои данные' })).toHaveCount(0)
  await capture('learn-account')
  await page.getByText('Мои данные и удаление аккаунта', { exact: true }).click()
  await expect(page.getByRole('link', { name: 'Скачать мои данные' })).toBeVisible()
  await expect(page.getByText(/Восстановить их нельзя/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Удалить аккаунт…' })).toBeVisible()
})

test('прогресс ученика виден на втором устройстве, владелец открывает закрытый юнит', async ({
  page,
  browser,
}, testInfo) => {
  test.slow()
  // Своя почта у каждой попытки: повтор после падения иначе встречает уже созданного ученика
  const email = `learn-sync-${testInfo.retry}@e2e.test`
  const firstCode = await enterLearn(page, email)
  await page.getByRole('link', { name: 'Курсы', exact: true }).click()
  await page.getByRole('link', { name: 'Открыть курс: Английский для начинающих' }).click()
  await page.getByRole('link', { name: /^Знакомство/ }).click()
  await openLessonPart(page, /^Упражнения/)
  await page.getByRole('radio', { name: 'I', exact: true }).check()
  await page.getByRole('button', { name: 'Проверить', exact: true }).first().click()
  await page.getByRole('textbox', { name: 'Пропущенное слово' }).fill('am')
  await page.getByRole('button', { name: 'Проверить', exact: true }).click()
  await page.locator('summary').filter({ hasText: 'В уроке ·' }).click()
  await page
    .getByRole('navigation', { name: 'Части урока' })
    .getByRole('link', { name: 'Что запомнить' })
    .click()
  await page.getByRole('button', { name: 'Завершить урок' }).click()
  await expect(page.getByRole('heading', { name: /^Урок (пройден|завершён)$/ })).toBeVisible()
  await expect
    .poll(async () => {
      const state = await page.request.get('/api/learn/app/me/state')
      if (!state.ok()) return undefined
      return (await state.json()).snapshot.state.courses['e2e-english']?.lessons.open?.score
    })
    .toBe(1)

  const device = await browser.newContext({ baseURL: urls.admin, extraHTTPHeaders: clientIp() })
  const owner = await browser.newContext({
    baseURL: urls.admin,
    storageState: fileURLToPath(ownerStateFile),
  })
  try {
    const second = await device.newPage()
    const secondCode = await enterLearn(second, email, firstCode)
    await second.getByRole('link', { name: 'Курсы', exact: true }).click()
    // Курс уже начат на первом устройстве — у карточки каталога действие «Продолжить»
    await second.getByRole('link', { name: 'Продолжить: Английский для начинающих' }).click()
    await expect(second.getByRole('link', { name: /Знакомство.*Пройден.*100%/ })).toBeVisible()
    await expect(
      second
        .getByRole('article', { name: 'Разговорная практика' })
        .getByText('Закрыт', { exact: true }),
    ).toBeVisible()
    await second.goto('/learn.html/courses/e2e-english/lessons/locked')
    await expect(second.getByText('Урок откроется, когда преподаватель даст доступ.')).toBeVisible()

    const admin = await owner.newPage()
    await admin.goto('/students')
    const studentLink = admin.getByRole('link', { name: new RegExp(email) })
    await studentLink.click()
    // До нажатия открыта карточка первого ученика списка: её прогресс бывает таким же
    await expect(studentLink).toHaveAttribute('aria-current', 'page')
    await expect(
      admin.getByRole('region', { name: 'Прогресс по курсам', exact: true }).locator('dd'),
    ).toHaveText(/^1\s+из\s/)
    await admin.getByLabel('Курс', { exact: true }).selectOption('e2e-english')
    await admin.getByLabel('Что открыть').selectOption('unit')
    await admin.getByLabel('Юнит', { exact: true }).selectOption('closed-unit')
    await admin.getByRole('radio', { name: 'Бессрочно' }).check()
    await admin.getByRole('button', { name: 'Открыть доступ' }).click()
    await expect(admin.getByText('Доступ выдан.')).toBeVisible()

    await second.reload()
    await expect(second.getByText('Текст закрытого задания')).toBeVisible()

    await second.getByRole('link', { name: 'Закрыть урок' }).click()
    await second.getByRole('banner').first().locator('a[href="/learn.html/profile"]').click()
    await second.getByRole('button', { name: 'Выйти', exact: true }).click()
    await expect(second).toHaveURL(/\/learn\.html\/?$/)
    const lockedLesson = `${urls.admin}/learn.html/courses/e2e-english/lessons/locked`
    await second.goto(lockedLesson)
    await second.getByRole('link', { name: 'Войти в кабинет' }).click()
    await requestLearnCode(second, email)
    await enterLearnCode(second, email, secondCode)
    await expect(second).toHaveURL(lockedLesson)
    await expect(second.getByText('Текст закрытого задания')).toBeVisible()
  } finally {
    await device.close()
    await owner.close()
  }
})

test('автор меняет правильный ответ из живого предпросмотра, публикует и закрывает юнит', async ({
  page,
  browser,
}) => {
  // Весь путь автора и ученика в одном сценарии: по две публикации урока и юнита, вход в кабинет
  test.slow()
  const suffix = Date.now()
  const unitId = `authoring-${suffix}`
  const unitTitle = 'Практика перед встречей'
  const lessonTitle = 'Как сказать, что всё готово'
  const courseTitle = 'Английский для начинающих'
  const owner = await browser.newContext({
    baseURL: urls.admin,
    storageState: fileURLToPath(ownerStateFile),
  })
  const admin = await owner.newPage()

  const unitAccess = admin.getByRole('switch', { name: `Доступ к юниту «${unitTitle}»` })
  const preview = admin.getByRole('region', { name: 'Предпросмотр урока' })

  async function publishUnit() {
    await admin.getByRole('button', { name: `Действия с юнитом «${unitTitle}»` }).click()
    await admin.getByRole('button', { name: 'Опубликовать юнит', exact: true }).click()
    await admin.getByRole('alertdialog').getByRole('button', { name: 'Опубликовать юнит' }).click()
    await expect(admin.getByText('Изменения сохранены.')).toBeVisible()
  }

  try {
    await admin.goto('/')
    await admin.getByRole('link', { name: 'Курсы', exact: true }).click()
    await admin.getByRole('link', { name: courseTitle, exact: true }).click()
    await admin.getByRole('button', { name: 'Добавить юнит' }).click()
    const newUnit = admin.getByRole('dialog', { name: 'Добавить юнит' })
    await newUnit.getByLabel('Ключ юнита').fill(unitId)
    await newUnit.getByLabel('Название юнита').fill(unitTitle)
    await newUnit.getByRole('button', { name: 'Создать юнит' }).click()
    await expect(newUnit).toBeHidden()
    await unitAccess.click()
    await expect(unitAccess).toBeChecked()
    await publishUnit()

    await admin.getByRole('button', { name: `Развернуть юнит «${unitTitle}»` }).click()
    await admin
      .getByRole('list', { name: `Уроки юнита «${unitTitle}»` })
      .locator('..')
      .getByRole('button', { name: 'Урок в юнит' })
      .click()
    const newLesson = admin.getByRole('dialog', { name: 'Добавить урок' })
    await newLesson.getByLabel('Ключ урока').fill(`meeting-${suffix}`)
    await newLesson.getByLabel('Название урока').fill(lessonTitle)
    await newLesson.getByRole('button', { name: 'Создать черновик урока' }).click()
    await expect(admin.getByLabel('Название урока')).toHaveValue(lessonTitle)
    await admin.getByRole('button', { name: 'Добавить блок или упражнение' }).click()
    await admin
      .getByRole('dialog', { name: 'Добавить блок' })
      .getByRole('button', { name: /^Выбор ответа/ })
      .click()
    await admin.getByLabel('Задание', { exact: true }).fill('She ___ here.')
    await expect(preview.getByRole('heading', { name: lessonTitle })).toBeVisible()
    await preview.getByRole('radio', { name: 'am', exact: true }).check()
    await preview.getByRole('button', { name: 'Проверить', exact: true }).click()
    await expect(preview.getByText('Верно.', { exact: true })).toBeVisible()
    await admin.getByRole('button', { name: 'Опубликовать урок' }).click()
    await expect(admin.getByText('Урок опубликован.')).toBeVisible()

    await admin.getByRole('link', { name: courseTitle, exact: true }).click()
    await unitAccess.click()
    await expect(unitAccess).not.toBeChecked()
    await admin.getByRole('button', { name: `Развернуть юнит «${unitTitle}»` }).click()
    await admin.getByRole('link', { name: lessonTitle, exact: true }).click()
    await preview.getByText('She ___ here.', { exact: true }).click()
    await expect(preview.getByText('Упражнение 1 · редактируется')).toBeVisible()
    await admin.getByRole('radio', { name: 'Правильный вариант 2' }).check()
    await preview.getByRole('radio', { name: 'is', exact: true }).check()
    await preview.getByRole('button', { name: 'Проверить', exact: true }).click()
    await expect(preview.getByText('Верно.', { exact: true })).toBeVisible()
    await admin.getByRole('button', { name: 'Опубликовать урок' }).click()
    await expect(admin.getByText('Урок опубликован.')).toBeVisible()

    await enterLearn(page, `learn-authoring-${suffix}@e2e.test`)
    await page.getByRole('link', { name: 'Курсы', exact: true }).click()
    await page.getByRole('link', { name: `Открыть курс: ${courseTitle}`, exact: true }).click()
    await page.getByRole('link', { name: new RegExp(lessonTitle) }).click()
    await expect(page.getByRole('heading', { name: lessonTitle })).toBeVisible()
    await page.getByRole('radio', { name: 'is', exact: true }).check()
    await page.getByRole('button', { name: 'Проверить', exact: true }).click()
    await expect(page.getByText('верно', { exact: true })).toBeVisible()

    await admin.getByRole('link', { name: courseTitle, exact: true }).click()
    await publishUnit()
    await page.getByRole('link', { name: 'Закрыть урок' }).click()
    await page.reload()
    const closedUnit = page.getByRole('article', { name: unitTitle })
    await expect(closedUnit.getByText('Закрыт', { exact: true })).toBeVisible()
    await expect(closedUnit.getByText(lessonTitle, { exact: true })).toBeVisible()
    await page.goto(`/learn.html/courses/e2e-english/lessons/meeting-${suffix}`)
    await expect(page.getByText('Урок откроется, когда преподаватель даст доступ.')).toBeVisible()
  } finally {
    try {
      const site = await owner.request.get('/api/site')
      expect(site.ok()).toBe(true)
      const { id } = await site.json()
      const removed = await owner.request.delete(
        `/api/sites/${id}/learn/courses/e2e-english/units/${unitId}`,
        { headers: { origin: urls.admin } },
      )
      expect([200, 404]).toContain(removed.status())
    } finally {
      await owner.close()
    }
  }
})
