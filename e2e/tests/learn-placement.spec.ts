import { expect, test } from '@playwright/test'
import { separateClientIps } from './client-ip'

separateClientIps()

test.use({ storageState: { cookies: [], origins: [] } })

for (const width of [375, 1440]) {
  test(`гость проходит тест из двух частей при ширине ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/learn.html/courses/e2e-placement/test')
    const heading = page.getByRole('heading', { name: 'Тест уровня' })
    const start = page.getByRole('button', { name: 'Начать тест' })
    await expect(heading).toBeFocused()
    await expect(heading).toHaveCSS('outline-style', 'none')
    await page.keyboard.press('Tab')
    await expect(start).toBeFocused()
    await expect(start).toHaveCSS('outline-style', 'solid')
    await page.keyboard.press('Enter')
    const progress = page.getByRole('list', { name: 'Части теста' })
    await expect(progress.getByRole('progressbar', { name: 'Грамматика' })).toHaveAttribute(
      'max',
      '8',
    )
    await expect(progress.getByRole('progressbar', { name: 'Лексика' })).toHaveAttribute(
      'value',
      '0',
    )
    expect(
      await page.locator('body').evaluate((body) => body.ownerDocument.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width)

    for (let number = 1; number <= 8; number++) {
      await expect(page.getByText(`Вопрос ${number}`, { exact: true })).toBeVisible()
      await page.keyboard.press('4')
      await expect(page.getByRole('radio', { name: 'goes', exact: true })).toBeChecked()
      await page.getByRole('button', { name: 'Ответить', exact: true }).click()
    }
    await expect(page.getByRole('heading', { name: 'Часть «Грамматика» завершена' })).toBeVisible()
    await expect(page.getByText(/Дальше — лексика. 8 вопросов, около 3 минут/)).toBeVisible()
    await expect(page.getByRole('heading', { name: /Твой уровень/ })).toHaveCount(0)
    await page.getByRole('button', { name: 'Начать часть 2' }).click()
    for (let number = 1; number <= 8; number++) {
      await expect(page.getByText(`Вопрос ${number}`, { exact: true })).toBeVisible()
      await page.getByRole('button', { name: 'Не знаю' }).click()
    }

    await expect(page.getByRole('heading', { name: 'Твой уровень — A1' })).toBeVisible()
    const grammar = page.getByRole('region', { name: 'Грамматика' })
    const vocabulary = page.getByRole('region', { name: 'Лексика' })
    await expect(grammar.getByText('Уровень B1', { exact: true })).toBeVisible()
    await expect(grammar.getByText(/Уверенно: Present Simple/)).toBeVisible()
    await expect(vocabulary.getByText('Уровень A1', { exact: true })).toBeVisible()
    await expect(vocabulary.getByText('Эта часть слабее — начни с неё')).toBeVisible()
    await expect(vocabulary.getByText(/Путались: Еда и покупки/)).toBeVisible()
    expect(
      await page.locator('body').evaluate((body) => body.ownerDocument.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width)
    await page.getByText('Разбор ответов', { exact: true }).click()
    await expect(page.getByRole('heading', { level: 3 })).toHaveText(['Грамматика', 'Лексика'])

    await page.reload()
    await page.getByRole('link', { name: 'Последний результат · A1' }).click()
    await expect(page.getByRole('heading', { name: 'Твой уровень — A1' })).toBeVisible()
    await expect(grammar.getByText('Уровень B1', { exact: true })).toBeVisible()
  })
}
