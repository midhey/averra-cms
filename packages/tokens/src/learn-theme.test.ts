import { contrastRatio, defaultTheme, defaultThemePalette, themePresets } from '@averra/schema'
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
  // Стикеры там тёмные — чернила на них светлые (было 1,2:1)
  expect(css).toContain('--sticker-ink-l:92%')
})

it('светлая тема: чернила стикеров остаются тёмными', () => {
  const css = learnThemeCss(defaultTheme)
  expect(css).not.toMatch(/sticker(-\d)?-ink-l/u)
})

it('явная палитра: светлые чернила только у тёмных стикеров', () => {
  const palette = {
    levels: defaultThemePalette.levels,
    stickers: ['#2b2f1c', '#f6e7a8', '#3a2430', '#e9f1ff'],
  }
  const css = learnThemeCss({ ...dark, palette })
  expect(css).toContain('--theme-sticker-1-ink-l:92%')
  expect(css).toContain('--theme-sticker-3-ink-l:92%')
  expect(css).not.toContain('--theme-sticker-2-ink-l')
  expect(css).not.toContain('--theme-sticker-4-ink-l')
  expect(css).not.toContain('--sticker-ink-l:')
})

it('в каждой готовой теме подписи на уровнях и стикерах читаются: не меньше 4,5:1', () => {
  for (const preset of themePresets) {
    const css = learnThemeCss(preset.theme)
    const value = (name: string) => css.match(new RegExp(`${name}:(#[0-9a-fA-F]{6})`, 'u'))?.[1]
    for (const index of defaultThemePalette.levels.keys()) {
      const level = value(`--theme-level-${index + 1}`)
      const ink = value(`--theme-level-${index + 1}-text`)
      if (!level || !ink) continue
      const label = `${preset.title}: уровень ${index + 1}`
      expect(contrastRatio(ink, level), label).toBeGreaterThanOrEqual(4.5)
    }
  }
})
