import { expect, test } from '@playwright/test'

test('обзор меняет данные за период и открывает нужную группу учеников', async ({ page }) => {
  await page.goto('/')
  const learning = page.getByRole('list', { name: 'Обучение' })
  await expect(learning.getByRole('link').first()).toHaveText('Статистика')
  await learning.getByRole('link', { name: 'Статистика' }).click()
  await expect(page).toHaveURL(/\/learn\/overview/)
  await expect(page.getByRole('heading', { name: 'Статистика', exact: true })).toBeVisible()
  await page.getByLabel('Курс', { exact: true }).selectOption('e2e-overview')

  const dropOff = page.getByRole('region', { name: 'Где ученики останавливаются' })
  const table = dropOff.getByRole('table')
  await dropOff.getByRole('button', { name: 'Таблицей' }).click()
  await expect(table.getByRole('cell', { name: 'Дошли 2 из 2' })).toBeVisible()
  await page.getByRole('radio', { name: '7 дней' }).check()
  await expect(page).toHaveURL(/period=7d/)
  await dropOff.getByRole('button', { name: 'Таблицей' }).click()
  await expect(table.getByRole('cell', { name: 'Дошли 1 из 1' })).toBeVisible()

  const contacts = page.getByRole('region', { name: 'Кому написать' })
  await contacts.getByRole('link', { name: /Доступ кончается за 7 дней/ }).click()
  await expect(page).toHaveURL(/\/students\?.*filter=expiring/)
  const search = new URL(page.url()).searchParams
  expect(search.get('course')).toBe('e2e-overview')
  expect(search.get('period')).toBe('7d')
  const students = page.getByRole('table', { name: 'Список учеников' })
  await expect(students.getByText('overview-expiring@e2e.test', { exact: true })).toBeVisible()
  await expect(students.getByText('overview-earlier@e2e.test', { exact: true })).toHaveCount(0)
})
