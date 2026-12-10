import { fileURLToPath } from 'node:url'
import { expect, type Page, test } from '@playwright/test'
import { ownerStateFile, urls } from '../urls'
import { separateClientIps } from './client-ip'

separateClientIps()
test.use({ storageState: { cookies: [], origins: [] } })

const title = 'Формы глагола to be'
const article = '/grammar/e2e-to-be/'
const questions = '/grammar/e2e-to-be-questions/'
const course = '/learn.html/courses/e2e-english'
const admin = '/courses/e2e-english/reference'

async function checkViewportWidth(page: Page) {
  const { scrollWidth, clientWidth } = await page.locator('html').evaluate((element) => ({
    scrollWidth: element.scrollWidth,
    clientWidth: element.clientWidth,
  }))
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth)
}

function cardTops(page: Page, selector: string) {
  return page
    .locator(selector)
    .evaluateAll((cards) => cards.map((card) => card.getBoundingClientRect().top))
}

test('справочник и тренажёр доступны без JavaScript на телефоне', async ({ browser }) => {
  const context = await browser.newContext({
    baseURL: urls.admin,
    javaScriptEnabled: false,
    reducedMotion: 'reduce',
    viewport: { width: 375, height: 812 },
  })
  try {
    const page = await context.newPage()
    const list = await page.goto('/grammar/')
    expect(list?.status()).toBe(200)
    expect(list?.headers()['x-robots-tag']).toBeUndefined()
    await expect(page.locator('html')).toHaveCSS('scroll-behavior', 'auto')
    await expect(page.getByRole('heading', { name: 'Справочник', level: 1 })).toBeVisible()
    await expect(page.getByRole('searchbox', { name: 'Найти карточку' })).toHaveCount(0)
    const menu = page.locator('summary').filter({ hasText: /^Меню/ })
    await menu.click()
    await expect(page.getByRole('link', { name: 'Войти в кабинет' })).toBeVisible()
    await menu.click()
    const levels = page.getByRole('navigation', { name: 'Уровни справочника' })
    const a2 = page.locator('#course-e2e-english-level-2')
    await expect(a2).toBeHidden()
    await levels.getByRole('link', { name: /A2.*1 тема/ }).click()
    await expect(page).toHaveURL(/#course-e2e-english-level-2$/)
    await expect(a2.getByRole('link', { name: 'Вопросы с глаголом to be' })).toBeInViewport()
    const [nav, group] = await Promise.all([levels.boundingBox(), a2.boundingBox()])
    expect(group?.y ?? 0).toBeGreaterThan((nav?.y ?? 0) + (nav?.height ?? 0))
    await checkViewportWidth(page)
    const cardRows = await cardTops(page, '[data-catalog-course="e2e-english"] .index-cards > li')
    expect(new Set(cardRows).size).toBe(2)
    await expect(page.locator('.card-example')).toHaveText('I am ready.')
    await page.getByRole('link', { name: title }).click()
    await expect(page).toHaveURL(`${urls.admin}${article}`)
    await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible()
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      'href',
      `${urls.admin}${article}`,
    )
    const topics = page.getByRole('navigation', { name: 'Темы курса' })
    const outline = page.getByRole('navigation', { name: 'На странице' })
    await expect(topics).toBeHidden()
    await expect(outline).toBeHidden()
    await page.locator('.topics-fold > summary').click()
    await expect(topics.getByRole('link', { name: title })).toHaveAttribute('aria-current', 'page')
    await expect(topics.getByText('A1 · начальный')).toBeVisible()
    await page.locator('.outline-fold > summary').click()
    await outline.getByRole('link', { name: 'Проверьте себя' }).click()
    await expect(page).toHaveURL(/#quiz$/)
    await expect(page.getByRole('heading', { name: 'Проверьте себя' })).toBeInViewport()
    await page.getByRole('radio', { name: 'am', exact: true }).check()
    const question = page.getByRole('group', { name: '1. I ___ ready.' })
    await expect(question.getByText('Верно', { exact: true })).toBeHidden()
    await expect(page.getByText('После I используем am.')).toBeHidden()
    await question.getByText('Проверить ответ').click()
    await expect(page.getByText('После I используем am.')).toBeVisible()
    await expect(question.getByText('Верно', { exact: true })).toBeVisible()
    await expect(question.getByText('Правильный ответ: am')).toBeVisible()
    expect(new Set(await cardTops(page, '.examples > li')).size).toBe(3)
    expect(new Set(await cardTops(page, '.mistakes > li')).size).toBe(2)
    expect(new Set(await cardTops(page, '.quiz > fieldset')).size).toBe(2)
    await expect(page.getByRole('link', { name: /^Урок по теме/ })).toHaveAttribute(
      'href',
      `${urls.admin}${course}/lessons/open`,
    )
    await expect(page.getByRole('link', { name: 'Перейти к урокам' })).toHaveAttribute(
      'href',
      `${urls.admin}${course}`,
    )
    await checkViewportWidth(page)

    await page.setViewportSize({ width: 1440, height: 900 })
    await expect(topics).toBeVisible()
    await expect(outline).toBeVisible()
    await expect(page.locator('[data-pane-toggle]').first()).toBeHidden()
    await expect(page.locator('[data-reading-meter]').first()).toBeHidden()
    await page.goto('/grammar/#course-e2e-photo')
    await expect(page.getByRole('link', { name: 'Диафрагма и свет' })).toBeVisible()
  } finally {
    await context.close()
  }
})

for (const width of [1440, 1920]) {
  test(`на ${width} px темы и оглавление закреплены по бокам широкой статьи`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await page.goto(article)
    const topics = page.getByRole('navigation', { name: 'Темы курса' })
    const outline = page.getByRole('navigation', { name: 'На странице' })
    const rightSidebar = page.getByRole('complementary', { name: 'К статье' })
    await expect(page.getByRole('banner')).toHaveCSS('position', 'sticky')
    await expect(page.locator('.topics-sidebar')).toHaveCSS('position', 'sticky')
    await expect(rightSidebar).toHaveCSS('position', 'sticky')
    await expect(rightSidebar.getByRole('link', { name: 'Пройти тест' })).toHaveAttribute(
      'href',
      `${urls.admin}${course}/test`,
    )
    await expect(topics.getByRole('link', { name: title })).toHaveAttribute('aria-current', 'page')
    await topics.getByText('A2 · базовый', { exact: true }).click()
    await expect(topics.getByRole('link', { name: 'Вопросы с глаголом to be' })).toBeVisible()
    const [left, center, right] = await Promise.all(
      [topics, page.getByRole('article'), rightSidebar].map((part) =>
        part.evaluate((element) => ({ ...element.getBoundingClientRect().toJSON() })),
      ),
    )
    expect(center.width).toBeGreaterThan(left.width + right.width)
    expect(left.right).toBeLessThan(center.left)
    expect(center.right).toBeLessThan(right.left)
    expect(right.right - left.left).toBeGreaterThan(1200)
    // Справочник во всю ширину окна с полями по 40 px (макет картотеки)
    expect(right.right - left.left).toBeLessThanOrEqual((page.viewportSize()?.width ?? 0) - 80)
    for (const [selector, count] of [
      ['.examples > li', 3],
      ['.mistakes > li', 2],
      ['.quiz > fieldset', 2],
    ] as const) {
      const rows = await cardTops(page, selector)
      expect(rows).toHaveLength(count)
      expect(new Set(rows).size).toBe(1)
    }
    await outline.getByRole('link', { name: 'Утвердительная форма' }).click()
    await expect(page).toHaveURL(/#section-1$/)
    await expect(page.getByRole('heading', { name: 'Утвердительная форма' })).toBeInViewport()
    await checkViewportWidth(page)

    await page.goto('/grammar/')
    await expect(page.locator('html')).toHaveCSS('scroll-behavior', 'smooth')
    const indexWidth = await page
      .locator('.index-content')
      .evaluate((element) => element.clientWidth)
    // Картотека — во всю ширину окна с полями по 40 px
    expect(indexWidth).toBe((page.viewportSize()?.width ?? 0) - 80)
    await checkViewportWidth(page)
  })
}

test('на планшете темы раскрываются над статьёй, а оглавление остаётся справа', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 900 })
  await page.goto(article)
  const topics = page.getByRole('navigation', { name: 'Темы курса' })
  await expect(topics).toBeHidden()
  await page.locator('.topics-fold > summary').click()
  await expect(topics.getByRole('link', { name: title })).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'На странице' })).toBeVisible()
  await expect(page.getByRole('complementary', { name: 'К статье' })).toHaveCSS(
    'position',
    'sticky',
  )
  await checkViewportWidth(page)
})

test('картотека показывает курс из селекта в шапке и ищет внутри него', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto('/grammar/')
  const search = page.getByRole('searchbox', { name: 'Найти карточку' })
  const courseSelector = page.getByRole('combobox', { name: 'Курс' })
  const aperture = page.getByRole('link', { name: 'Диафрагма и свет' })
  const form = page.getByRole('link', { name: title })
  // Курс выбирают селектом в шапке (макет картотеки): строк курсов над оглавлением нет
  await expect(courseSelector).toHaveValue('e2e-english')
  await expect(page.locator('.catalog-course > summary').first()).toBeHidden()
  await expect(form).toBeVisible()
  await expect(aperture).toBeHidden()
  await search.fill(' ДИАФРАГМА ')
  await expect(aperture).toBeHidden()
  await expect(page.getByText('Карточки не найдены')).toBeVisible()
  await search.clear()
  await expect(form).toBeVisible()
  await courseSelector.selectOption('e2e-photo')
  await expect(aperture).toBeVisible()
  await expect(form).toBeHidden()
  await search.fill(' ДИАФРАГМА ')
  await expect(page.getByRole('status')).toHaveText('Найдено карточек: 1')
  await expect(page.getByRole('navigation', { name: 'Уровни справочника' })).toHaveCount(1)
  await checkViewportWidth(page)
})

test('оглавление отмечает раздел и прогресс, а колонки помнят ширину между статьями', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(article)
  const outline = page.getByRole('navigation', { name: 'На странице' })
  const progress = outline.getByRole('progressbar', { name: 'Прочитано' })
  const rule = outline.getByRole('link', { name: 'Утвердительная форма' })
  await expect(rule).toHaveAttribute('aria-current', 'location')
  await expect(progress).toHaveJSProperty('value', 0)
  const mistakeLink = outline.getByRole('link', { name: 'Частые ошибки' })
  await mistakeLink.click()
  await expect(mistakeLink).toHaveAttribute('aria-current', 'location')
  await expect(rule).not.toHaveAttribute('aria-current')
  await expect.poll(async () => Number(await progress.getAttribute('value'))).toBeGreaterThan(0)

  const articleWidth = () => page.getByRole('article').evaluate((element) => element.clientWidth)
  const expandedWidth = await articleWidth()
  const foldTopics = page.getByRole('button', { name: 'Свернуть «Все темы»' })
  const foldOutline = page.getByRole('button', { name: 'Свернуть «На странице»' })
  await expect(foldTopics).toHaveAttribute('aria-controls', 'reference-topics')
  await expect(foldOutline).toHaveAttribute('aria-controls', 'reference-outline')
  await foldTopics.press('Enter')
  await foldOutline.click()
  const openTopics = page.getByRole('button', { name: 'Развернуть «Все темы»' })
  const openOutline = page.getByRole('button', { name: 'Развернуть «На странице»' })
  await expect(openTopics).toHaveAttribute('aria-expanded', 'false')
  await expect(openOutline).toHaveAttribute('aria-expanded', 'false')
  await expect(page.locator('#reference-topics')).toBeHidden()
  await expect(outline).toBeHidden()
  expect(await articleWidth()).toBeGreaterThan(expandedWidth)

  await page.goto(questions)
  await expect(openTopics).toHaveAttribute('aria-expanded', 'false')
  await expect(openOutline).toHaveAttribute('aria-expanded', 'false')
  await openOutline.press('Enter')
  await expect(foldOutline).toHaveAttribute('aria-expanded', 'true')
  await expect(foldOutline).toBeFocused()
  const related = page.locator('#related')
  await expect(related.getByRole('link', { name: title })).toHaveAttribute('href', article)
  await expect(related.getByText('№ 01 · A1')).toBeVisible()
  await expect(related.getByText('см. также ↗')).toBeVisible()
  await page.setViewportSize({ width: 375, height: 812 })
  await expect(page.locator('.topics-fold')).toHaveJSProperty('open', false)
  await expect(page.locator('.outline-fold')).toHaveJSProperty('open', false)
  await expect(related.getByRole('link', { name: title })).toBeVisible()
  await checkViewportWidth(page)
})

test('кабинет показывает ссылку курса и открывает опубликованную статью из урока', async ({
  page,
}) => {
  await page.goto(course)
  const nav = page.getByRole('navigation', { name: 'Кабинет ученика' })
  await expect(nav.getByRole('link', { name: 'Справочник' })).toHaveAttribute(
    'href',
    '/grammar/#course-e2e-english',
  )
  await expect(page.getByRole('link', { name: 'Справочник курса' })).toHaveAttribute(
    'href',
    '/grammar/#course-e2e-english',
  )
  await page.goto(`${course}/lessons/open`)
  await page
    .getByRole('region', { name: 'В справочнике' })
    .getByRole('link', { name: 'Открыть карточку' })
    .click()
  await expect(page).toHaveURL(`${urls.admin}${article}`)
  await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible()
})

test.describe('Редактор справочника', () => {
  test.use({ storageState: fileURLToPath(ownerStateFile) })

  test('фильтрует таблицу и держит кнопки сохранения на экране телефона', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(admin)
    const table = page.getByRole('table', { name: 'Статьи справочника' })
    const search = page.getByRole('searchbox', { name: 'Поиск статей' })
    await search.fill('ФОРМЫ')
    await expect(table.getByRole('row')).toHaveCount(2)
    await search.fill('E2E-TO-BE-QUESTIONS')
    await expect(table.getByRole('rowheader', { name: 'Вопросы с глаголом to be' })).toBeVisible()
    await search.clear()
    await page.getByRole('combobox', { name: 'Уровень' }).selectOption('A1')
    await expect(table.getByRole('row')).toHaveCount(2)
    const status = page.getByRole('combobox', { name: 'Статус' })
    await status.selectOption('draft')
    await expect(page.getByText('Статьи не найдены')).toBeVisible()
    await status.selectOption('published')
    await expect(table.locator('time')).toHaveAttribute('datetime', /T/)
    await table.getByRole('link', { name: title, exact: true }).click()
    const panel = page.getByRole('complementary', { name: 'Параметры статьи' })
    await expect(panel).toHaveCSS('position', 'sticky')
    await expect(panel.getByRole('link', { name: /Открыть статью/ })).toHaveAttribute(
      'href',
      `${urls.admin}${article}`,
    )
    await expect(panel.getByRole('button', { name: 'Снять с публикации' })).toBeEnabled()
    const name = page.getByRole('textbox', { name: 'Название статьи' })
    await expect(name).toHaveValue(title)
    await expect(name).toHaveJSProperty('tagName', 'INPUT')

    await page.setViewportSize({ width: 375, height: 812 })
    const save = page.getByRole('button', { name: 'Сохранить черновик' })
    await expect(save).toBeInViewport({ ratio: 0.95 })
    const related = page.getByRole('combobox', { name: 'Добавить связанную тему' })
    await related.selectOption('e2e-to-be-questions')
    await expect(page.getByText('Есть несохранённые изменения')).toBeInViewport()
    await expect(save).toBeEnabled()
    await expect(save).toBeInViewport({ ratio: 0.95 })
    await page.getByRole('button', { name: 'Удалить «Вопросы с глаголом to be»' }).click()
    await expect(save).toBeDisabled()
    await checkViewportWidth(page)
  })
})
