import { defaultHeader, defaultTheme, themePresets } from '@averra/schema'
import { clientIp } from './client-ip'
import { expect, sites, test } from './fixtures'

test.use({ storageState: { cookies: [], origins: [] } })

test('первый кадр уже в опубликованной теме, пока главная и JSON темы ещё грузятся', async ({
  demoSite,
  page,
}) => {
  const night = themePresets.find(({ id }) => id === 'night')?.theme
  if (!night) throw new Error('Ночная тема не найдена')
  const theme = {
    ...night,
    colors: { ...night.colors, accent: '#f5c04a' },
    fonts: { ...night.fonts, heading: 'playfair-display' as const },
    browserColor: 'accent' as const,
  }
  const param = { siteId: demoSite.id }
  const api = sites[':siteId']
  const brand = {
    ...defaultHeader,
    brand: 'text' as const,
    logoText: 'Школа «Первый урок»',
    logoMark: 'П',
  }
  const requests = Promise.withResolvers<void>()
  await page.setExtraHTTPHeaders(clientIp())
  try {
    expect((await api.theme.$put({ param, json: theme })).status).toBe(200)
    expect((await api.theme.publish.$post({ param })).status).toBe(200)
    expect((await api.header.$put({ param, json: brand })).status).toBe(200)
    expect((await api.header.publish.$post({ param })).status).toBe(200)

    await page.route(/\/api\/learn\/app\/(?:courses|theme)$/, async (route) => {
      await requests.promise
      await route.continue()
    })
    const script = page.waitForResponse('**/api/learn/app/theme.js')
    await page.goto('/learn.html')
    expect((await script).ok()).toBe(true)
    const title = page.getByRole('banner').getByRole('link', { name: brand.logoText })
    await expect(title).toBeVisible()
    await expect(title).toHaveCSS('font-family', /Playfair Display/)
    await expect(page.locator('html')).toHaveCSS('--color-accent', theme.colors.accent)
    await expect(page.locator('body')).toHaveCSS('color-scheme', 'dark')
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute(
      'content',
      theme.colors.accent,
    )
    const loading = page.getByRole('status').and(page.locator('[aria-busy="true"]'))
    await expect(loading).toBeVisible()
    await expect(loading.getByText('Загружаем главную')).toHaveCSS('clip-path', 'inset(50%)')

    requests.resolve()
    await expect(
      page.getByRole('heading', { name: /^Английский для начинающих/, level: 1 }),
    ).toBeVisible()
    await expect(loading).toHaveCount(0)
  } finally {
    requests.resolve()
    expect((await api.theme.$put({ param, json: defaultTheme })).status).toBe(200)
    expect((await api.theme.publish.$post({ param })).status).toBe(200)
    expect((await api.header.$delete({ param })).status).toBe(200)
    expect((await api.header.$put({ param, json: defaultHeader })).status).toBe(200)
  }
})
