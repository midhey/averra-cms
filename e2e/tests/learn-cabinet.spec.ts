import { expect, type Page, type TestInfo, test } from '@playwright/test'
import { urls } from '../urls'
import { clientIp, separateClientIps } from './client-ip'
import { completeLearnRegistration, enterLearnCode, requestLearnCode } from './learn-account'
import { shot, shotsEnabled } from './shots'

separateClientIps()

const programs = [
  {
    slug: 'e2e-english',
    title: 'Английский для начинающих',
    vocabulary: true,
    tabs: 'Уровни',
    firstTab: 'A1 0 из 3',
    secondTab: 'A2 0 из 1',
    sectionTitle: 'Уровень A1',
    openLesson: 'Знакомство',
    lockedLesson: 'Разговор в классе',
    productScope: 'Уровни A1, A2 · 4 урока',
    units: ['Начало · 2 урока', 'Разговорная практика · 1 урок', 'Прогулка по городу · 1 урок'],
    parts: 6,
  },
  {
    slug: 'e2e-photo',
    title: 'Мобильная фотография',
    vocabulary: false,
    tabs: 'Модули',
    firstTab: 'Основы 0 из 1',
    secondTab: 'Практика 0 из 1',
    sectionTitle: 'Основы',
    openLesson: 'Экспозиция и фокус',
    lockedLesson: 'Вечерний кадр',
    productScope: 'Модули «Основы», «Практика» · 2 урока',
    units: ['Камера телефона · 1 урок', 'Съёмка на улице · 1 урок'],
    parts: 3,
  },
]

async function capture(page: Page, info: TestInfo, name: string, width: number) {
  await shot(page, info.outputPath(`${name}-${width}.png`))
  // Ширина 1920 — только ради снимка: без E2E_SHOTS переключать окно незачем
  if (width === 1366 && shotsEnabled) {
    await page.setViewportSize({ width: 1920, height: 1000 })
    await shot(page, info.outputPath(`${name}-1920.png`))
    await page.setViewportSize({ width, height: 900 })
  }
}

for (const program of programs) {
  for (const width of [390, 1366]) {
    test(`состав доступа и навигация в курсе «${program.title}» при ширине ${width} px`, async ({
      page: admin,
      browser,
    }, info) => {
      test.slow()
      const { request } = admin
      const site = await request.get('/api/site')
      expect(site.ok()).toBe(true)
      const { id: siteId } = await site.json()
      const sales = `/api/sites/${siteId}/learn/sales`
      const settings = await request.get(`${sales}/settings`)
      expect(settings.ok()).toBe(true)
      const { offerPath } = await settings.json()
      const products = await request.get(`${sales}/products`)
      expect(products.ok()).toBe(true)
      const { catalog } = (await products.json()) as { catalog: { id: string; title: string }[] }
      const courseId = catalog.find(({ title }) => title === program.title)?.id
      if (!courseId) throw new Error(`Тестовый курс «${program.title}» не найден`)
      const headers = { origin: urls.admin }
      const learner = await browser.newContext({
        baseURL: urls.admin,
        viewport: { width, height: 900 },
        extraHTTPHeaders: clientIp(),
      })
      let productId: string | undefined
      const productTitle = 'Весь курс на 30 дней'
      try {
        expect(
          (
            await request.put(`${sales}/settings`, { headers, data: { offerPath: '/oferta/' } })
          ).ok(),
        ).toBe(true)
        const product = await request.post(`${sales}/products`, {
          headers,
          data: {
            courseId,
            title: productTitle,
            priceKopecks: 300000,
            durationDays: 30,
            visible: true,
          },
        })
        expect(product.status()).toBe(201)
        productId = (await product.json()).id

        const page = await learner.newPage()
        const courseUrl = `/learn.html/courses/${program.slug}`
        if (!program.vocabulary) {
          // Во втором кабинете на сайте опубликован только курс по фотографии.
          await page.route('**/api/learn/app/courses', async (route) => {
            const response = await route.fetch()
            const courses = (await response.json()) as { slug: string }[]
            await route.fulfill({
              response,
              json: courses.filter(({ slug }) => slug === program.slug),
            })
          })
        }
        await page.goto('/learn.html/courses')
        const nav = page.getByRole('navigation', { name: 'Кабинет ученика' })
        await expect(page.getByRole('heading', { level: 1, name: 'Курсы' })).toBeVisible()
        const catalog = page.getByRole('region', { name: 'Все курсы' })
        const myCourses = page.getByRole('region', { name: 'Мои курсы' })
        await expect(myCourses).toHaveCount(0)
        const search = page.getByRole('searchbox', { name: 'Поиск по курсам' })
        await search.fill(program.title.toUpperCase())
        await expect(catalog.getByRole('article')).toHaveCount(1)
        const card = catalog.getByRole('article', { name: program.title })
        await expect(card.getByText(/бесплатно/i)).toBeVisible()
        await expect(card.getByRole('link')).toHaveCount(1)
        await search.clear()
        const placement = page.getByRole('region', { name: 'Не уверены в уровне?' })
        if (program.vocabulary) {
          await expect(placement.getByRole('link', { name: 'Пройти тест' })).toHaveAttribute(
            'href',
            `${courseUrl}/test`,
          )
        } else {
          await expect(placement).toHaveCount(0)
        }
        const menu = page.getByText('Меню', { exact: true })
        if (width < 1024) await menu.click()
        await expect(nav.getByRole('link', { name: 'Словарь' })).toHaveCount(
          program.vocabulary ? 1 : 0,
        )
        if (width < 1024) await menu.click()
        await capture(page, info, `${program.slug}-catalog`, width)

        await card.getByRole('link', { name: `Открыть курс: ${program.title}` }).click()
        const tabs = page.getByRole('tablist', { name: program.tabs })
        await expect(
          tabs.getByRole('tab', { name: program.firstTab, selected: true }),
        ).toBeVisible()
        const sizes = await tabs
          .getByRole('tab')
          .evaluateAll((elements) => elements.map((tab) => tab.getBoundingClientRect().top))
        expect(new Set(sizes).size).toBe(1)
        expect(await tabs.evaluate((el) => el.scrollWidth)).toBeLessThanOrEqual(
          (await tabs.evaluate((el) => el.clientWidth)) + 1,
        )
        await expect(
          tabs.getByText(program.firstTab.replace(/^\S+ /, ''), { exact: true }).first(),
        ).toHaveCSS('white-space', 'nowrap')
        await expect(
          page.getByRole('heading', { name: program.sectionTitle, exact: true }),
        ).toBeVisible()
        await expect(page.getByRole('link', { name: 'Тест уровня' })).toHaveCount(
          program.vocabulary ? 1 : 0,
        )
        await capture(page, info, `${program.slug}-course`, width)

        if (!program.vocabulary) await tabs.getByRole('tab', { name: program.secondTab }).click()
        const locked = page.getByRole('link', {
          name: new RegExp(`${program.lockedLesson}.*Платный · закрыт`),
        })
        const title = locked.getByText(program.lockedLesson)
        const status = locked.getByText('Платный · закрыт')
        await expect(status).toHaveCSS('white-space', 'nowrap')
        if (width === 390)
          expect((await status.boundingBox())?.y).toBeGreaterThan(
            (await title.boundingBox())?.y ?? 0,
          )
        await locked.click()
        await expect(
          page.getByRole('heading', { level: 1, name: program.lockedLesson }),
        ).toBeVisible()
        await expect(page.getByRole('note')).toContainText('Тестовый режим оплаты')
        const offer = page.getByRole('region', { name: productTitle })
        const scope = offer.getByRole('list', { name: 'Что входит' })
        await expect(scope).toContainText(program.productScope)
        await expect(scope).toContainText('Доступ на 30 дней')
        await expect(page.getByRole('radio')).toHaveCount(0)
        const allUnits = offer.getByText('Юниты в доступе', { exact: true })
        await allUnits.click()
        for (const name of program.units)
          await expect(offer.getByText(name, { exact: true })).toBeVisible()
        await allUnits.click()
        const login = page.getByRole('link', { name: 'Войти, чтобы оплатить' })
        const lockedUrl = page.url()
        await login.click()
        const email = `${program.slug}-${width}@e2e.test`
        await requestLearnCode(page, email)
        await enterLearnCode(page, email)
        await completeLearnRegistration(page)
        await expect(page).toHaveURL(lockedUrl)
        const pay = page.getByRole('button', { name: /^Оплатить/ })
        await expect(pay).toBeVisible()
        const summaryBox = await scope.boundingBox()
        const priceBox = await offer.getByText('Цена', { exact: true }).boundingBox()
        const payBox = await pay.boundingBox()
        expect(summaryBox && priceBox && payBox).toBeTruthy()
        expect((summaryBox?.y ?? 0) + (summaryBox?.height ?? 0)).toBeLessThan(priceBox?.y ?? 0)
        expect(priceBox?.y).toBeLessThan(payBox?.y ?? 0)
        await capture(page, info, `${program.slug}-purchase`, width)

        // «Мои курсы» — начатые и купленные (макет): курс с бесплатными уроками, который ещё не
        // начат, остаётся в общем каталоге со своей меткой
        await page.goto('/learn.html/courses')
        await expect(myCourses.getByRole('article', { name: program.title })).toHaveCount(0)
        await expect(
          catalog.getByRole('article', { name: program.title }).getByText(/бесплатно/i),
        ).toBeVisible()
        await capture(page, info, `${program.slug}-my-courses`, width)

        await page.goto(courseUrl)
        await page
          .getByRole('link', { name: new RegExp(`^${program.openLesson}.*Следующий`) })
          .click()
        const toc = page.getByRole('navigation', { name: 'Части урока' })
        const summary = page.locator('summary').filter({ hasText: 'В уроке ·' })
        await expect(page.getByText(`шаг 1 из ${program.parts}`, { exact: true })).toBeVisible()
        await expect(toc).toBeHidden()
        await summary.click()
        await expect(toc.getByRole('link')).toHaveCount(program.parts)
        await capture(page, info, `${program.slug}-lesson`, width)
        const exercise = toc.getByRole('link', { name: /^Упражнения/ })
        await exercise.click()
        await expect(
          page.getByText(`шаг ${program.parts - 1} из ${program.parts}`, { exact: true }),
        ).toBeVisible()
        await expect(page.getByRole('region', { name: 'Упражнения', exact: true })).toBeFocused()
        await expect(toc).toBeHidden()
        await page.getByRole('link', { name: 'Закрыть урок' }).click()

        if (program.vocabulary) {
          if (width === 390) await menu.click()
          await nav.getByRole('link', { name: 'Словарь' }).click()
          await expect(page.getByRole('link', { name: 'К урокам' })).toBeVisible()
          await expect(page.getByRole('link', { name: /^Повторить слова/ })).toHaveCount(0)
          const term = page.getByRole('textbox', { name: 'Слово или фраза' })
          if (width === 390) {
            await expect(term).toBeHidden()
            await page.locator('summary').filter({ hasText: '+ своё слово' }).click()
          }
          await term.fill('example')
          await page.getByRole('textbox', { name: 'Перевод' }).fill('пример')
          await page.getByRole('button', { name: 'Добавить' }).click()
          const sheet = page.getByRole('list', { name: 'Слова', exact: true })
          await expect(sheet.getByRole('button', { name: 'Прослушать example' })).toBeVisible()
          await expect(sheet.getByRole('button', { name: 'Удалить example' })).toBeVisible()
          await capture(page, info, `${program.slug}-vocab`, width)
          await page.getByRole('link', { name: /Повторить слова\s*1/ }).click()
          await expect(nav).toHaveCount(0)
          await expect(page.getByText('Карточка 1 из 1')).toBeVisible()
          await page.getByRole('button', { name: 'Показать ответ' }).click()
          await expect(page.getByRole('button', { name: /^Легко/ })).toContainText('Через 4 дня')
          await capture(page, info, `${program.slug}-review`, width)
          await page.keyboard.press('4')
          await expect(page.getByRole('heading', { name: 'Повторение завершено' })).toBeFocused()
          await expect(page.getByText(/\+1 XP/)).toBeVisible()
          await page.getByRole('link', { name: 'К словарю' }).click()
        }
        await page.clock.setFixedTime(new Date(2026, 11, 2, 12))
        if (width === 390) await menu.click()
        await nav.getByRole('link', { name: 'Прогресс' }).click()
        const week = page.getByRole('list', { name: 'Опыт по дням, XP' })
        await expect(week.getByRole('listitem')).toHaveCount(7)
        expect(
          new Set(
            await week
              .getByRole('listitem')
              .evaluateAll((days) => days.map((day) => day.getBoundingClientRect().top)),
          ).size,
        ).toBe(1)
        await expect(week.getByRole('listitem', { name: /вторник, 1 декабря/ })).toHaveCSS(
          'border-inline-start-style',
          'dashed',
        )
        const xp = page.getByText(/XP — очки за занятия/)
        await expect(xp).toContainText('за каждый верный ответ — 2')
        if (program.vocabulary) await expect(xp).toContainText('За повтор карточки — 1')
        else await expect(xp).not.toContainText(/повтор карточки|тест уровня/)
        await capture(page, info, `${program.slug}-progress`, width)
        expect(
          await page.locator('html').evaluate((element) => element.scrollWidth),
        ).toBeLessThanOrEqual(width)
        await page.goto(`${courseUrl}/test`)
        if (program.vocabulary) {
          await expect(
            page.getByRole('button', { name: 'Начать тест' }),
          ).toHaveAccessibleDescription('около 1 минуты')
        } else {
          await expect(page.getByRole('heading', { name: 'Страница не найдена' })).toBeVisible()
        }
      } finally {
        await learner.close()
        if (productId) await request.delete(`${sales}/products/${productId}`, { headers })
        await request.put(`${sales}/settings`, { headers, data: { offerPath } })
      }
    })
  }
}
