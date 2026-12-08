import { expect, test } from '@playwright/test'
import { separateClientIps } from './client-ip'

separateClientIps()

test.use({ storageState: { cookies: [], origins: [] } })

for (const width of [375, 1440]) {
  test(`гость проходит тест из двух частей при ширине ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/learn.html/courses/e2e-placement/test')
    const documentWidth = () =>
      page.locator('body').evaluate((body) => body.ownerDocument.documentElement.scrollWidth)
    const heading = page.getByRole('heading', { name: 'Тест уровня' })
    const start = page.getByRole('button', { name: 'Начать тест' })
    const preview = page.getByRole('figure', { name: 'Пример результата' })
    await expect(
      preview
        .getByRole('list', { name: 'Шкала уровней' })
        .getByRole('listitem')
        .filter({ hasText: 'A1' }),
    ).toHaveAttribute('aria-current', 'step')
    await expect(page.getByText('Английский по навыкам · A1–A2')).toBeVisible()
    await expect(page.getByText('Можно без регистрации')).toBeVisible()
    await expect(page.getByText('Наушники или колонки')).toHaveCount(0)
    const startBox = await start.boundingBox()
    const previewBox = await preview.boundingBox()
    const instructionsBox = await page
      .getByRole('region', { name: 'Как проходит тест' })
      .boundingBox()
    if (!startBox || !previewBox || !instructionsBox)
      throw new Error('Вступление должно быть видно целиком по ширине')
    expect(previewBox.y).toBeGreaterThan(startBox.y)
    if (width === 375) {
      expect(startBox.y).toBeGreaterThan(instructionsBox.y)
      await expect(page.getByText('Меню', { exact: true })).toBeVisible()
      await expect(page.getByRole('navigation', { name: 'Кабинет ученика' })).toBeHidden()
    } else {
      expect(startBox.x).toBeGreaterThan(instructionsBox.x + instructionsBox.width)
      expect(startBox.y).toBeLessThan(instructionsBox.y)
    }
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
      await expect(page.getByText(new RegExp(`Вопрос ${number} из 8`))).toBeVisible()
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
    await expect(page.getByRole('heading', { name: /Твой уровень/ })).toHaveCount(0)
    await page.getByRole('button', { name: 'Начать часть 2' }).click()
    await expect(progress.locator('[aria-current="step"]')).toContainText('Лексика')
    for (let number = 1; number <= 8; number++) {
      await expect(page.getByText(new RegExp(`Вопрос ${number} из 8`))).toBeVisible()
      await page.getByRole('button', { name: 'Не знаю' }).click()
    }

    await expect(page.getByRole('heading', { name: 'Твой уровень — A1' })).toBeVisible()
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
    await expect(vocabulary.getByText('Эта часть слабее — начни с неё')).toBeVisible()
    await expect(vocabulary.getByText(/Путались: Еда и покупки/)).toBeVisible()
    expect(await documentWidth()).toBeLessThanOrEqual(width)
    await page.getByText('Разбор ответов', { exact: true }).click()
    await expect(
      page.getByRole('region', { name: 'Ответы по частям' }).getByRole('heading', { level: 3 }),
    ).toHaveText(['Грамматика', 'Лексика'])

    await page.getByRole('button', { name: 'Пройти тест ещё раз' }).click()
    await expect(page.getByText(/Вопрос 1 из 8/)).toBeVisible()
    await page.getByRole('button', { name: 'Не знаю' }).click()
    await expect(page.getByText(/Вопрос 2 из 8/)).toBeVisible()
    await page.reload()
    await expect(heading).toBeVisible()
    await expect(start).toBeVisible()
    await page.getByRole('link', { name: 'Последний результат · A1' }).click()
    await expect(page.getByRole('heading', { name: 'Твой уровень — A1' })).toBeVisible()
    await expect(scale.locator('[aria-current="step"]')).toContainText('A1')
    await expect(grammar.getByText('Уровень B1', { exact: true })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Пройти тест ещё раз' })).toHaveAttribute(
      'href',
      '/learn.html/courses/e2e-placement/test',
    )
  })
}
