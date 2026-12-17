import { expect, test } from '@playwright/test'
import { separateClientIps } from './client-ip'

separateClientIps()

test.use({ storageState: { cookies: [], origins: [] } })

const testUrl = '/learn.html/courses/e2e-placement/test'

// Сценарий теста — один раз на телефоне (его же держат placement-page.test.tsx и
// placement.test.ts); на 1440 px — только раскладка вступления: кнопка справа от инструкции
test('гость проходит тест из двух частей на 375 px, вступление — и на 1440 px', async ({
  page,
}) => {
  const documentWidth = () =>
    page.locator('body').evaluate((body) => body.ownerDocument.documentElement.scrollWidth)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(testUrl)
  {
    const start = await page.getByRole('button', { name: 'Начать тест' }).boundingBox()
    const preview = await page.getByRole('figure', { name: 'Пример результата' }).boundingBox()
    const instructions = await page
      .getByRole('region', { name: 'Как проходит тест' })
      .boundingBox()
    if (!start || !preview || !instructions) {
      throw new Error('Вступление на 1440 px должно быть видно целиком')
    }
    expect(preview.y).toBeGreaterThan(start.y)
    expect(start.x).toBeGreaterThan(instructions.x + instructions.width)
    expect(start.y).toBeLessThan(instructions.y)
    expect(await documentWidth()).toBeLessThanOrEqual(1440)
  }

  const width = 375
  await page.setViewportSize({ width, height: 900 })
  await page.goto(testUrl)
  const heading = page.getByRole('heading', { name: 'Тест уровня' })
  const start = page.getByRole('button', { name: 'Начать тест' })
  const preview = page.getByRole('figure', { name: 'Пример результата' })
  await expect(
    preview
      .getByRole('list', { name: 'Шкала уровней' })
      .getByRole('listitem')
      .filter({ hasText: 'A1' }),
  ).toHaveAttribute('aria-current', 'step')
  await expect(page.getByText(/узнайте, с какого урока начать/)).toBeVisible()
  await expect(page.getByText(/Можно без регистрации/)).toBeVisible()
  await expect(page.getByText('наушники или колонки')).toHaveCount(0)
  const startBox = await start.boundingBox()
  const previewBox = await preview.boundingBox()
  const instructionsBox = await page
    .getByRole('region', { name: 'Как проходит тест' })
    .boundingBox()
  if (!startBox || !previewBox || !instructionsBox)
    throw new Error('Вступление должно быть видно целиком по ширине')
  expect(previewBox.y).toBeGreaterThan(startBox.y)
  expect(startBox.y).toBeGreaterThan(instructionsBox.y)
  await expect(page.getByText('Меню', { exact: true })).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Кабинет ученика' })).toBeHidden()
  expect(await documentWidth()).toBeLessThanOrEqual(width)
  await expect(heading).toBeFocused()
  await expect(heading).toHaveCSS('outline-style', 'none')
  await page.keyboard.press('Tab')
  await expect(start).toBeFocused()
  await expect(start).toHaveCSS('outline-style', 'solid')
  await page.keyboard.press('Enter')
  const progress = page.getByRole('list', { name: 'Части теста' })
  await expect(progress.getByRole('listitem').filter({ hasText: 'Лексика' })).toHaveAttribute(
    'data-state',
    'ahead',
  )
  await expect(page.getByRole('navigation', { name: 'Кабинет ученика' })).toBeHidden()
  await expect(progress.locator('[aria-current="step"]')).toContainText('Грамматика')
  expect(await documentWidth()).toBeLessThanOrEqual(width)

  for (let number = 1; number <= 8; number++) {
    await expect(page.getByText(new RegExp(`вопрос ${number} из 8`))).toBeVisible()
    await page.keyboard.press('4')
    await expect(page.getByRole('radio', { name: 'goes', exact: true })).toBeChecked()
    await page.getByRole('button', { name: 'Ответить', exact: true }).click()
  }
  await expect(page.getByRole('heading', { name: 'Часть «Грамматика» завершена' })).toBeVisible()
  await expect(progress.getByRole('listitem').filter({ hasText: 'Грамматика' })).toHaveAttribute(
    'data-state',
    'done',
  )
  await expect(page.getByText(/Дальше — лексика. 8 вопросов, около 3 минут/)).toBeVisible()
  await expect(page.getByRole('heading', { name: /Ваш уровень/ })).toHaveCount(0)
  await page.getByRole('button', { name: 'Начать часть 2' }).click()
  await expect(progress.locator('[aria-current="step"]')).toContainText('Лексика')
  for (let number = 1; number <= 8; number++) {
    await expect(page.getByText(new RegExp(`вопрос ${number} из 8`))).toBeVisible()
    await page.getByRole('button', { name: 'Не знаю' }).click()
  }

  await expect(page.getByRole('heading', { name: 'Ваш уровень — A1' })).toBeVisible()
  const scale = page.getByRole('list', { name: 'Шкала уровней' })
  await expect(scale.locator('[aria-current="step"]')).toContainText('A1')
  await expect(page.getByRole('link', { name: 'К программе курса' })).toHaveAttribute(
    'href',
    '/learn.html/courses/e2e-placement',
  )
  const grammar = page.getByRole('region', { name: 'Грамматика' })
  const vocabulary = page.getByRole('region', { name: 'Лексика' })
  await expect(grammar.getByText('Уровень B1', { exact: true })).toBeVisible()
  await expect(grammar.getByText(/Уверенно: Present Simple/)).toBeVisible()
  await expect(vocabulary.getByText('Уровень A1', { exact: true })).toBeVisible()
  await expect(vocabulary.getByText('Эта часть слабее — начните с неё')).toBeVisible()
  await expect(vocabulary.getByText(/Путались: Еда и покупки/)).toBeVisible()
  expect(await documentWidth()).toBeLessThanOrEqual(width)
  await page.getByText('Разбор ответов', { exact: true }).click()
  await expect(
    page.getByRole('region', { name: 'Ответы по частям' }).getByRole('heading', { level: 3 }),
  ).toHaveText(['Грамматика', 'Лексика'])

  await page.getByRole('button', { name: 'Пройти тест ещё раз' }).click()
  await expect(page.getByText(/вопрос 1 из 8/)).toBeVisible()
  await page.getByRole('button', { name: 'Не знаю' }).click()
  await expect(page.getByText(/вопрос 2 из 8/)).toBeVisible()
  await page.reload()
  await expect(heading).toBeVisible()
  await expect(start).toBeVisible()
  await page.getByRole('link', { name: 'Посмотреть результат' }).click()
  await expect(page.getByRole('heading', { name: 'Ваш уровень — A1' })).toBeVisible()
  await expect(scale.locator('[aria-current="step"]')).toContainText('A1')
  await expect(grammar.getByText('Уровень B1', { exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Пройти тест ещё раз' })).toHaveAttribute(
    'href',
    testUrl,
  )
})
