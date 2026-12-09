import {
  LearnCabinetSettings,
  learnAchievementIcons,
  learnAchievementImagePath,
} from '@averra/schema'
import { expect, sites, test } from './fixtures'

test('кабинет показывает встроенный значок и своё достижение с картинкой из медиатеки', async ({
  demoSite,
  page,
}) => {
  const param = { siteId: demoSite.id }
  const settings = sites[':siteId'].learn.settings
  const original = LearnCabinetSettings.parse(await (await settings.$get({ param })).json())
  const fileName = 'learn-badge.svg'
  let mediaId: string | undefined
  try {
    await page.goto('/')
    const menu = page.getByRole('list', { name: 'Обучение' })
    await menu.getByRole('link', { name: 'Настройки кабинета' }).click()
    await page.getByRole('button', { name: 'Изменить: Первый шаг' }).click()
    const first = page.getByRole('group', { name: 'Встроенный значок: Первый шаг' })
    await expect(first).toBeVisible()
    await page.setViewportSize({ width: 375, height: 812 })
    const html = page.locator('html')
    expect(await html.evaluate((element) => element.scrollWidth)).toBeLessThanOrEqual(375)
    const medal = first.getByRole('radio', { name: 'Медаль' })
    await expect(first.getByRole('radio', { name: 'Флаг' })).toBeChecked()
    await medal.check()
    await expect(medal).toBeChecked()
    await expect(page.getByRole('button', { name: 'По умолчанию: Первый шаг' })).toBeVisible()
    await page.getByRole('button', { name: 'Добавить достижение' }).click()
    await page.getByRole('textbox', { name: 'Название', exact: true }).fill('Свой значок')
    await page.getByRole('textbox', { name: 'Описание', exact: true }).fill('Завершить урок')
    // На экране есть и поля логотипа кабинета: картинка — в разделе «Достижения»
    await page
      .getByRole('region', { name: 'Достижения', exact: true })
      .getByRole('button', { name: 'Выбрать картинку' })
      .click()
    const picker = page.getByRole('dialog', { name: /Медиатека/ })
    await picker.locator('input[type="file"]').setInputFiles({
      name: fileName,
      mimeType: 'image/svg+xml',
      buffer: Buffer.from(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><circle cx="16" cy="16" r="14"/></svg>',
      ),
    })
    await picker.getByRole('button', { name: /Выбрать «learn-badge\.svg»/ }).click()
    await expect(picker).toHaveCount(0)
    await page.getByRole('button', { name: 'Сохранить' }).click()
    await expect(page.getByText('Настройки сохранены')).toBeVisible()
    const saved = LearnCabinetSettings.parse(await (await settings.$get({ param })).json())
    mediaId = saved.achievements?.custom.find(({ title }) => title === 'Свой значок')?.mediaId
    if (!mediaId) throw new Error('Не сохранена картинка достижения')

    await page.goto('/learn.html')
    await page.getByText('Меню', { exact: true }).click()
    await page
      .getByRole('navigation', { name: 'Кабинет ученика' })
      .getByRole('link', { name: 'Прогресс' })
      .click()
    const badge = page.getByRole('listitem').filter({
      has: page.getByRole('heading', { name: 'Первый шаг', exact: true }),
    })
    await expect(badge.locator('svg path')).toHaveAttribute('d', learnAchievementIcons.medal.path)
    const image = page.getByRole('img', { name: 'Свой значок' })
    await expect(image).toBeVisible()
    await expect(image).toHaveAttribute('src', learnAchievementImagePath(mediaId))
    await expect
      .poll(async () => await image.evaluate((element) => element.naturalWidth))
      .toBeGreaterThan(0)
    expect(await html.evaluate((element) => element.scrollWidth)).toBeLessThanOrEqual(375)
  } finally {
    expect(
      (
        await settings.$put({
          param,
          json: { ...original, achievements: original.achievements ?? { builtIn: {}, custom: [] } },
        })
      ).status,
    ).toBe(200)
    if (mediaId)
      expect(
        (await sites[':siteId'].media[':mediaId'].$delete({ param: { ...param, mediaId } })).status,
      ).toBe(204)
  }
})
