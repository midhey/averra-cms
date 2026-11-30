import { fileURLToPath } from 'node:url'
import { expect, type Page, test } from '@playwright/test'
import { ownerStateFile, urls } from '../urls'
import { waitForMail } from './mailbox'

test.use({ storageState: { cookies: [], origins: [] } })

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

  const device = await browser.newContext({ baseURL: urls.admin })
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
    await admin.getByRole('link', { name: email }).click()
    await expect(
      admin.getByRole('region', { name: 'Прогресс по курсам' }).getByText('1 из 3'),
    ).toBeVisible()
    await admin.getByLabel('Выдать доступ к').selectOption('unit')
    await admin.getByLabel('Юнит', { exact: true }).selectOption('closed-unit')
    await admin.getByRole('button', { name: 'Выдать доступ' }).click()
    await expect(admin.getByText('Доступ выдан.')).toBeVisible()

    await second.reload()
    await expect(second.getByText('Текст закрытого задания')).toBeVisible()
  } finally {
    await device.close()
    await owner.close()
  }
})

test('автор публикует урок из админки, ученик видит урок и замок после закрытия юнита', async ({
  page,
  browser,
}) => {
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

  async function editUnitAccess(access: 'free' | 'locked') {
    await admin.getByRole('button', { name: `Настройки юнита «${unitTitle}»` }).click()
    const settings = admin.getByRole('dialog', { name: 'Настройки юнита' })
    await settings.getByLabel('Доступ к юниту').selectOption(access)
    await settings.getByRole('button', { name: 'Сохранить черновик' }).click()
    await expect(settings).toBeHidden()
    await admin.getByRole('button', { name: `Опубликовать юнит «${unitTitle}»` }).click()
    const confirm = admin.getByRole('alertdialog')
    await confirm.getByRole('button', { name: 'Опубликовать юнит' }).click()
    await expect(admin.getByText('Изменения сохранены.')).toBeVisible()
  }

  try {
    await admin.goto('/')
    await admin.getByRole('link', { name: 'Курсы', exact: true }).click()
    await admin.getByRole('link', { name: courseTitle, exact: true }).click()
    await admin.getByRole('button', { name: 'Добавить юнит', exact: true }).click()
    const newUnit = admin.getByRole('dialog', { name: 'Добавить юнит' })
    await newUnit.getByLabel('Ключ юнита').fill(unitId)
    await newUnit.getByLabel('Название юнита').fill(unitTitle)
    await newUnit.getByRole('button', { name: 'Создать юнит' }).click()
    await expect(newUnit).toBeHidden()
    await editUnitAccess('free')

    await admin.getByRole('button', { name: unitTitle, exact: true }).click()
    await admin.getByRole('button', { name: 'Добавить урок', exact: true }).click()
    const newLesson = admin.getByRole('dialog', { name: 'Добавить урок' })
    await newLesson.getByLabel('Ключ урока').fill(`meeting-${suffix}`)
    await newLesson.getByLabel('Название урока').fill(lessonTitle)
    await newLesson.getByRole('button', { name: 'Создать черновик урока' }).click()
    await expect(admin.getByRole('heading', { name: lessonTitle })).toBeVisible()

    for (const type of [/^Выбор ответа/, /^Заполнить пропуск/]) {
      await admin.getByRole('button', { name: 'Добавить блок' }).click()
      await admin
        .getByRole('dialog', { name: 'Добавить блок' })
        .getByRole('button', { name: type })
        .click()
    }
    await admin.getByLabel('Задание', { exact: true }).fill('I ___ here.')
    await admin.getByRole('button', { name: 'Предпросмотр' }).click()
    const preview = admin.getByRole('dialog', { name: 'Предпросмотр урока' })
    await expect(preview.getByRole('heading', { name: lessonTitle })).toBeVisible()
    await preview.getByRole('radio', { name: 'am', exact: true }).check()
    await preview.getByRole('button', { name: 'Проверить', exact: true }).first().click()
    await expect(preview.getByText('Верно.', { exact: true })).toBeVisible()
    await preview.getByRole('button', { name: 'Закрыть' }).click()
    await admin.getByRole('button', { name: 'Опубликовать урок' }).click()
    await expect(admin.getByText('Урок опубликован.')).toBeVisible()

    await enterLearn(page, `learn-authoring-${suffix}@e2e.test`)
    await page.getByRole('link', { name: 'Курсы', exact: true }).click()
    await page.getByRole('link', { name: `Открыть курс: ${courseTitle}`, exact: true }).click()
    await page.getByRole('link', { name: new RegExp(lessonTitle) }).click()
    await expect(page.getByRole('heading', { name: lessonTitle })).toBeVisible()
    await expect(page.getByRole('textbox', { name: 'Пропущенное слово' })).toBeVisible()

    await admin.getByRole('link', { name: 'К оглавлению курса' }).click()
    await editUnitAccess('locked')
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
