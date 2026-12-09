import { defaultTheme, defaultThemePalette } from '@averra/schema'
import { expect, it } from 'vitest'
import { learnThemeCss } from './learn-theme'

const dark = {
  ...defaultTheme,
  colors: { ...defaultTheme.colors, background: '#16181d', surface: '#252a34', text: '#ffffff' },
}

it('в светлой теме без палитры использует все цвета макета', () => {
  const css = learnThemeCss(defaultTheme)
  for (const [index, color] of defaultThemePalette.stickers.entries()) {
    expect(css).toContain(`--theme-sticker-${index + 1}:${color}`)
  }
  for (const [index, color] of defaultThemePalette.levels.entries()) {
    expect(css).toContain(`--theme-level-${index + 1}:${color}`)
  }
})

it('выводит явную палитру и выбирает текст по контрасту с уровнем и самым светлым стикером', () => {
  const palette = {
    levels: ['#111111', '#ffffff', ...defaultThemePalette.levels.slice(2)],
    stickers: ['#000000', '#222222', '#333333', '#ffffff'],
  }
  const css = learnThemeCss({ ...dark, palette })
  expect(css).toContain('--theme-level-1:#111111')
  // Почти чёрный уровень — тёплым золотым (горчичный уровень, смешанный с первым стикером)
  expect(css).toContain('--theme-level-1-text:#c59c5a')
  expect(css).toContain('--theme-level-2:#ffffff')
  expect(css).toContain(`--theme-level-2-text:${dark.colors.surface}`)
  expect(css).toContain('--theme-sticker-1:#000000')
  expect(css).toContain('--theme-sticker-4:#ffffff')
  expect(css).toContain(`--theme-sticker-text:${dark.colors.surface}`)
})

it('в тёмной теме без палитры оставляет расчётные токены', () => {
  const css = learnThemeCss(dark)
  expect(css).toContain('color-scheme:dark')
  expect(css).not.toMatch(/--theme-(sticker|level)/u)
})
