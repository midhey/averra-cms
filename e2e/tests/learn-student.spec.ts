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
  await page.getByRole('link', { name: 'Английский для начинающих' }).click()
  await page.getByRole('link', { name: 'Знакомство', exact: true }).click()
  await page.getByRole('radio', { name: 'I', exact: true }).check()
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
    await second.getByRole('link', { name: 'Английский для начинающих' }).click()
    await expect(second.getByRole('link', { name: /Знакомство.*Пройден.*100%/ })).toBeVisible()
    await second.getByRole('link', { name: /Разговор в классе.*Закрыт/ }).click()
    await expect(second.getByText('Урок откроется, когда преподаватель даст доступ.')).toBeVisible()

    const admin = await owner.newPage()
    await admin.goto('/students')
    await admin.getByRole('link', { name: email }).click()
    await expect(
      admin.getByRole('region', { name: 'Прогресс по курсам' }).getByText('1 из 2'),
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
