import { contrastRatio, type Theme, themePresets } from '@averra/schema'
import { expect, type Locator, test } from '@playwright/test'
import { separateClientIps } from './client-ip'

separateClientIps()

test.use({ storageState: { cookies: [], origins: [] } })

const lessonRoot = '/learn.html/courses/e2e-english/lessons'
const courseTitle = 'Английский для начинающих'
const courseLink = `Открыть курс: ${courseTitle}`

async function checkColors(locator: Locator, background: string) {
  const [ink, fill] = await locator.evaluate((element) => {
    const style = element.ownerDocument.defaultView?.getComputedStyle(element)
    if (!style) throw new Error('Не удалось прочитать цвета кабинета')
    const hex = (color: string) =>
      `#${color
        .match(/\d+/g)
        ?.slice(0, 3)
        .map((part) => Number(part).toString(16).padStart(2, '0'))
        .join('')}`
    return [hex(style.color), hex(style.backgroundColor)] as const
  })
  expect(fill).toBe(background.toLowerCase())
  expect(contrastRatio(ink, fill)).toBeGreaterThanOrEqual(4.5)
}

test('ученик без входа проходит урок, сохраняет прогресс и получает результат теста', async ({
  page,
  request,
}) => {
  await page.goto('/learn.html')
  await expect(page.getByRole('heading', { name: 'Мои курсы' })).toBeVisible()
  const site = await request.get('/api/learn/app/theme')
  const { name, theme } = (await site.json()) as { name: string; theme: Theme }
  await expect(page).toHaveTitle(`Курсы — ${name}`)
  await expect(page.getByText('Averra Learn', { exact: true })).toHaveCount(0)
  await checkColors(page.locator('body'), theme.colors.background)
  const start = page.getByRole('region', { name: 'Знакомство' })
  await checkColors(start, theme.colors.accent)
  await checkColors(start.getByRole('link', { name: 'Начать первый урок' }), theme.colors.onAccent)
  await page.getByRole('link', { name: courseLink }).click()
  await page.getByRole('link', { name: /^Знакомство.*Следующий/ }).click()
  await expect(page.getByRole('heading', { name: 'Знакомство' })).toBeVisible()
  const toc = page.getByRole('navigation', { name: 'Части урока' })
  await toc.getByRole('link', { name: 'Правило' }).click()
  await expect(toc.getByRole('link', { name: 'Правило' })).toHaveAttribute(
    'aria-current',
    'location',
  )
  await expect(page.getByRole('button', { name: 'Прослушать фразу I am at home.' })).toBeVisible()
  await checkColors(page.getByRole('region', { name: 'Что запомнить' }), theme.colors.accent)
  await expect(page.getByRole('button', { name: 'Завершить урок' })).toBeDisabled()
  await page.getByRole('radio', { name: 'I', exact: true }).check()
  await page.getByRole('button', { name: 'Проверить', exact: true }).first().click()
  await expect(page.getByText('Верно', { exact: true })).toBeVisible()
  await page.getByRole('textbox', { name: 'Пропущенное слово' }).fill('am')
  await page.getByRole('button', { name: 'Проверить', exact: true }).click()
  await page.getByRole('button', { name: 'Завершить урок' }).click()
  await expect(page.getByRole('heading', { name: 'Урок завершён' })).toBeVisible()
  await page.getByRole('link', { name: 'К оглавлению' }).click()
  await page.reload()
  await expect(page.getByRole('link', { name: /Знакомство.*Пройден.*100%/ })).toBeVisible()
  await expect(page.getByRole('link', { name: /Приветствие.*Следующий/ })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Продолжить урок 2' })).toBeVisible()

  const closed = page.getByRole('article', { name: 'Разговорная практика' })
  await expect(closed.getByText('Закрыт', { exact: true })).toBeVisible()
  await expect(closed.getByText('Откроется, когда преподаватель даст доступ')).toBeVisible()
  await expect(closed.getByRole('link', { name: /Разговор в классе/ })).toHaveCount(0)
  await page.goto(`${lessonRoot}/locked`)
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
  const resume = page.getByRole('region', { name: 'Приветствие' })
  await expect(resume.getByRole('link', { name: 'Продолжить урок' })).toHaveAttribute(
    'href',
    `${lessonRoot}/next`,
  )
  const neighbors = resume.getByRole('list', { name: 'Соседние уроки' }).getByRole('listitem')
  await expect(neighbors).toHaveCount(4)
  await expect(neighbors.filter({ hasText: 'Приветствие' })).toHaveAttribute('aria-current', 'step')
  await page.getByRole('region', { name: 'Не уверены в уровне?' }).getByRole('link').click()
  await page.getByRole('button', { name: 'Начать тест' }).click()
  await page.getByRole('radio', { name: 'are', exact: true }).check()
  await page.getByRole('button', { name: 'Ответить' }).click()
  await expect(page.getByRole('heading', { name: /Твой уровень — [ABC][12]/ })).toBeVisible()
  await expect(page.getByText(/Верных ответов: 1 из 1/)).toBeVisible()
  await page.reload()
  await page.getByRole('link', { name: /Последний результат/ }).click()
  await expect(page.getByRole('heading', { name: /Твой уровень — [ABC][12]/ })).toBeVisible()
})

test('на телефоне работают нижняя навигация, тёмная палитра и последовательная тренировка', async ({
  page,
}) => {
  const night = themePresets.find(({ id }) => id === 'night')?.theme
  if (!night) throw new Error('Не найдена ночная тема')
  await page.route('**/api/learn/app/theme', async (route) => {
    const response = await route.fetch()
    await route.fulfill({ response, json: { ...(await response.json()), theme: night } })
  })
  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto('/learn.html')
  const nav = page.getByRole('navigation', { name: 'Кабинет ученика' })
  await expect(nav.getByRole('link')).toHaveText(['Курсы', 'Словарь', 'Прогресс', 'Аккаунт'])
  await expect(nav).toHaveCSS('position', 'fixed')
  await expect(nav).toHaveCSS('bottom', '0px')
  await expect(nav.getByRole('link', { name: 'Курсы' })).toHaveAttribute('aria-current', 'page')
  for (const link of await nav.getByRole('link').all()) {
    expect((await link.boundingBox())?.height).toBeGreaterThanOrEqual(44)
  }
  await expect(page.locator('body')).toHaveCSS('color-scheme', 'dark')
  await checkColors(page.locator('body'), night.colors.background)
  const start = page.getByRole('region', { name: 'Знакомство' })
  await checkColors(start, night.colors.accent)
  const startLesson = start.getByRole('link', { name: 'Начать первый урок' })
  await checkColors(startLesson, night.colors.onAccent)
  const list = start.getByRole('list', { name: 'Соседние уроки' })
  expect((await list.boundingBox())?.y).toBeGreaterThan((await startLesson.boundingBox())?.y ?? 0)
  expect(await page.locator('html').evaluate((html) => html.scrollWidth)).toBeLessThanOrEqual(375)
  await startLesson.click()
  await expect(page.locator('summary').filter({ hasText: 'В уроке · Правило' })).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Части урока' })).toBeHidden()
  await page.getByRole('button', { name: 'Открыть упражнения' }).click()
  await expect(nav).toBeHidden()
  await expect(page.getByRole('button', { name: 'Закрыть упражнения' })).toBeVisible()
  const option = page.getByText('I', { exact: true }).locator('..')
  expect((await option.boundingBox())?.height).toBeGreaterThanOrEqual(52)
  await page.getByRole('radio', { name: 'I', exact: true }).check()
  await page.getByRole('button', { name: 'Проверить' }).click()
  await expect(page.getByRole('status')).toHaveText(/Верно\./)
  const next = page.getByRole('button', { name: 'Дальше' })
  await checkColors(next, night.colors.accent)
  expect((await next.boundingBox())?.y).toBeGreaterThan(680)
  await expect(page.getByRole('progressbar', { name: 'Выполнено упражнений' })).toHaveJSProperty(
    'value',
    1,
  )
  await next.click()
  const gap = page.getByRole('textbox', { name: 'Пропущенное слово' })
  await expect(gap).toBeVisible()
  await gap.fill('is')
  await page.getByRole('button', { name: 'Проверить' }).click()
  await expect(page.getByRole('status')).toHaveText(/Почти.*После I нужна форма am/)
  await page.getByRole('button', { name: 'Показать ответ' }).click()
  await expect(page.getByText('Подходит.', { exact: false })).toBeVisible()
  await next.click()
  await expect(page.getByRole('region', { name: 'Что запомнить' })).toBeFocused()
  await checkColors(page.getByRole('region', { name: 'Что запомнить' }), night.colors.accent)
  await expect(nav).toBeVisible()
  await expect(page.getByRole('button', { name: 'Завершить урок' })).toBeEnabled()
})
