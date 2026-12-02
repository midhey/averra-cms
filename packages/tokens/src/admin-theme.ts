import { contrastRatio, HOVER_CONTRAST_MIN, hoverColor, mixColors, Theme } from '@averra/schema'
import { themeRadii } from './index'

type Mode = 'light' | 'dark'

export type AdminSiteVariables = Readonly<Record<`--admin-site-${string}`, string>>

const white = '#ffffff'
const black = '#000000'
// Поверхности Averra, включая наведение и нажатие, лежат по одну сторону от этих границ.
// Одной проверки на границе хватает и для ссылки, и для кольца на любой из поверхностей.
const surfaceLimit = { light: '#c0c0c0', dark: '#555555' }

function withContrast(color: string, surface: string, min: number, toward: string) {
  if (contrastRatio(color, surface) >= min) return color
  // Сначала сдвигаем каналы на одну величину: так тёмно-зелёный остаётся заметно зелёным.
  // Если канал упёрся в границу и контраста всё ещё мало, приближаемся к белому или чёрному.
  const channels = [1, 3, 5].map((offset) => Number.parseInt(color.slice(offset, offset + 2), 16))
  const shift = toward === white ? 255 - Math.max(...channels) : -Math.min(...channels)
  const edge = `#${channels.map((channel) => (channel + shift).toString(16).padStart(2, '0')).join('')}`
  const target = contrastRatio(edge, surface) >= min ? edge : toward
  for (let step = 1; step < 100; step += 1) {
    const candidate = mixColors(target, color, step / 100)
    if (contrastRatio(candidate, surface) >= min) return candidate
  }
  return target
}

function accentRoles(mode: Mode, { colors, focus }: Theme) {
  const dark = mode === 'dark'
  const toward = dark ? white : black
  const ink = dark ? black : white
  const surface = surfaceLimit[mode]
  const accent = withContrast(colors.accent, surface, 4.5, toward)
  const hover = hoverColor(accent, ink)
  return {
    [`--admin-site-${mode}-accent`]: accent,
    [`--admin-site-${mode}-accent-hover`]:
      contrastRatio(hover, surface) >= 4.5 &&
      contrastRatio(hover, ink) >= 4.5 &&
      contrastRatio(hover, accent) >= HOVER_CONTRAST_MIN
        ? hover
        : withContrast(accent, accent, HOVER_CONTRAST_MIN, toward),
    [`--admin-site-${mode}-on-accent`]: ink,
    [`--admin-site-${mode}-focus`]: withContrast(focus ?? colors.accent, surface, 3, toward),
    [`--admin-site-${mode}-border`]: withContrast(colors.border, surface, 3, toward),
    [`--admin-site-${mode}-wash`]: mixColors(accent, dark ? '#202329' : white, dark ? 0.12 : 0.08),
  }
}

/** Только проверенные значения для слоя ролей админки и ранней отрисовки. */
export function adminSiteVariables(theme: unknown): AdminSiteVariables | undefined {
  const parsed = Theme.safeParse(theme)
  if (!parsed.success) return undefined
  const { colors, radius } = parsed.data
  // Светлые подложки удерживают контраст даже с приглушённым текстом Averra.
  const background = withContrast(mixColors(colors.background, white, 0.82), '#6c6c6c', 4.5, white)
  return {
    ...accentRoles('light', parsed.data),
    ...accentRoles('dark', parsed.data),
    '--admin-site-light-background': background,
    '--admin-site-light-sidebar': mixColors(white, background, 0.35),
    // Холст до загрузки стилей того же цвета, что тёмная тема Averra.
    '--admin-site-dark-background': '#17191f',
    '--admin-site-radius': themeRadii[radius],
  }
}
