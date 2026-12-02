import type { Locator } from '@playwright/test'
import { editor, expect, sites, test } from './fixtures'

async function bounds(locator: Locator) {
  // boundingBox не ждёт: после перехода по ссылке экран может перерисоваться между шагами
  await expect(locator).toBeVisible()
  const box = await locator.boundingBox()
  if (!box) throw new Error('Не удалось измерить видимую область')
  return box
}

test('список и карточка ученика делят широкую область, на телефоне карточка открывается отдельно', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1920, height: 1000 })
  await page.goto('/students')
  await page.getByRole('searchbox', { name: 'Имя или почта ученика' }).fill('overview-expiring')
  const list = page.getByRole('region', { name: 'Список учеников' })
  // Поиск применяется с задержкой: ждём отфильтрованный список, иначе экран перерисуется посреди замера
  await expect(list.getByRole('heading', { name: 'Ученики · 1' })).toBeVisible()
  await list.getByRole('link', { name: /overview-expiring@e2e.test/ }).click()
  const detail = page.getByRole('complementary', { name: 'Ученик с истекающим доступом' })
  await expect(detail).toBeVisible()
  await expect(async () => {
    const main = await bounds(page.getByRole('main'))
    const table = await bounds(list.getByRole('table', { name: 'Список учеников' }))
    const card = await bounds(detail)
    expect(card.y).toBeLessThan(table.y + table.height)
    expect(card.x).toBeGreaterThanOrEqual(table.x + table.width)
    expect(card.width).toBeGreaterThan(main.width * 0.32)
    expect(table.width + card.width).toBeGreaterThan(main.width * 0.9)
  }).toPass()

  await page.setViewportSize({ width: 390, height: 844 })
  await expect(list).toBeHidden()
  await expect(detail).toBeVisible()
  await page.getByRole('link', { name: 'К списку учеников' }).click()
  await expect(list).toBeVisible()
  await expect(detail).toBeHidden()
})

test('редактор страницы растягивает предпросмотр и сохраняет текст из развёрнутого поля', async ({
  page,
  demoSite,
}) => {
  const slug = 'workbench-text'
  const title = 'Порядок работы с материалами'
  expect(
    (
      await sites[':siteId'].pages.$post({
        param: { siteId: demoSite.id },
        json: { slug, title },
      })
    ).status,
  ).toBe(201)
  expect(
    (
      await sites[':siteId'].pages[':slug'].$put({
        param: { siteId: demoSite.id, slug },
        json: {
          title,
          content: { blocks: [{ type: 'text', id: 'body', props: { body: 'Короткий текст' } }] },
        },
      })
    ).status,
  ).toBe(200)

  await page.setViewportSize({ width: 1920, height: 1000 })
  const ed = editor(page)
  await ed.open(slug)
  const main = page.getByRole('main')
  const preview = page.getByRole('region', { name: 'Предпросмотр', exact: true })
  await expect(ed.device('Компьютер')).toBeChecked()
  await expect(ed.previewFrame).toHaveCSS('transform', 'none')
  const regularWidth = (await bounds(ed.previewFrame)).width
  await preview.getByRole('button', { name: 'Развернуть предпросмотр' }).click()
  await expect(ed.blockList).toBeHidden()
  await expect(ed.inspector).toBeHidden()
  const expandedWidth = (await bounds(ed.previewFrame)).width
  expect(expandedWidth).toBeGreaterThan((await bounds(main)).width * 0.9)
  expect(expandedWidth).toBeGreaterThan(regularWidth)
  await preview.getByRole('button', { name: 'Свернуть предпросмотр' }).click()
  await expect(ed.blockList).toBeVisible()

  const field = ed.field('Текст')
  const initialHeight = (await bounds(field)).height
  await field.fill('Абзац о порядке работы.\n\n'.repeat(14).trim())
  await expect.poll(async () => (await bounds(field)).height).toBeGreaterThan(initialHeight)
  expect((await bounds(field)).height).toBeLessThanOrEqual(321)
  const expand = ed.inspector.getByRole('button', { name: 'Развернуть Текст', exact: true })
  await expand.click()
  const dialog = page.getByRole('dialog', { name: 'Редактирование текста' })
  const text = dialog.getByLabel('Текст', { exact: true })
  await expect(text).toBeFocused()
  expect((await bounds(text)).width).toBeGreaterThan((await bounds(main)).width * 0.9)
  const draft = '## Материалы\n\nОткройте нужный раздел.\n\n- Сохраните памятку'
  await text.fill(draft)
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(expand).toBeFocused()
  await expect(field).toHaveValue(draft)
  await expect(ed.preview.getByRole('heading', { name: 'Материалы' })).toBeVisible()
  await ed.saveButton.click()
  await expect(ed.status).toContainText('Черновик сохранён')
  await page.reload()
  await expect(field).toHaveValue(draft)
})

test('предпросмотр урока занимает рабочую область и возвращает поля текущего блока', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1920, height: 1000 })
  await page.goto('/courses/e2e-english/lessons/open')
  const outline = page.getByRole('navigation', { name: 'Состав урока' })
  await outline.getByRole('button', { name: /^Теория/ }).click()
  const inspector = page.getByRole('complementary', { name: 'Поля редактора' })
  const theory = inspector.getByRole('textbox', { name: 'Текст' })
  await expect(inspector.getByRole('button', { name: 'Заголовок', exact: true })).toBeVisible()
  const value = await theory.inputValue()
  const preview = page.getByRole('region', { name: 'Предпросмотр урока' })
  await expect(preview.getByRole('radio', { name: 'Компьютер' })).toBeChecked()
  await preview.getByRole('button', { name: 'Развернуть предпросмотр' }).click()
  await expect(outline).toBeHidden()
  await expect(inspector).toBeHidden()
  expect((await bounds(preview)).width).toBeGreaterThan(
    (await bounds(page.getByRole('main'))).width * 0.9,
  )
  await preview.getByRole('button', { name: 'Свернуть предпросмотр' }).click()
  await expect(theory).toHaveValue(value)
})
