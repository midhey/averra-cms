import { expect, test } from '@playwright/test'

test.use({ storageState: { cookies: [], origins: [] } })

test('ученик без входа проходит урок, сохраняет прогресс и получает результат теста', async ({
  page,
  request,
}) => {
  await page.goto('/learn.html')
  await expect(page.getByRole('heading', { name: 'Мои курсы' })).toBeVisible()
  await page.getByRole('link', { name: 'Английский для начинающих' }).click()
  await page.getByRole('link', { name: 'Знакомство', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Знакомство' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Завершить урок' })).toBeDisabled()
  await page.getByRole('radio', { name: 'I', exact: true }).check()
  await page.getByRole('button', { name: 'Проверить', exact: true }).click()
  await page.getByRole('button', { name: 'Завершить урок' }).click()
  await expect(page.getByRole('heading', { name: 'Урок завершён' })).toBeVisible()
  await page.getByRole('link', { name: 'К оглавлению' }).click()
  await page.reload()
  await expect(page.getByRole('link', { name: /Знакомство.*Пройден.*100%/ })).toBeVisible()

  await page.getByRole('link', { name: /Разговор в классе.*Закрыт/ }).click()
  await expect(page.getByText('Урок откроется, когда преподаватель даст доступ.')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Войти в кабинет' })).toBeVisible()
  await expect(page.getByText('Текст закрытого задания')).toHaveCount(0)
  const locked = await request.get('/api/learn/app/courses/e2e-english/lessons/locked')
  expect(locked.status()).toBe(403)
  expect(await locked.json()).toEqual({
    error: { code: 'forbidden', message: expect.stringContaining('Урок закрыт') },
  })

  await page.getByRole('link', { name: 'Словарь' }).click()
  await page.getByRole('button', { name: 'Повторить слова' }).click()
  await expect(page.getByRole('heading', { name: 'student' })).toBeVisible()
  await page.getByRole('button', { name: 'Показать ответ' }).click()
  await page.getByRole('button', { name: /^Помню/ }).click()
  await expect(page.getByRole('heading', { name: 'Повторение завершено' })).toBeVisible()

  await page.getByRole('link', { name: 'Курсы', exact: true }).click()
  await page.getByRole('link', { name: 'Узнать свой уровень' }).click()
  await page.getByRole('button', { name: 'Начать тест' }).click()
  await page.getByRole('radio', { name: 'are', exact: true }).check()
  await page.getByRole('button', { name: 'Ответить' }).click()
  await expect(page.getByRole('heading', { name: /Твой уровень — [ABC][12]/ })).toBeVisible()
  await expect(page.getByText(/Верных ответов: 1 из 1/)).toBeVisible()
  await page.reload()
  await page.getByRole('link', { name: /Последний результат/ }).click()
  await expect(page.getByRole('heading', { name: /Твой уровень — [ABC][12]/ })).toBeVisible()
})
