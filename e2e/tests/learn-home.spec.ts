import { LearnCabinetCatalog, LearnCourseOutline } from '@averra/schema'
import { expect, type Page, type TestInfo, test } from '@playwright/test'
import { separateClientIps } from './client-ip'
import { completeLearnRegistration, enterLearnCode, requestLearnCode } from './learn-account'
import { shot } from './shots'

test.use({ storageState: { cookies: [], origins: [] } })
separateClientIps()

const course = 'e2e-english'
const app = '/learn.html'
const widths = [1366, 1920, 375]
const navigation = (page: Page) => page.getByRole('navigation', { name: 'Кабинет ученика' })
const homeCourses = (page: Page) => page.getByRole('region', { name: 'Курсы', exact: true })
const levelRoad = (page: Page) => page.getByRole('region', { name: 'Дорога по уровням' })
// Положение в раскладке без учёта transform: offset-свойства элемента страницы
type Box = { offsetLeft: number; offsetTop: number; offsetWidth: number; offsetHeight: number }
const homeTools = (page: Page) => page.getByRole('navigation', { name: 'Инструменты' })

async function checkHome(page: Page, info: TestInfo, variant: 'guest' | 'student') {
  const main = page.getByRole('main')
  const courses = homeCourses(page)
  const road = levelRoad(page)
  const title = main.getByRole('heading', { level: 1 })
  for (const width of widths) {
    await page.setViewportSize({ width, height: width === 375 ? 812 : 960 })
    await expect(title).toBeVisible()
    const mobile = width === 375
    // Раскладка без учёта наклона карточек (макет поворачивает их на доли градуса)
    const cards = await courses.getByRole('article').evaluateAll((items) =>
      items.map((item) => {
        const { offsetLeft, offsetTop, offsetWidth } = item as unknown as Box
        return { x: offsetLeft, y: offsetTop, width: offsetWidth }
      }),
    )
    expect(cards.length).toBeGreaterThanOrEqual(3)
    const first = cards[0]
    if (!first) throw new Error('Не видны карточки курсов')
    expect(cards.filter(({ y }) => y === first.y)).toHaveLength(mobile ? 1 : 3)
    for (const { width } of cards) expect(width).toBeCloseTo(first.width, 0)
    const track = road.getByRole('list')
    const extra = await track.evaluate((list) => list.scrollWidth - list.clientWidth)
    if (mobile) {
      await expect(track).toHaveCSS('scroll-snap-type', 'inline mandatory')
      await expect(track).toHaveCSS('scrollbar-width', 'none')
    } else {
      expect(extra).toBe(0)
    }
    const heights = await track
      .locator('[data-part="card"]')
      .evaluateAll((items) => items.map((item) => item.clientHeight))
    expect(new Set(heights).size).toBe(1)
    const { scrollWidth, clientWidth } = await page.locator('html').evaluate((html) => ({
      scrollWidth: html.scrollWidth,
      clientWidth: html.clientWidth,
    }))
    expect(scrollWidth).toBe(clientWidth)
    const grid = await page.getByRole('banner').first().locator(':scope > div').boundingBox()
    const coursesBox = await courses.boundingBox()
    const roadHeading = await road.getByRole('heading', { level: 2 }).boundingBox()
    const toolsBox = await homeTools(page).boundingBox()
    const band = title.locator('xpath=ancestor::section[1]')
    const bandBox = await band.boundingBox()
    if (!grid || !coursesBox || !roadHeading || !toolsBox || !bandBox)
      throw new Error('Не видна сетка главной')
    const inset = mobile ? 16 : 0
    for (const section of [coursesBox, roadHeading, toolsBox]) {
      expect(section.x).toBeCloseTo(grid.x + inset, 0)
      expect(section.width).toBeCloseTo(grid.width - 2 * inset, 0)
    }
    expect(bandBox.x).toBeCloseTo(0, 0)
    expect(bandBox.width).toBeCloseTo(clientWidth, 0)
    await expect(band).toHaveCSS('background-image', /linear-gradient/)
    await expect(band).toHaveCSS('border-top-width', '0px')
    await expect(road).toHaveCSS('background-image', /linear-gradient/)

    const example = main.locator('figure[aria-hidden="true"]')
    if (variant === 'guest') {
      const copyBox = await title.boundingBox()
      const exampleBox = await example.boundingBox()
      if (!copyBox || !exampleBox) throw new Error('Не виден первый экран главной')
      if (mobile) {
        expect(exampleBox.y).toBeGreaterThan(copyBox.y + copyBox.height)
      } else {
        const cardWidth = await example.evaluate((card) => card.offsetWidth)
        const limit = (await page.evaluate(
          '31.25 * parseFloat(getComputedStyle(document.documentElement).fontSize)',
        )) as number
        expect(cardWidth).toBeLessThanOrEqual(limit)
        // Карточка наклонена, поэтому сравниваем середины, а не края рамок
        expect(exampleBox.x + exampleBox.width / 2).toBeGreaterThan(copyBox.x + copyBox.width)
        expect(exampleBox.y).toBeLessThan(copyBox.y + copyBox.height)
      }
      const level = main.getByRole('link', { name: 'Узнать свой уровень' })
      const start = main.getByRole('link', { name: 'Сразу к урокам' })
      expect((await level.boundingBox())?.height).toBe((await start.boundingBox())?.height)
    } else {
      const resume = await main.getByRole('region', { name: 'Приветствие' }).boundingBox()
      const today = await main.getByRole('region', { name: 'Сегодня' }).boundingBox()
      if (!resume || !today) throw new Error('Закрыта карточка продолжения или цели')
      if (mobile) expect(today.y).toBeGreaterThan(resume.y + resume.height)
      else expect(today.x).toBeGreaterThan(resume.x + resume.width)
    }
    if (mobile) {
      await expect(page.getByText('Меню', { exact: true })).toBeVisible()
      await expect(navigation(page)).toBeHidden()
      const footer = page.getByRole('contentinfo')
      expect(
        await footer.evaluate((node) => {
          const doc = node.ownerDocument
          const bottom = node.getBoundingClientRect().bottom + (doc.defaultView?.scrollY ?? 0)
          return doc.documentElement.scrollHeight - Math.round(bottom)
        }),
      ).toBe(0)
    }
    await shot(page, info.outputPath(`${variant}-${width}.png`), { fullPage: true })
  }
}

test('гость видит коллаж и открывает курсы, тест и инструменты с главной', async ({
  page,
}, info) => {
  await page.goto(app)
  await expect(
    page.getByRole('heading', { name: /^Английский для начинающих/, level: 1 }),
  ).toBeVisible()
  await expect(navigation(page).getByRole('link', { name: 'Главная' })).toHaveAttribute(
    'aria-current',
    'page',
  )
  const example = page.locator('figure[aria-hidden="true"]')
  await expect(example.getByText('Пример задания', { exact: true })).toBeVisible()
  await expect(example.locator('a, button, input, [tabindex]')).toHaveCount(0)
  await checkHome(page, info, 'guest')

  await page.emulateMedia({ reducedMotion: 'reduce' })
  const stamp = example.getByText('Верно', { exact: true })
  await expect(stamp).toBeVisible()
  await expect(stamp).toHaveCSS('animation-name', 'none')
  const courses = homeCourses(page)
  const tools = homeTools(page)
  const progress = tools.getByRole('link', { name: /мой прогресс.*0 XP сегодня/i })
  await progress.click()
  await expect(page.getByRole('heading', { name: 'Мой прогресс', level: 1 })).toBeVisible()
  await expect(page.getByText('0 XP', { exact: true }).first()).toBeVisible()

  await page.goBack()
  await courses.getByRole('link', { name: 'Все курсы' }).click()
  await expect(page).toHaveURL(/\/learn\.html\/courses\/?$/)
  await expect(page.getByRole('heading', { name: 'Курсы', level: 1 })).toBeVisible()
  await expect(
    page.getByRole('article', { name: 'Английский для начинающих' }).getByText(/бесплатно/i),
  ).toBeVisible()

  await page.goBack()
  const primary = courses.getByRole('article', { name: 'Английский для начинающих' })
  await primary.getByRole('link', { name: /^Начать с первого урока/ }).click()
  await expect(page).toHaveURL(`${app}/courses/${course}/lessons/open`)
  await expect(page.getByRole('heading', { name: 'Знакомство', level: 1 })).toBeVisible()

  await page.goBack()
  const placement = courses.getByRole('link', {
    name: /Не знаете свой уровень.*Английский для начинающих/,
  })
  await expect(placement.locator('[aria-hidden="true"]').first()).toBeVisible()
  await placement.click()
  await expect(page).toHaveURL(`${app}/courses/${course}/test`)
  await expect(page.getByRole('heading', { name: 'Тест уровня' })).toBeVisible()

  await page.goBack()
  const road = levelRoad(page)
  await expect(road.getByText('Начало · Разговорная практика')).toBeVisible()
  await road.getByRole('link', { name: '1 урок: A2 — Элементарный' }).click()
  await expect(page).toHaveURL(`${app}/courses/${course}#a2`)
  await expect(page.getByRole('tab', { name: /^A2/ })).toHaveAttribute('aria-selected', 'true')
  await expect(page.locator('#a2').getByText('Прогулка по городу')).toBeInViewport()

  await page.goBack()
  await tools.getByRole('link', { name: /^Открыть словарь/ }).click()
  await expect(page).toHaveURL(`${app}/vocab`)
  await expect(page.getByRole('heading', { name: 'Словарь', level: 1 })).toBeVisible()

  await page.goBack()
  // Справочник на главной считает статьи всех курсов: две у английского и одна у фотографии
  await tools.getByRole('link', { name: /в картотеку.*3 карточки/i }).click()
  await expect(page).toHaveURL('/grammar/')
  await expect(page.getByRole('heading', { name: 'Справочник', level: 1 })).toBeVisible()
})

test('ученик видит продолжение, цель и свой уровень на телефоне и широком экране', async ({
  page,
}, info) => {
  const email = `cabinet-home-${Date.now()}@e2e.test`
  await page.goto(`${app}/register`)
  await requestLearnCode(page, email)
  await enterLearnCode(page, email)
  await page.getByLabel('Как к вам обращаться').fill('Анна')
  await completeLearnRegistration(page)
  await expect(page).toHaveURL(/\/learn\.html\/profile/)

  await page.goto(`${app}/courses/${course}/lessons/open`)
  await expect(page.getByRole('heading', { name: 'Знакомство', level: 1 })).toBeVisible()
  const outlineNav = page.getByRole('navigation', { name: 'Части урока' })
  const tocToggle = page.locator('summary').filter({ hasText: 'В уроке ·' })
  await tocToggle.click()
  await outlineNav.getByRole('link', { name: /^Упражнения/ }).click()
  await page.getByRole('radio', { name: 'I', exact: true }).check()
  await page.getByRole('button', { name: 'Проверить', exact: true }).first().click()
  await page.getByRole('textbox', { name: 'Пропущенное слово' }).fill('am')
  await page.getByRole('button', { name: 'Проверить', exact: true }).click()
  await tocToggle.click()
  await outlineNav.getByRole('link', { name: 'Что запомнить' }).click()
  await page.getByRole('button', { name: 'Завершить урок' }).click()
  await page.getByRole('link', { name: 'К оглавлению курса' }).click()
  await navigation(page).getByRole('link', { name: 'Главная' }).click()

  const main = page.getByRole('main')
  await expect(main.getByRole('heading', { name: 'Продолжим с урока 2', level: 1 })).toBeVisible()
  await expect(main.getByText('С возвращением, Анна!')).toBeVisible()
  await expect(main.getByRole('link', { name: 'Продолжить урок', exact: true })).toHaveAttribute(
    'href',
    `${app}/courses/${course}/lessons/next`,
  )
  const today = main.getByRole('region', { name: 'Сегодня' })
  await expect(today.getByRole('img', { name: 'Опыт за сегодня: 19 из 30 XP' })).toBeVisible()
  await expect(today.getByRole('link', { name: 'Повторить слова' })).toHaveAttribute(
    'href',
    `${app}/vocab`,
  )
  const outline = LearnCourseOutline.parse(
    await (await page.request.get(`/api/learn/app/courses/${course}`)).json(),
  )
  const total = outline.units.flatMap(({ lessons }) => lessons).length
  const card = homeCourses(page).getByRole('article', { name: outline.title })
  const meter = card.getByRole('progressbar', { name: `Пройдено в курсе «${outline.title}»` })
  await expect(meter).toHaveAttribute('value', '1')
  await expect(meter).toHaveAttribute('max', String(total))
  await expect(levelRoad(page).locator('[aria-current="step"]')).toContainText('вы здесь')
  await expect(levelRoad(page).locator('[aria-current="step"]')).toContainText('A1')
  await expect(
    homeTools(page).getByRole('link', { name: /открыть словарь.*1 слово к повтору/i }),
  ).toBeVisible()
  await expect(
    homeTools(page).getByRole('link', { name: /мой прогресс.*19 XP сегодня/i }),
  ).toBeVisible()
  await checkHome(page, info, 'student')
  await card.getByRole('link', { name: /^Продолжить урок 2/ }).click()
  await expect(page).toHaveURL(`${app}/courses/${course}/lessons/next`)
  await expect(page.getByRole('heading', { name: 'Приветствие', level: 1 })).toBeVisible()
})

test('на телефоне курсы занимают строку, а длинную дорогу можно листать', async ({ page }) => {
  await page.route('**/api/learn/app/courses', async (route) => {
    const response = await route.fetch()
    const catalog = LearnCabinetCatalog.parse(await response.json())
    await route.fulfill({
      response,
      // В демо-курсе уже все шесть уровней, так что дорога длиннее экрана телефона и без добавок
      json: catalog.filter(({ slug }) => slug === course || slug === 'e2e-placement'),
    })
  })
  await page.setViewportSize({ width: 1366, height: 960 })
  await page.goto(app)
  const cards = homeCourses(page).getByRole('article')
  await expect(cards).toHaveCount(2)
  const first = cards.nth(0)
  const second = cards.nth(1)
  // Положение без учёта наклона карточек
  const layout = (card: typeof first) =>
    card.evaluate((item) => {
      const { offsetTop, offsetWidth, offsetHeight } = item as unknown as Box
      return { y: offsetTop, width: offsetWidth, height: offsetHeight }
    })
  const wide = await layout(first)
  const narrow = await layout(second)
  if (!wide || !narrow) throw new Error('Не видны две карточки курсов')
  expect(wide.y).toBe(narrow.y)
  expect(wide.width).toBeGreaterThan(narrow.width)

  await page.setViewportSize({ width: 375, height: 812 })
  const above = await layout(first)
  const below = await layout(second)
  if (!above || !below) throw new Error('Не видны карточки на телефоне')
  expect(above.width).toBeCloseTo(below.width, 0)
  expect(below.y).toBeGreaterThan(above.y + above.height)
  const track = levelRoad(page).getByRole('list')
  expect(await track.evaluate((list) => list.scrollWidth - list.clientWidth)).toBeGreaterThan(0)
  await track.getByText('C2', { exact: true }).scrollIntoViewIfNeeded()
  expect(await track.evaluate((list) => list.scrollLeft)).toBeGreaterThan(0)
  await second.getByRole('link', { name: /^Открыть курс/ }).click()
  await expect(page).toHaveURL(`${app}/courses/e2e-placement`)
  await expect(page.getByRole('heading', { name: 'Английский по навыкам', level: 1 })).toBeVisible()
})
