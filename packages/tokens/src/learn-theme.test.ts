import {
  contrastRatio,
  defaultTheme,
  defaultThemePalette,
  mixColors,
  themePresets,
} from '@averra/schema'
import { describe, expect, it } from 'vitest'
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

describe('горчица и подписи на заливке акцентом — по контрасту (TOK-1)', () => {
  const darkPalette = {
    ...dark,
    palette: {
      levels: defaultThemePalette.levels,
      stickers: ['#2b2f1c', '#3a2430', '#1f2a33', '#302820'],
    },
  }
  // Светлая тема со светлым акцентом: горчица на нём сливается, как в «Ночной»
  const lightAccent = {
    ...defaultTheme,
    colors: { ...defaultTheme.colors, accent: '#f0c04a', onAccent: '#1a1408' },
  }
  const themes = [
    ['по умолчанию', defaultTheme],
    ['тёмная без палитры', dark],
    ['тёмная с тёмной палитрой', darkPalette],
    ['светлая со светлым акцентом', lightAccent],
    ...themePresets.map((preset) => [preset.title, preset.theme] as const),
  ] as const

  it.each(themes)(
    '«%s»: подпись кнопки highlight и подписи на акценте — не меньше 4,5:1',
    (_title, theme) => {
      const css = learnThemeCss(theme)
      const { accent } = theme.colors
      const highlight = hexOf(css, '--learn-highlight')
      const ink = hexOf(css, '--learn-highlight-ink')
      const label = hexOf(css, '--learn-on-primary-accent')
      expect(contrastRatio(ink, highlight)).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(label, accent)).toBeGreaterThanOrEqual(4.5)
      // Кнопка лежит на карточке цвета акцента — её видно на карточке
      expect(contrastRatio(highlight, accent)).toBeGreaterThanOrEqual(2)
    },
  )

  it('светлые готовые темы оставляют горчицу макета на кнопке, «Ночная» — наоборот', () => {
    const mustard = mixColors(
      defaultThemePalette.levels[2] as string,
      defaultThemePalette.stickers[0] as string,
      0.7,
    )
    for (const preset of themePresets.filter((item) => item.id !== 'night')) {
      expect(hexOf(learnThemeCss(preset.theme), '--learn-highlight'), preset.title).toBe(mustard)
    }
    const night = themePresets.find((item) => item.id === 'night')?.theme
    if (!night) throw new Error('нет «Ночной»')
    const css = learnThemeCss(night)
    // На жёлтом акценте горчица сливается (1,1:1): заливка — «текст на акценте», подпись — акцент
    expect(hexOf(css, '--learn-highlight')).toBe(night.colors.onAccent)
    expect(hexOf(css, '--learn-highlight-ink')).toBe(night.colors.accent)
  })

  it('«Строгая»: горчица и так читается на чёрном акценте — подпись не сдвигается', () => {
    const strict = themePresets.find((item) => item.id === 'strict')?.theme
    if (!strict) throw new Error('нет «Строгой»')
    const css = learnThemeCss(strict)
    expect(hexOf(css, '--learn-on-primary-accent')).toBe(hexOf(css, '--learn-highlight'))
  })
})

describe('приглушённый текст на приглушённой и «вдавленной» поверхности (TOK-5)', () => {
  /** Приглушённый ровно на пределе 4,5:1 к белой поверхности */
  const edge = {
    ...defaultTheme,
    colors: { ...defaultTheme.colors, background: '#ffffff', surface: '#ffffff', muted: '#767676' },
  }

  it('готовые темы с запасом: приглушённый остаётся цветом темы', () => {
    for (const preset of themePresets) {
      expect(learnThemeCss(preset.theme), preset.title).toContain(
        '--learn-muted-ink:var(--color-muted)',
      )
    }
  })

  it('приглушённый на пределе сдвигается к тексту и читается на всех четырёх подложках', () => {
    const { background, surface, text, muted } = edge.colors
    expect(contrastRatio(muted, surface)).toBeGreaterThanOrEqual(4.5)
    const ink = hexOf(learnThemeCss(edge), '--learn-muted-ink')
    expect(ink).not.toBe(muted)
    // Доли — как у --color-surface-muted и --color-surface-inset в themes/_learn.scss
    const bases = [
      background,
      surface,
      mixColors(text, surface, 0.06),
      mixColors(text, background, 0.04),
    ]
    for (const base of bases) expect(contrastRatio(ink, base), base).toBeGreaterThanOrEqual(4.5)
  })
})

describe('тени и затемнение по схеме темы (TOK-3)', () => {
  it('светлая тема — от цвета текста, тёмная — чёрные', () => {
    expect(learnThemeCss(defaultTheme)).toContain(`--color-shadow:${defaultTheme.colors.text}`)
    const css = learnThemeCss(dark)
    expect(css).toContain('--color-shadow:#000000')
    expect(css).toContain('--color-backdrop:#00000099')
  })
})

/** Значение переменной из CSS темы как есть (#RRGGBB или var(…)) */
function hexOf(css: string, name: string) {
  const value = css.match(new RegExp(`${name}:([^;}]+)`, 'u'))?.[1]
  if (!value) throw new Error(`нет ${name}`)
  return value
}
