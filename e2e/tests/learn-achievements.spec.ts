import { LearnCabinetSettings, learnAchievementIcons } from '@averra/schema'
import { expect, sites, test } from './fixtures'

test('сохранённый в админке значок виден ученику на странице «Прогресс»', async ({
  demoSite,
  page,
}) => {
  const param = { siteId: demoSite.id }
  const settings = sites[':siteId'].learn.settings
  const original = LearnCabinetSettings.parse(await (await settings.$get({ param })).json())
  try {
    await page.goto('/')
    const menu = page.getByRole('list', { name: 'Обучение' })
    await menu.getByRole('link', { name: 'Настройки кабинета' }).click()
    const first = page.getByRole('group', { name: 'Первый шаг' })
    await expect(first).toBeVisible()
    await page.setViewportSize({ width: 375, height: 812 })
    const html = page.locator('html')
    expect(await html.evaluate((element) => element.scrollWidth)).toBeLessThanOrEqual(375)
    const medal = first.getByRole('radio', { name: 'Медаль' })
    await expect(first.getByRole('radio', { name: 'Флаг' })).toBeChecked()
    await medal.check()
    await expect(medal).toBeChecked()
    await page.getByRole('button', { name: 'Сохранить' }).click()
    await expect(page.getByText('Настройки сохранены')).toBeVisible()

    await page.goto('/learn.html')
    await page
      .getByRole('navigation', { name: 'Кабинет ученика' })
      .getByRole('link', { name: 'Прогресс' })
      .click()
    const badge = page.getByRole('listitem').filter({
      has: page.getByRole('heading', { name: 'Первый шаг', exact: true }),
    })
    await expect(badge.locator('svg path')).toHaveAttribute('d', learnAchievementIcons.medal.path)
    expect(await html.evaluate((element) => element.scrollWidth)).toBeLessThanOrEqual(375)
  } finally {
    expect((await settings.$put({ param, json: original })).status).toBe(200)
  }
})
