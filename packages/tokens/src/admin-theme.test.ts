import { contrastRatio, defaultTheme, relativeLuminance, themePresets } from '@averra/schema'
import { describe, expect, it } from 'vitest'
import { adminSiteVariables } from './admin-theme'

const vallex = {
  ...defaultTheme,
  colors: { ...defaultTheme.colors, background: '#f3ece0', accent: '#213d32', border: '#d6cdbb' },
  focus: '#b85418',
} as const

const themes = [
  ['Vallex', vallex],
  ['светло-жёлтый акцент', { ...vallex, colors: { ...vallex.colors, accent: '#fff184' } }],
  ['почти белый фон', { ...vallex, colors: { ...vallex.colors, background: '#feffff' } }],
  ['тёмный сайт', themePresets.find(({ id }) => id === 'night')?.theme],
] as const

describe.each(themes)('оформление админки: %s', (_name, theme) => {
  it.each(['light', 'dark'] as const)('выдаёт контрастные роли в режиме %s', (mode) => {
    const variables = adminSiteVariables(theme)
    function role(name: string) {
      const value = variables?.[`--admin-site-${mode}-${name}`]
      if (!value) throw new Error(`Нет цвета ${name}`)
      return value
    }

    const surfaces = [role('background'), role('wash'), mode === 'light' ? '#c0c0c0' : '#555555']
    for (const background of surfaces) {
      expect(contrastRatio(role('accent'), background)).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(role('accent-hover'), background)).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(role('focus'), background)).toBeGreaterThanOrEqual(3)
      expect(contrastRatio(role('border'), background)).toBeGreaterThanOrEqual(3)
    }
    for (const background of [role('accent'), role('accent-hover')]) {
      expect(contrastRatio(role('on-accent'), background)).toBeGreaterThanOrEqual(4.5)
    }
    expect(contrastRatio(role('accent'), role('accent-hover'))).toBeGreaterThanOrEqual(1.15)
  })
})

it('сохраняет читаемый зелёный и получает более светлый зелёный в тёмном режиме', () => {
  const variables = adminSiteVariables(vallex)
  expect(variables?.['--admin-site-light-accent']).toBe('#213d32')
  const dark = variables?.['--admin-site-dark-accent'] ?? ''
  expect(relativeLuminance(dark)).toBeGreaterThan(relativeLuminance('#213d32'))
  const red = Number.parseInt(dark.slice(1, 3), 16)
  const green = Number.parseInt(dark.slice(3, 5), 16)
  const blue = Number.parseInt(dark.slice(5, 7), 16)
  expect(green - red).toBeGreaterThan(20)
  expect(blue).toBeGreaterThan(red)
  expect(variables?.['--admin-site-dark-on-accent']).toBe('#000000')
  expect(variables?.['--admin-site-light-background']).not.toBe(
    variables?.['--admin-site-light-sidebar'],
  )
})

it('из светло-жёлтого акцента делает более тёмный акцент для светлого фона', () => {
  const variables = adminSiteVariables(themes[1][1])
  expect(relativeLuminance(variables?.['--admin-site-light-accent'] ?? '')).toBeLessThan(
    relativeLuminance('#fff184'),
  )
  expect(variables?.['--admin-site-dark-accent']).toBe('#fff184')
})

it('использует радиус сайта и принимает только типизированные значения', () => {
  const rich = {
    ...vallex,
    radius: 'large',
    fonts: { heading: 'lora', body: 'manrope' },
    windowCss: ':scope { background: url(media:sample) }',
    background: { mediaId: '315f0821-030e-4289-820e-bbdf7c1f5968' },
  }
  const variables = adminSiteVariables(rich)
  expect(variables?.['--admin-site-radius']).toBe('16px')
  expect(variables).toEqual({ ...adminSiteVariables({ ...vallex, radius: 'large' }) })
  expect(adminSiteVariables({ ...rich, focus: 'url(https://example.invalid)' })).toBeUndefined()
  expect(adminSiteVariables({ ...rich, radius: '2rem' })).toBeUndefined()
})
