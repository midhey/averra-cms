import { LearnPlacementDraft } from '@averra/schema'
import { expect, test } from '@playwright/test'
import { attachShot } from './shots'

const widths = [390, 1366, 1920] as const

// Сценарий оглавления и фильтров — по разу (логику держат CourseTree.test.tsx и
// PlacementScreen.test.tsx), по ширинам — только раскладка: уровни видны, ничего не уезжает вбок
test('оглавление показывает все уровни курса на 390, 1366 и 1920 px', async ({
  page,
}, testInfo) => {
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/courses/e2e-english')
    if (width === 390) {
      const levels = page.getByRole('combobox', { name: 'Уровень', exact: true })
      await expect(levels.getByRole('option')).toHaveCount(6)
      await levels.selectOption('c2')
      await expect(page.getByText('Здесь пока нет юнитов.')).toBeVisible()
      await levels.selectOption('a2')
    } else {
      const levels = page.getByRole('tablist', { name: 'Уровни' })
      await expect(levels.getByRole('tab')).toHaveText([
        'A1 · 2',
        'A2 · 1',
        'B1 · 0',
        'B2 · 0',
        'C1 · 0',
        'C2 · 0',
      ])
      expect(await levels.evaluate((el) => el.scrollWidth)).toBeLessThanOrEqual(
        await levels.evaluate((el) => el.clientWidth),
      )
      if (width === 1366) {
        await levels.getByRole('tab', { name: /^C2/ }).click()
        await expect(page.getByText('Здесь пока нет юнитов.')).toBeVisible()
      }
      await levels.getByRole('tab', { name: /^A2/ }).click()
    }
    await expect(page.getByRole('link', { name: 'Как спросить дорогу', exact: true })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Банк вопросов теста уровня' })).toBeVisible()
    expect(await page.locator('html').evaluate((el) => el.scrollWidth)).toBeLessThanOrEqual(width)
    await attachShot(testInfo, `оглавление-${width}`, page)
  }

  // Курс без теста уровня: банка нет, модули — список на телефоне и вкладки на компьютере
  for (const width of [390, 1366] as const) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/courses/e2e-photo')
    await expect(page.getByRole('link', { name: 'Банк вопросов теста уровня' })).toHaveCount(0)
    if (width === 390) {
      await page.getByRole('combobox', { name: 'Модуль' }).selectOption('practice')
    } else {
      await page.getByRole('tab', { name: /^Практика/ }).click()
    }
    await expect(page.getByRole('link', { name: 'Вечерний кадр', exact: true })).toBeVisible()
  }
})

test('банк ищет и фильтрует вопросы; раскладка на 390, 1366 и 1920 px', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: widths[0], height: 900 })
  const prompt = `Точный вопрос для проверки: ${'длинноесловобезпробелов'.repeat(35)}`
  await page.route('**/api/sites/*/learn/courses/e2e-placement/placement', async (route) => {
    const response = await route.fetch()
    const result = await response.json()
    const { questions } = LearnPlacementDraft.parse({ questions: result.draft })
    await route.fulfill({
      response,
      json: {
        ...result,
        draft: questions.map((item, index) => (index === 0 ? { ...item, prompt } : item)),
      },
    })
  })

  await page.goto('/courses/e2e-placement')
  await page.getByRole('link', { name: 'Банк вопросов теста уровня' }).click()
  const filters = page.getByRole('region', { name: 'Вопросы', exact: true })
  await expect(filters.getByRole('status')).toHaveText('Найдено 16 из 16')
  await filters.getByRole('combobox', { name: 'Часть' }).selectOption('vocabulary')
  await filters.getByRole('combobox', { name: 'Уровень' }).selectOption('A2')
  await expect(filters.getByRole('status')).toHaveText('Найдено 0 из 16')
  await filters.getByRole('combobox', { name: 'Уровень' }).selectOption('A1')
  await filters.getByRole('combobox', { name: 'Тема' }).selectOption('Еда и покупки')
  await expect(filters.getByRole('status')).toHaveText('Найдено 8 из 16')
  await filters.getByRole('searchbox', { name: 'Поиск по тексту вопроса' }).fill(' ТОЧНЫЙ ')
  await expect(filters.getByRole('status')).toHaveText('Найдено 1 из 16')
  const question = filters.getByTitle(prompt)
  const list = filters.getByRole('list', { name: 'Вопросы теста уровня' })
  // Длинный вопрос — многоточием, список не уезжает вбок ни на одной ширине
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 })
    await expect(question).toHaveCSS('text-overflow', 'ellipsis')
    expect(await question.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true)
    expect(await list.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  }
  await question.click()
  await expect(page.getByRole('textbox', { name: 'Текст вопроса' })).toHaveValue(prompt)
  const table = page.getByRole('table', { name: 'Вопросы по частям и уровням' })
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 })
    const captionFillsTable = await table.locator('caption').evaluate((caption) => {
      const table = caption.closest('table')
      return table && caption.getBoundingClientRect().width >= table.clientWidth - 1
    })
    expect(captionFillsTable, `подпись таблицы на ${width} px`).toBe(true)
    expect(await page.locator('html').evaluate((el) => el.scrollWidth)).toBeLessThanOrEqual(width)
    await attachShot(testInfo, `банк-вопросов-${width}`, page)
  }
  await filters.getByRole('button', { name: 'Сбросить' }).click()
  await expect(filters.getByRole('status')).toHaveText('Найдено 16 из 16')
})

test('справа на экране курса карточки остаются на экране при прокрутке оглавления', async ({
  page,
}) => {
  // Низкое окно: оглавление длиннее экрана и прокручивается
  await page.setViewportSize({ width: 1366, height: 400 })
  await page.goto('/courses/e2e-english')
  const aside = page.locator('aside').filter({ hasText: 'Новые уроки с ИИ' })
  await expect(aside).toBeVisible()
  const top = (await aside.boundingBox())?.y ?? 0
  const room = Number(
    await page.evaluate('document.documentElement.scrollHeight - window.innerHeight'),
  )
  // Почти до конца: без закрепления колонка ушла бы выше окна, а конец раскладки её ещё не
  // поджимает (у самого низа закреплённая колонка уходит вместе с раскладкой — так и задумано)
  const scroll = room - 60
  expect(scroll).toBeGreaterThan(top)
  await page.evaluate(`window.scrollTo(0, ${scroll})`)
  await expect(async () => {
    const box = await aside.boundingBox()
    if (!box) throw new Error('Не удалось измерить карточки курса')
    expect(box.y).toBeGreaterThanOrEqual(0)
    expect(box.y).toBeLessThan(40)
    expect(box.y + box.height).toBeLessThanOrEqual(400)
  }).toPass()
})
