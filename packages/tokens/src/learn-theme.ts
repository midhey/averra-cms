import {
  contrastRatio,
  defaultThemePalette,
  mixColors,
  relativeLuminance,
  type Theme,
} from '@averra/schema'
import { cabinetHeadingWeight } from './fonts'
import { themeScales, themeVariables } from './index'

// До ответа сайта используем нейтральные цвета устройства. Шкалы у кабинета свои (@averra/ui)
const neutral = {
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
  '--color-backdrop': 'color-mix(in srgb, var(--color-text) 60%, transparent)',
  '--accent-link-line': 'var(--color-text)',
  '--font-body': 'system-ui, sans-serif',
  '--font-heading': 'var(--font-body)',
  '--font-heading-weight': '700',
  '--font-accent': 'var(--font-heading)',
  '--font-mono': 'monospace',
  '--radius': '0.5rem',
  '--learn-footer-fill': 'light-dark(CanvasText, Canvas)',
  '--learn-footer-ink': 'light-dark(Canvas, CanvasText)',
}

function cssRules(selector: string, rules: Record<string, string>) {
  return `${selector}{${Object.entries(rules)
    .map(([name, value]) => `${name}:${value}`)
    .join(';')}}`
}

/**
 * Шкала сайта (--space-6 = 1,5 rem, --text-*, --container) у кабинета расходится со шкалой
 * frontend-kit (--space-6 = 2 rem): кабинет живёт на шкале кита, а блоки сайта внутри него (плеер
 * урока, упражнения) — на своей. Обёртка таких блоков помечена data-site-scale
 */
const siteScale = (selector: string) =>
  cssRules(`${selector}[data-site-scale],${selector} [data-site-scale]`, themeScales)

/**
 * Корень кабинета и справочника. Токены кита (@averra/ui/learn) объявлены на :root и в разработке
 * встают в <head> позже темы: селектор с атрибутом сильнее, и тема сайта перекрывает значения
 * кита по умолчанию (--color-background, color-scheme) независимо от порядка стилей
 */
export const learnRoot = ':root[data-learn-theme]'

export const learnNeutralCss = cssRules(learnRoot, neutral) + siteScale(learnRoot)

export const learnBrowserColor = (theme: Theme) => theme.colors[theme.browserColor ?? 'background']

export function learnThemeCss(theme: Theme, selector = learnRoot) {
  const { accent, background, muted, onAccent, surface, text } = theme.colors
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
  const wash = hasTint
    ? 'color-mix(in srgb, var(--color-accent) 10%, var(--color-surface))'
    : 'var(--color-surface)'
  const scheme = relativeLuminance(background) < relativeLuminance(text) ? 'dark' : 'light'
  const palette = theme.palette ?? (scheme === 'light' ? defaultThemePalette : undefined)
  const paletteRules: Record<string, string> = {}
  if (palette) {
    const inkOn = (color: string) =>
      contrastRatio(surface, color) > contrastRatio(text, color) ? surface : text
    const lightestSticker = palette.stickers.reduce((lightest, color) =>
      relativeLuminance(color) > relativeLuminance(lightest) ? color : lightest,
    )
    palette.stickers.forEach((color, i) => {
      paletteRules[`--theme-sticker-${i + 1}`] = color
    })
    // На почти чёрных уровнях макет пишет тёплым золотым, а не светлым: смесь горчичного уровня
    // и первого стикера, если она читается (4,5:1)
    const warm = mixColors(palette.levels[2] ?? text, palette.stickers[0] ?? surface, 0.85)
    palette.levels.forEach((color, i) => {
      paletteRules[`--theme-level-${i + 1}`] = color
      paletteRules[`--theme-level-${i + 1}-text`] =
        relativeLuminance(color) < 0.05 && contrastRatio(warm, color) >= 4.5 ? warm : inkOn(color)
    })
    paletteRules['--theme-sticker-text'] = inkOn(lightestSticker)
  }
  // Светлый акцент на тёмной теме подходит кнопкам, а подвалу нужна тёмная подложка.
  const darkAccent = relativeLuminance(accent) < relativeLuminance(onAccent)
  const rules = {
    'color-scheme': scheme,
    '--font-heading-weight': String(cabinetHeadingWeight(theme.fonts.heading)),
    '--learn-accent-ink': accentInk,
    '--learn-note-ink': noteInk,
    '--learn-inverse-focus':
      contrastRatio(focus, accent) >= 3 ? 'var(--color-focus)' : 'var(--color-on-accent)',
    '--learn-wash': wash,
    '--learn-note-style': theme.fonts.accent ? 'normal' : 'italic',
    '--learn-footer-fill': darkAccent
      ? 'var(--color-accent)'
      : 'light-dark(var(--color-text), var(--color-background))',
    '--learn-footer-ink': darkAccent
      ? 'var(--color-on-accent)'
      : 'light-dark(var(--color-background), var(--color-text))',
  }
  return (
    cssRules(selector, { ...themeVariables(theme), ...rules, ...paletteRules }) +
    siteScale(selector)
  )
}
