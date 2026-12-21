import { contrastRatio, type Theme, themePresets } from '@averra/schema'
import { expect, type Locator, test } from '@playwright/test'
import { separateClientIps } from './client-ip'
import { openLessonPart } from './learn-lesson'

separateClientIps()

test.use({ storageState: { cookies: [], origins: [] } })

const lessonRoot = '/learn.html/courses/e2e-english/lessons'
const courseTitle = 'Английский для начинающих'
const courseLink = `Открыть курс: ${courseTitle}`

async function checkColors(locator: Locator, background?: string) {
  const [ink, fill] = await locator.evaluate((element) => {
    const style = element.ownerDocument.defaultView?.getComputedStyle(element)
    if (!style) throw new Error('Не удалось прочитать цвета кабинета')
    const canvas = element.ownerDocument.createElement('canvas').getContext('2d')
    if (!canvas) throw new Error('Не удалось преобразовать цвет темы')
    const hex = (color: string) => {
      canvas.clearRect(0, 0, 1, 1)
      canvas.fillStyle = color
      canvas.fillRect(0, 0, 1, 1)
      const rgb: Uint8ClampedArray = canvas.getImageData(0, 0, 1, 1).data.slice(0, 3)
      return `#${Array.from(rgb, (part) => part.toString(16).padStart(2, '0')).join('')}`
    }
    return [hex(style.color), hex(style.backgroundColor)] as const
  })
  if (background) expect(fill).toBe(background.toLowerCase())
  expect(contrastRatio(ink, fill)).toBeGreaterThanOrEqual(4.5)
}

test('@smoke ученик без входа проходит урок, сохраняет прогресс и получает результат теста', async ({
  page,
  request,
}) => {
  await page.goto('/learn.html/courses')
  await expect(page.getByRole('heading', { name: 'Курсы', level: 1 })).toBeVisible()
  const site = await request.get('/api/learn/app/theme')
  const { name, theme } = (await site.json()) as { name: string; theme: Theme }
  await expect(page).toHaveTitle(`Курсы — ${name}`)
  await expect(page.getByText('Averra Learn', { exact: true })).toHaveCount(0)
  await checkColors(page.locator('body'), theme.colors.background)
  await page.getByRole('link', { name: courseLink }).click()
  // Шапка программы — полоса тетради; главное действие — кнопка цвета акцента темы
  await expect(page.getByRole('heading', { name: courseTitle, level: 1 })).toBeVisible()
  await checkColors(page.getByRole('link', { name: 'Начать курс' }), theme.colors.accent)
  const currentLesson = page.getByRole('link', { name: /^Знакомство.*дальше/ })
  await expect(currentLesson).toHaveAttribute('aria-current', 'step')
  await currentLesson.click()
  await expect(page.getByRole('heading', { name: 'Знакомство' })).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Кабинет ученика' })).toHaveCount(0)
  await expect(page.getByRole('contentinfo')).toHaveCount(0)
  const close = page.getByRole('link', { name: 'Закрыть урок' })
  await expect(close).toHaveAttribute('href', '/learn.html/courses/e2e-english')
  const steps = page.getByRole('list', { name: 'Шаги урока' })
  await expect(steps.getByRole('listitem')).toHaveCount(6)
  await expect(steps.getByRole('listitem').first()).toHaveAttribute('aria-current', 'step')
  const toc = page.getByRole('navigation', { name: 'Части урока' })
  const tocToggle = page.locator('summary').filter({ hasText: 'В уроке ·' })
  await expect(tocToggle).toHaveText('В уроке · Правило')
  await expect(toc).toBeHidden()
  const controls = page.getByRole('navigation', { name: 'Навигация по уроку' })
  await expect(controls).toHaveCSS('position', 'sticky')
  await expect(controls.getByRole('button', { name: 'Назад' })).toBeDisabled()
  await controls.getByRole('button', { name: 'Дальше' }).click()
  await expect(page.getByRole('region', { name: 'Примеры' })).toBeFocused()
  await tocToggle.click()
  await expect(toc.getByRole('link', { name: 'Примеры' })).toHaveAttribute('aria-current', 'step')
  await expect(toc.getByRole('link', { name: 'Правило' })).toHaveAccessibleDescription('Пройдено')
  await expect(steps.getByRole('listitem').first()).toHaveText('Шаг 1, пройден')
  await expect(page.getByRole('button', { name: 'Прослушать фразу I am at home.' })).toBeVisible()
  // Под уроком — переход к соседним открытым урокам, не закрывая этот
  await expect(
    page
      .getByRole('navigation', { name: 'Соседние уроки' })
      .getByRole('link', { name: /^Следующий урок/ }),
  ).toHaveAttribute('href', `${lessonRoot}/next`)
  await toc.getByRole('link', { name: 'Что запомнить' }).click()
  await checkColors(page.getByRole('region', { name: 'Что запомнить' }).locator('[data-tone]'))
  await expect(page.getByRole('button', { name: 'Завершить урок' })).toBeDisabled()
  await controls.getByRole('button', { name: 'Назад' }).click()
  await expect(page.getByRole('region', { name: 'Упражнения', exact: true })).toBeFocused()
  await page.getByRole('radio', { name: 'I', exact: true }).check()
  await page.getByRole('button', { name: 'Проверить', exact: true }).first().click()
  // В кабинете есть и постоянные пустые области статуса оболочки: берём итог упражнения
  await expect(
    page
      .getByRole('status')
      .filter({ hasText: /✓ верно/ })
      .first(),
  ).toBeVisible()
  await expect(page.getByRole('radio', { name: 'I', exact: true })).toHaveAccessibleDescription(
    'Верный ответ',
  )
  await page.getByRole('textbox', { name: 'Пропущенное слово' }).fill('am')
  await page.getByRole('button', { name: 'Проверить', exact: true }).click()
  await tocToggle.click()
  await toc.getByRole('link', { name: 'Что запомнить' }).click()
  await page.getByRole('button', { name: 'Завершить урок' }).click()
  await expect(page.getByRole('heading', { name: /^Урок (пройден|завершён)$/ })).toBeFocused()
  await expect(close.locator('..').getByText('+19 XP')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Следующий урок', exact: true })).toHaveAttribute(
    'href',
    `${lessonRoot}/next`,
  )
  await page.getByRole('link', { name: 'К оглавлению курса' }).click()
  await page.reload()
  await expect(page.getByRole('link', { name: /Знакомство.*Пройден.*100%/ })).toBeVisible()
  await expect(page.getByRole('link', { name: /Приветствие.*дальше/ })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Продолжить урок 2' })).toBeVisible()

  const closed = page.getByRole('article', { name: 'Разговорная практика' })
  await expect(closed.getByText('Закрыт', { exact: true })).toBeVisible()
  await expect(closed.getByText('Откроется, когда преподаватель даст доступ')).toBeVisible()
  await expect(closed.getByRole('link', { name: /Разговор в классе/ })).toHaveCount(0)
  await page.goto(`${lessonRoot}/locked`)
  await expect(page.getByText('Урок откроется, когда преподаватель даст доступ.')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Войти в кабинет' })).toBeVisible()
  await expect(page.getByText('Текст закрытого задания')).toHaveCount(0)
  // Что API не отдаёт закрытый урок (403 «Урок закрыт»), проверяет modules/learn/learn.test.ts

  await close.click()
  await page.getByRole('link', { name: 'Словарь' }).click()
  await page.getByRole('link', { name: /^Повторить слова/ }).click()
  await expect(page.getByRole('heading', { name: 'student' })).toBeVisible()
  await page.getByRole('button', { name: 'Показать ответ' }).click()
  await page.getByRole('button', { name: /^Помню/ }).click()
  await expect(page.getByRole('heading', { name: 'Повторение завершено' })).toBeVisible()

  await page.getByRole('link', { name: 'К словарю' }).click()
  const nav = page.getByRole('navigation', { name: 'Кабинет ученика' })
  await nav.getByRole('link', { name: 'Главная' }).click()
  const resume = page.getByRole('region', { name: 'Приветствие' })
  await expect(resume.getByRole('link', { name: 'Продолжить урок' })).toHaveAttribute(
    'href',
    `${lessonRoot}/next`,
  )
  const neighbors = resume.getByRole('list', { name: 'Соседние уроки' }).getByRole('listitem')
  await expect(neighbors).toHaveCount(4)
  await expect(neighbors.filter({ hasText: 'Приветствие' })).toHaveAttribute('aria-current', 'step')
  await nav.getByRole('link', { name: 'Курсы' }).click()
  await page.getByRole('region', { name: 'Не уверены в уровне?' }).getByRole('link').click()
  await page.getByRole('button', { name: 'Начать тест' }).click()
  await page.getByRole('radio', { name: 'are', exact: true }).check()
  await page.getByRole('button', { name: 'Ответить' }).click()
  await expect(page.getByRole('heading', { name: /Ваш уровень — [ABC][12]/ })).toBeVisible()
  await expect(page.getByText(/Верных ответов: 1 из 1/)).toBeVisible()
  await page.reload()
  await page.getByRole('link', { name: 'Посмотреть результат' }).click()
  await expect(page.getByRole('heading', { name: /Ваш уровень — [ABC][12]/ })).toBeVisible()
})

test('на телефоне работают бургер, тёмная палитра и последовательная тренировка', async ({
  page,
}) => {
  const night = themePresets.find(({ id }) => id === 'night')?.theme
  if (!night) throw new Error('Не найдена ночная тема')
  // Тему кабинет берёт из theme.js до первого запроса: без него запросит /theme, который подменяем
  await page.route('**/api/learn/app/theme.js', (route) =>
    route.fulfill({ contentType: 'text/javascript', body: '' }),
  )
  await page.route('**/api/learn/app/theme', async (route) => {
    const response = await route.fetch()
    await route.fulfill({
      response,
      json: {
        ...(await response.json()),
        theme: night,
        siteUrl: 'https://school.test',
        siteButton: { label: 'Записаться', href: 'https://school.test/#form', newTab: false },
      },
    })
  })
  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto('/learn.html')
  const nav = page.getByRole('navigation', { name: 'Кабинет ученика' })
  const menu = page.getByText('Меню', { exact: true })
  await expect(nav).toBeHidden()
  await menu.click()
  await expect(nav.getByRole('link')).toHaveText([
    /Главная.*вы здесь/,
    'Курсы',
    'Словарь',
    'Прогресс',
    'Справочник',
    /^На сайт/,
    'Войти в кабинет',
    'Записаться',
  ])
  await expect(nav).toHaveCSS('position', 'absolute')
  await expect(nav.getByRole('link', { name: /^Главная/ })).toHaveAttribute('aria-current', 'page')
  const login = nav.getByRole('link', { name: 'Войти в кабинет' })
  const siteButton = nav.getByRole('link', { name: 'Записаться' })
  await expect(login).toHaveAttribute('href', '/learn.html/login')
  await expect(siteButton).toHaveAttribute('href', 'https://school.test/#form')
  expect((await login.boundingBox())?.height).toBe((await siteButton.boundingBox())?.height)
  for (const link of await nav.getByRole('link').all()) {
    expect((await link.boundingBox())?.height).toBeGreaterThanOrEqual(44)
  }
  await expect(page.locator('body')).toHaveCSS('color-scheme', 'dark')
  await checkColors(page.locator('body'), night.colors.background)
  await nav.getByRole('link', { name: 'Курсы' }).click()
  await expect(nav).toBeHidden()
  await menu.click()
  await expect(nav.getByRole('link', { name: /^Курсы/ })).toHaveAttribute('aria-current', 'page')
  await page.keyboard.press('Escape')
  await expect(nav).toBeHidden()
  await expect(menu).toBeFocused()
  // Карточка начала курса — на странице курса: «Курсы» теперь каталог, а главная гостя — витрина
  await page.goto('/learn.html/courses/e2e-english')
  const start = page.getByRole('main')
  const startLesson = start.getByRole('link', { name: 'Начать курс' })
  // Цвета темы приходят после загрузки и меняются плавно: ждём конца перехода
  await expect(() => checkColors(startLesson, night.colors.accent)).toPass()
  const list = start.getByRole('list', { name: 'Соседние уроки' })
  expect((await list.boundingBox())?.y).toBeGreaterThan((await startLesson.boundingBox())?.y ?? 0)
  expect(await page.locator('html').evaluate((html) => html.scrollWidth)).toBeLessThanOrEqual(375)
  await startLesson.click()
  await expect(page.locator('summary').filter({ hasText: 'В уроке · Правило' })).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Части урока' })).toBeHidden()
  await expect(nav).toHaveCount(0)
  const close = page.getByRole('link', { name: 'Закрыть урок' })
  await expect(close).toBeVisible()
  expect(await page.locator('html').evaluate((html) => html.scrollWidth)).toBeLessThanOrEqual(375)
  await openLessonPart(page, /^Упражнения/)
  await page.getByRole('button', { name: 'Открыть упражнения' }).click()
  await expect(close).toBeVisible()
  const next = page.getByRole('button', { name: 'Дальше' })
  await expect(next).toBeDisabled()
  await expect(page.getByText('шаг 5 из 6', { exact: true })).toBeVisible()
  const option = page.getByText('I', { exact: true }).locator('..')
  expect((await option.boundingBox())?.height).toBeGreaterThanOrEqual(52)
  await page.getByRole('radio', { name: 'I', exact: true }).check()
  await page.getByRole('button', { name: 'Проверить' }).click()
  await expect(page.getByRole('status').filter({ hasText: /✓ верно/ })).toBeVisible()
  await expect(next).toBeEnabled()
  // Кнопка плавно меняет цвет при включении: проверяем, когда переход закончится
  await expect(() => checkColors(next)).toPass()
  expect((await next.boundingBox())?.y).toBeGreaterThan(680)
  await next.click()
  const gap = page.getByRole('textbox', { name: 'Пропущенное слово' })
  await expect(gap).toBeVisible()
  await gap.fill('is')
  await page.getByRole('button', { name: 'Проверить' }).click()
  await expect(page.getByRole('status').filter({ hasText: /правильно: am/ })).toHaveText(
    /✕ Неверно\. правильно: am.*После I нужна форма am/,
  )
  await expect(gap).toHaveCSS('text-decoration-line', 'line-through')
  await expect(page.getByRole('button', { name: 'Исправить ошибку' })).toHaveCount(0)
  await next.click()
  await expect(page.getByRole('region', { name: 'Что запомнить' })).toBeFocused()
  await checkColors(page.getByRole('region', { name: 'Что запомнить' }).locator('[data-tone]'))
  await expect(nav).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Завершить урок' })).toBeEnabled()
  await close.click()
  // На телефоне меню кабинета снова доступно через бургер
  await expect(menu).toBeVisible()
})

// Области статуса стоят в каркасе кабинета всегда (их читают дикторы), но пустые не должны
// занимать места: в 0.17–0.18 каждая добавляла отступ main, и над страницами была пустая полоса
test('пустые области статуса не сдвигают страницы кабинета вниз', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  for (const path of ['/learn.html/courses', '/learn.html/courses/e2e-english']) {
    await page.goto(path)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    const layout = await page.locator('main#learn-content').evaluate((main) => {
      const statuses = main.querySelectorAll(':scope > [role="status"]').length
      const view = main.ownerDocument.defaultView
      let gap = -1
      for (let index = 0; index < main.children.length; index++) {
        const child = main.children.item(index)
        if (!child || view?.getComputedStyle(child).position === 'absolute') continue
        const box = child.getBoundingClientRect()
        if (box.height === 0) continue
        gap = box.top - main.getBoundingClientRect().top
        break
      }
      return { statuses, gap }
    })
    expect(layout.statuses, path).toBeGreaterThanOrEqual(3)
    expect(layout.gap, path).toBeLessThanOrEqual(1)
  }
})
