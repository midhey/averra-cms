import {
  accentLinkLine,
  coverScrim,
  defaultTheme,
  hoverBackground,
  hoverColor,
  relativeLuminance,
  Theme,
  type ThemeColors,
} from '@averra/schema'
import { fontCatalog, fontStack, MONO } from './fonts'

export {
  allFontFiles,
  cabinetFontCss,
  cabinetFontFiles,
  cabinetHeadingWeight,
  type FontFile,
  fontCatalog,
  fontFaceCss,
  fontStack,
  themeFontCss,
  themeFontFiles,
} from './fonts'

/** Тема нового сайта — из @averra/schema: схема и её значения по умолчанию живут вместе */
export { defaultTheme }

export const themeRadii: Readonly<Record<Theme['radius'], string>> = {
  none: '0',
  small: '4px',
  medium: '8px',
  large: '16px',
}

// Шкалы отступов и размеров текста общие для всех сайтов: тема их не меняет, так сохраняется ритм
export const themeScales = {
  '--space-1': '0.25rem',
  '--space-2': '0.5rem',
  '--space-3': '0.75rem',
  '--space-4': '1rem',
  '--space-6': '1.5rem',
  '--space-8': '2rem',
  '--space-12': '3rem',
  '--space-16': '4rem',
  '--text-sm': '0.875rem',
  '--text-base': '1rem',
  '--text-lg': '1.125rem',
  '--text-xl': 'clamp(1.25rem, 1.1rem + 0.6vw, 1.5rem)',
  '--text-2xl': 'clamp(1.75rem, 1.4rem + 1.5vw, 2.5rem)',
  '--text-3xl': 'clamp(2.25rem, 1.6rem + 3vw, 3.75rem)',
  '--container': '72rem',
}

/**
 * Схема темы: тёмная, если фон темнее текста. По ней выбирают то, что от цветов темы не выводится
 * напрямую: color-scheme кабинета, чернила теней и затемнения
 */
export const themeScheme = (colors: Pick<ThemeColors, 'background' | 'text'>) =>
  relativeLuminance(colors.background) < relativeLuminance(colors.text) ? 'dark' : 'light'

/**
 * Чернила теней и затемнения. В светлой теме — цвет текста (тень того же оттенка, что и текст), в
 * тёмной — чёрный: от светлого текста под карточкой выходило светлое свечение, а под окном —
 * светлая вуаль вместо затемнения
 */
const shadowInk = (colors: Pick<ThemeColors, 'background' | 'text'>) =>
  themeScheme(colors) === 'dark' ? '#000000' : colors.text

/**
 * Переменные темы без шкал: цвета, шрифты, радиус. Шкалы сайта (themeScales) добавляет themeToCss;
 * кабинет ученика берёт шкалу frontend-kit (@averra/ui), а шкалу сайта — только блокам сайта
 */
export function themeVariables(theme: Theme): Record<string, string> {
  // Строка уходит в страницу как есть, поэтому тему ещё раз проверяем схемой
  const { colors, fonts, radius, focus } = Theme.parse(theme)
  return {
    '--color-background': colors.background,
    '--color-surface': colors.surface,
    '--color-text': colors.text,
    '--color-muted': colors.muted,
    '--color-accent': colors.accent,
    '--color-on-accent': colors.onAccent,
    '--color-border': colors.border,
    // Фон кнопки под курсором: заметно другой в любой теме, текст на нём читается (hoverColor).
    // «На акценте» — для кнопки цвета «Текст на акценте» (форма подвала на акценте)
    '--color-accent-hover': hoverColor(colors.accent, colors.onAccent),
    '--color-on-accent-hover': hoverColor(colors.onAccent, colors.accent),
    // Пункты меню шапки под курсором: подложка заметна на фоне («Подложка»), а «Цвет акцента»
    // почти цвета текста дополняется подчёркиванием — наведение видно в любой теме
    '--color-background-hover': hoverBackground(colors),
    '--accent-link-line': accentLinkLine(colors.accent, colors.text),
    // Затемнение фото «Первого экрана» на фото: посчитано так, чтобы текст читался над любым фото
    '--cover-scrim': String(coverScrim(colors)),
    '--font-heading': fontStack(fonts.heading),
    '--font-body': fontStack(fonts.body),
    // Акцентный шрифт (рукописные подписи, цифры): не выбран — как у заголовков
    '--font-accent': fonts.accent ? fontStack(fonts.accent) : 'var(--font-heading)',
    // Моноширинный (номера, надзаголовки, код): не выбран — шрифт устройства
    '--font-mono': fonts.mono ? fontStack(fonts.mono) : MONO,
    '--font-heading-weight': String(fontCatalog[fonts.heading].headingWeight),
    '--radius': themeRadii[radius],
    // Кольцо фокуса: свой цвет темы, иначе акцент (base.css, :focus-visible)
    '--color-focus': focus ?? colors.accent,
    // Тени карточек, шапки, уведомлений: светлая тема — цвет текста, тёмная — чёрный (shadowInk)
    '--color-shadow': shadowInk(colors),
    // Затемнение под окном сайта: чернила теней, полупрозрачные (#RRGGBBAA)
    '--color-backdrop': `${shadowInk(colors)}99`,
  }
}

/** Тема целиком — одна строка CSS-переменных для <style> в <head> */
export function themeToCss(theme: Theme): string {
  const vars = { ...themeScales, ...themeVariables(theme) }
  const declarations = Object.entries(vars).map(([name, value]) => `${name}:${value}`)
  return `:root{${declarations.join(';')}}`
}
