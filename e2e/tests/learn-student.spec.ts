import { fileURLToPath } from 'node:url'
import { expect, type Page, test } from '@playwright/test'
import { ownerStateFile, urls } from '../urls'
import { clientIp, separateClientIps } from './client-ip'
import { waitForMail } from './mailbox'

separateClientIps()

test.use({ storageState: { cookies: [], origins: [] } })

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
      await page.screenshot({ path: testInfo.outputPath(`lesson-outline-${width}.png`) })
    }
  })
})

async function enterLearn(page: Page, email: string, after?: string) {
  await page.goto(`${urls.admin}/learn.html/login`)
  await page.getByLabel('Электронная почта').fill(email)
  await page.getByRole('button', { name: 'Получить код' }).click()
  const mail = await waitForMail(email, 'Код входа', after)
  const code = mail.text.match(/^\d{6}$/m)?.[0]
  if (!code) throw new Error('В письме нет кода входа')
  await page.getByLabel('Код из письма').fill(code)
  if (!after) await page.getByRole('checkbox', { name: /согласен на обработку/ }).check()
  await page.getByRole('button', { name: 'Войти по коду' }).click()
  await expect(page.getByRole('heading', { name: 'Мой аккаунт' })).toBeVisible()
  await expect(page.getByText(email, { exact: true })).toBeVisible()
  return mail.createdAt
}

test('прогресс ученика виден на втором устройстве, владелец открывает закрытый юнит', async ({
  page,
  browser,
}) => {
  const email = 'learn-sync@e2e.test'
  const firstCode = await enterLearn(page, email)
  await page.getByRole('link', { name: 'Курсы', exact: true }).click()
  await page.getByRole('link', { name: 'Открыть курс: Английский для начинающих' }).click()
  await page.getByRole('link', { name: /^Знакомство/ }).click()
  await page.getByRole('radio', { name: 'I', exact: true }).check()
  await page.getByRole('button', { name: 'Проверить', exact: true }).first().click()
  await page.getByRole('textbox', { name: 'Пропущенное слово' }).fill('am')
  await page.getByRole('button', { name: 'Проверить', exact: true }).click()
  await page.getByRole('button', { name: 'Завершить урок' }).click()
  await expect(page.getByRole('heading', { name: 'Урок завершён' })).toBeVisible()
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
    await enterLearn(second, email, firstCode)
    await second.getByRole('link', { name: 'Курсы', exact: true }).click()
    await second.getByRole('link', { name: 'Открыть курс: Английский для начинающих' }).click()
    await expect(second.getByRole('link', { name: /Знакомство.*Пройден.*100%/ })).toBeVisible()
    await expect(
      second.getByRole('article', { name: 'Разговорная практика' }).getByText('Закрыт'),
    ).toBeVisible()
    await second.goto('/learn.html/courses/e2e-english/lessons/locked')
    await expect(second.getByText('Урок откроется, когда преподаватель даст доступ.')).toBeVisible()

    const admin = await owner.newPage()
    await admin.goto('/students')
    await admin.getByRole('link', { name: new RegExp(email) }).click()
    await expect(
      admin.getByRole('region', { name: 'Прогресс', exact: true }).getByText(/^1\s+из\s/),
    ).toBeVisible()
    await admin.getByLabel('Курс', { exact: true }).selectOption('e2e-english')
    await admin.getByLabel('Что открыть').selectOption('unit')
    await admin.getByLabel('Юнит', { exact: true }).selectOption('closed-unit')
    await admin.getByRole('radio', { name: 'Бессрочно' }).check()
    await admin.getByRole('button', { name: 'Открыть доступ' }).click()
    await expect(admin.getByText('Доступ выдан.')).toBeVisible()

    await second.reload()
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
    await expect(page.getByText('Верно.', { exact: true })).toBeVisible()

    await admin.getByRole('link', { name: courseTitle, exact: true }).click()
    await publishUnit()
    // Из урока к оглавлению ведёт ссылка с названием курса в шапке урока.
    await page.getByRole('link', { name: courseTitle, exact: true }).click()
    await page.reload()
    const closedUnit = page.getByRole('article', { name: unitTitle })
    await expect(closedUnit.getByText('Закрыт')).toBeVisible()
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
