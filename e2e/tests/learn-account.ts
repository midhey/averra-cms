import { expect, type Page } from '@playwright/test'
import { waitForMail } from './mailbox'

export async function requestLearnCode(page: Page, email: string) {
  await page.getByLabel('Электронная почта').fill(email)
  await page.getByRole('button', { name: 'Получить код' }).click()
  await expect(page.getByRole('heading', { name: 'Код из письма' })).toBeVisible()
}

export async function enterLearnCode(page: Page, email: string, after?: string) {
  const mail = await waitForMail(email, 'Код входа', after)
  const code = mail.text.match(/^\d{6}$/m)?.[0]
  if (!code) throw new Error('В письме нет кода входа')
  await expect(page.getByLabel('Как к вам обращаться')).toHaveCount(0)
  await expect(page.getByRole('checkbox', { name: /согласие на обработку/ })).toHaveCount(0)
  await page.getByLabel('Код из письма').fill(code)
  await page.getByRole('button', { name: 'Войти', exact: true }).click()
  return mail.createdAt
}

export async function completeLearnRegistration(page: Page) {
  await expect(page.getByRole('heading', { name: 'Новый ученик' })).toBeVisible()
  await page.getByRole('checkbox', { name: /согласие на обработку/ }).check()
  await page.getByRole('button', { name: 'Создать кабинет' }).click()
}
