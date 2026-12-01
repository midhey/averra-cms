import { contrastRatio, mixColors, relativeLuminance, type Theme } from '@averra/schema'
import { themeScales, themeToCss } from './index'

// До ответа сайта сохраняем размеры кабинета и используем нейтральные цвета устройства.
const neutral = {
  ...themeScales,
  'color-scheme': 'light dark',
  '--color-background': 'Canvas',
  '--color-surface': 'Canvas',
  '--color-text': 'CanvasText',
  '--color-muted': 'GrayText',
  '--color-accent': 'var(--color-text)',
  '--color-on-accent': 'var(--color-background)',
  '--color-accent-hover': 'var(--color-muted)',
  '--color-on-accent-hover': 'var(--color-background)',
  '--color-background-hover': 'color-mix(in srgb, var(--color-text) 10%, var(--color-background))',
  '--color-border': 'color-mix(in srgb, var(--color-text) 25%, var(--color-background))',
  '--color-focus': 'var(--color-text)',
  '--font-body': 'system-ui, sans-serif',
  '--font-heading': 'var(--font-body)',
  '--font-heading-weight': '700',
  '--font-accent': 'var(--font-heading)',
  '--font-mono': 'monospace',
  '--radius': '0.5rem',
}

function cssRules(selector: string, rules: Record<string, string>) {
  return `${selector}{${Object.entries(rules)
    .map(([name, value]) => `${name}:${value}`)
    .join(';')}}`
}

export const learnNeutralCss = cssRules(':root', neutral)

export const learnBrowserColor = (theme: Theme) => theme.colors[theme.browserColor ?? 'background']

export function learnThemeCss(theme: Theme, selector = ':root') {
  const { accent, background, muted, surface, text } = theme.colors
  const focus = theme.focus ?? accent
  const tint = mixColors(accent, surface, 0.1)
  const hasTint = [text, muted].every((ink) => contrastRatio(ink, tint) >= 4.5)
  // У акцента сайта на подложках допустимо 3:1, а мелким подписям и ссылкам нужно 4,5:1.
  const readable = (ink: string) =>
    [background, surface, hasTint ? tint : surface].every((base) => contrastRatio(ink, base) >= 4.5)
  const ink = (color: string, role: string, fallback: string) => {
    if (readable(color)) return `var(${role})`
    return readable(mixColors(color, text, 0.75))
      ? `color-mix(in srgb, var(${role}) 75%, var(--color-text))`
      : fallback
  }
  const accentInk = ink(accent, '--color-accent', 'var(--color-text)')
  const noteInk = ink(focus, '--color-focus', accentInk)
  const marker =
    contrastRatio(text, mixColors(focus, background, 0.22)) >= 4.5
      ? 'color-mix(in srgb, var(--color-focus) 22%, var(--color-background))'
      : 'var(--color-background)'
  const wash = hasTint
    ? 'color-mix(in srgb, var(--color-accent) 10%, var(--color-surface))'
    : 'var(--color-surface)'
  const scheme = relativeLuminance(background) < relativeLuminance(text) ? 'dark' : 'light'
  const rules = {
    'color-scheme': scheme,
    '--learn-accent-ink': accentInk,
    '--learn-note-ink': noteInk,
    '--learn-inverse-focus':
      contrastRatio(focus, accent) >= 3 ? 'var(--color-focus)' : 'var(--color-on-accent)',
    '--learn-marker': marker,
    '--learn-wash': wash,
    '--learn-note-style': theme.fonts.accent ? 'normal' : 'italic',
  }
  return themeToCss(theme).replace(':root', selector) + cssRules(selector, rules)
}
