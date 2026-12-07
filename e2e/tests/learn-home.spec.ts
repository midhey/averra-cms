import { LearnCourseOutline } from '@averra/schema'
import { expect, type Page, type TestInfo, test } from '@playwright/test'
import { separateClientIps } from './client-ip'
import { completeLearnRegistration, enterLearnCode, requestLearnCode } from './learn-account'

test.use({ storageState: { cookies: [], origins: [] } })
separateClientIps()

const course = 'e2e-english'
const app = '/learn.html'
const widths = [1366, 1440, 1920, 375]
const navigation = (page: Page) => page.getByRole('navigation', { name: 'Кабинет ученика' })

async function checkHome(page: Page, info: TestInfo, variant: 'guest' | 'student') {
  const main = page.getByRole('main')
  const contents = main.getByRole('region', { name: 'Содержание' })
  const title = main.getByRole('heading', { level: 1 })
  for (const width of widths) {
    await page.setViewportSize({ width, height: width === 375 ? 812 : 960 })
    await expect(title).toBeVisible()
    const mobile = width === 375
    const columns = await contents
      .getByRole('list')
      .evaluate(
        (list) =>
          list.ownerDocument.defaultView?.getComputedStyle(list).gridTemplateColumns.split(' ')
            .length,
      )
    expect(columns).toBe(mobile ? 1 : 2)
    const { scrollWidth, clientWidth } = await page.locator('html').evaluate((html) => ({
      scrollWidth: html.scrollWidth,
      clientWidth: html.clientWidth,
    }))
    expect(scrollWidth).toBe(clientWidth)
    const grid = await page.getByRole('banner').locator(':scope > div').boundingBox()
    const contentsBox = await contents.boundingBox()
    const band = title.locator('xpath=ancestor::section[1]')
    const bandBox = await band.boundingBox()
    if (!grid || !contentsBox || !bandBox) throw new Error('Не видна сетка главной')
    expect(contentsBox.x).toBeCloseTo(grid.x, 0)
    expect(contentsBox.width).toBeCloseTo(grid.width, 0)
    expect(bandBox.x).toBeCloseTo(0, 0)
    expect(bandBox.width).toBeCloseTo(clientWidth, 0)
    await expect(band).toHaveCSS('background-image', /linear-gradient/)
    await expect(band).toHaveCSS('border-top-width', '0px')

    const example = main.getByRole('figure')
    if (variant === 'guest') {
      const copyBox = await title.boundingBox()
      const exampleBox = await example.boundingBox()
      if (!copyBox || !exampleBox) throw new Error('Не виден первый экран главной')
      if (mobile) {
        await expect(example).toHaveCSS('transform', 'none')
        expect(exampleBox.y).toBeGreaterThan(copyBox.y + copyBox.height)
      } else {
        const cardWidth = await example.evaluate((card) => (card as HTMLElement).offsetWidth)
        const limit = await page
          .locator('html')
          .evaluate((html) => 30 * Number.parseFloat(getComputedStyle(html).fontSize))
        expect(cardWidth).toBeLessThanOrEqual(limit)
        // Карточка наклонена, поэтому сравниваем середины, а не края рамок
        expect(exampleBox.x + exampleBox.width / 2).toBeGreaterThan(copyBox.x + copyBox.width)
        expect(exampleBox.y).toBeLessThan(copyBox.y + copyBox.height)
      }
    } else {
      const resume = await main.getByRole('region', { name: 'Приветствие' }).boundingBox()
      const today = await main.getByRole('region', { name: 'Сегодня' }).boundingBox()
      if (!resume || !today) throw new Error('Закрыта карточка продолжения или цели')
      if (mobile) expect(today.y).toBeGreaterThan(resume.y + resume.height)
      else expect(today.x).toBeGreaterThan(resume.x + resume.width)
    }
    if (mobile) await expect(navigation(page)).toHaveCSS('position', 'fixed')
    await page.screenshot({ path: info.outputPath(`${variant}-${width}.png`), fullPage: true })
  }
}

test('гость пробует упражнение на главной и переходит в каталог курсов', async ({ page }, info) => {
  await page.goto(app)
  await expect(
    page.getByRole('heading', { name: /^Английский для начинающих/, level: 1 }),
  ).toBeVisible()
  await expect(navigation(page).getByRole('link', { name: 'Главная' })).toHaveAttribute(
    'aria-current',
    'page',
  )
  const example = page.getByRole('figure')
  await expect(example.getByRole('group', { name: '___ am a student.' })).toBeVisible()
  await checkHome(page, info, 'guest')

  await page.emulateMedia({ reducedMotion: 'reduce' })
  await example.getByRole('radio', { name: 'I', exact: true }).check()
  await example.getByRole('button', { name: 'Проверить' }).click()
  const stamp = example.getByText('Верно', { exact: true })
  await expect(stamp).toBeVisible()
  await expect(stamp).toHaveCSS('animation-name', 'none')
  await navigation(page).getByRole('link', { name: 'Прогресс' }).click()
  await expect(page.getByText('0 XP', { exact: true }).first()).toBeVisible()

  await navigation(page).getByRole('link', { name: 'Курсы' }).click()
  await expect(page).toHaveURL(/\/learn\.html\/courses\/?$/)
  await expect(page.getByRole('heading', { name: 'Мои курсы', level: 1 })).toBeVisible()
  await expect(
    page.getByRole('article', { name: 'Английский для начинающих' }).getByText('Не начат'),
  ).toBeVisible()
})

test('ученик видит продолжение, цель и своё содержание на телефоне и широком экране', async ({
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
  await outlineNav.getByRole('link', { name: /^Упражнения/ }).click()
  await page.getByRole('radio', { name: 'I', exact: true }).check()
  await page.getByRole('button', { name: 'Проверить', exact: true }).first().click()
  await page.getByRole('textbox', { name: 'Пропущенное слово' }).fill('am')
  await page.getByRole('button', { name: 'Проверить', exact: true }).click()
  await outlineNav.getByRole('link', { name: 'Что запомнить' }).click()
  await page.getByRole('button', { name: 'Завершить урок' }).click()
  await page.getByRole('link', { name: 'К оглавлению' }).click()
  await navigation(page).getByRole('link', { name: 'Главная' }).click()

  const main = page.getByRole('main')
  await expect(main.getByRole('heading', { name: 'Продолжим с урока 2', level: 1 })).toBeVisible()
  await expect(main.getByText('С возвращением, Анна!')).toBeVisible()
  await expect(main.getByRole('link', { name: 'Продолжить урок' })).toHaveAttribute(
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
  await expect(
    main.getByRole('region', { name: 'Содержание' }).getByText(`1 из ${total} уроков`),
  ).toBeVisible()
  await checkHome(page, info, 'student')
})
