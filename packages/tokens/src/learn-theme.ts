import {
  contrastRatio,
  defaultThemePalette,
  mixColors,
  relativeLuminance,
  type Theme,
} from '@averra/schema'
import { cabinetHeadingWeight } from './fonts'
import { themeScales, themeScheme, themeVariables } from './index'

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
  // Тени и затемнение в тёмной схеме устройства — чёрные: от светлого текста выходило свечение
  '--color-shadow': 'light-dark(var(--color-text), #000000)',
  '--color-backdrop': 'color-mix(in srgb, var(--color-shadow) 60%, transparent)',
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

/** Светлота светлых чернил на тёмном стикере (oklch): тот же оттенок, почти белый */
const LIGHT_STICKER_INK = '92%'

/** Светлый текст читается на стикере лучше тёмного */
const stickerNeedsLightInk = (color: string) =>
  contrastRatio('#ffffff', color) > contrastRatio('#1a1a1a', color)

/**
 * Цвета состояний кабинета: насыщенный и основной тон из палитры кита (packages/ui/src/foundation/
 * tokens/_primitives.scss — держать в согласии), доля основного в подложке и доля насыщенного в
 * тексте. Подложка — основной тон, смешанный с поверхностью темы; текст — насыщенный, смешанный с
 * текстом темы
 */
const STATE_TONES = {
  success: { strong: '#217a48', base: '#2f9a5a', surface: 0.16, ink: 0.7 },
  warning: { strong: '#7a4a00', base: '#e3a12f', surface: 0.18, ink: 0.75 },
  danger: { strong: '#a83232', base: '#d0453c', surface: 0.14, ink: 0.75 },
} as const

/** Белый или чёрный — что контрастнее на этом цвете (один из них даёт не меньше 4,58:1) */
const blackOrWhite = (color: string) =>
  contrastRatio('#ffffff', color) > contrastRatio('#000000', color) ? '#ffffff' : '#000000'

/**
 * Насколько «горчица» должна отличаться от заливки акцентом, на которой лежит кнопка highlight.
 * Это не порог чтения (подпись кнопки проверяется на 4,5:1 отдельно), а «кнопку видно на карточке»:
 * в «Яркой» горчица на оранжевом — 2,9:1 и читается кнопкой, в «Ночной» на жёлтом акценте — 1,1:1
 * и кнопка сливается с карточкой
 */
const HIGHLIGHT_ON_CARD_MIN = 2

/** Тёплый (красно-оранжевый) цвет: им фокус годится в «красную ручку» ошибок */
function isWarm(hex: string) {
  const [r, g, b] = [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16)) as [
    number,
    number,
    number,
  ]
  return r > g && r > b && r - b > 60
}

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
  // Текст состояний — насыщенный тон, смешанный с текстом темы настолько, чтобы на своей подложке и
  // на поверхности было 4,5:1. Иначе в тёмной теме «внимание» выходило 2,6:1, а «успех» — 4:1
  const stateInk = ({
    strong,
    base,
    surface: share,
    ink: start,
  }: (typeof STATE_TONES)[keyof typeof STATE_TONES]) => {
    const under = mixColors(base, surface, share)
    for (let weight = start; weight > 0; weight -= 0.05) {
      const color = mixColors(strong, text, weight)
      if (contrastRatio(color, under) >= 4.5 && contrastRatio(color, surface) >= 4.5) return color
    }
    return text
  }
  // Ошибка — красным. «Красная ручка учителя» цветом фокуса — только у тёплого фокуса, который
  // читается на подложке ошибки: синий или зелёный фокус делал неверный ответ похожим на выбранный
  const dangerUnder = mixColors(STATE_TONES.danger.base, surface, STATE_TONES.danger.surface)
  const focusInk = [focus, mixColors(focus, text, 0.75)].find(
    (color) => readable(color) && contrastRatio(color, dangerUnder) >= 4.5,
  )
  const dangerInk =
    isWarm(focus) && focusInk ? 'var(--learn-note-ink)' : stateInk(STATE_TONES.danger)
  const wash = hasTint
    ? 'color-mix(in srgb, var(--color-accent) 10%, var(--color-surface))'
    : 'var(--color-surface)'
  const scheme = themeScheme(theme.colors)
  const palette = theme.palette ?? (scheme === 'light' ? defaultThemePalette : undefined)
  // «Горчица» макета — горчичный уровень, смешанный с первым стикером. Раньше её смешивал CSS
  // (color-mix в _learn.scss) без проверки контраста: подписи на заливке акцентом выходили 1,6–3,9:1.
  // Тёмная тема без своей палитры берёт горчицу палитры макета: расчётный уровень там — поворот
  // оттенка акцента, и «горчица» становилась серо-бирюзовой
  const mustardSource = palette ?? defaultThemePalette
  const mustard = mixColors(
    mustardSource.levels[2] ?? accent,
    mustardSource.stickers[0] ?? surface,
    0.7,
  )
  // Подпись на заливке: текст темы, как на макете; не читается — поверхность или фон, затем белый
  // или чёрный
  const inkOnFill = (fill: string) =>
    [text, surface, background].find((ink) => contrastRatio(ink, fill) >= 4.5) ?? blackOrWhite(fill)
  // Кнопка highlight стоит на карточке цвета акцента. Горчица, неотличимая от неё, — наоборот:
  // заливка «текстом на акценте», подпись — акцентом (эту пару тема проверяет на 4,5:1 при сохранении)
  const highlightVisible = contrastRatio(mustard, accent) >= HIGHLIGHT_ON_CARD_MIN
  const highlight = highlightVisible ? mustard : onAccent
  const highlightInk = highlightVisible
    ? inkOnFill(mustard)
    : contrastRatio(accent, onAccent) >= 4.5
      ? accent
      : blackOrWhite(onAccent)
  // Мелкие подписи горчицей на заливке акцентом («Следующий урок», «С чего начать», «Пройден»):
  // горчица, сдвинутая к «тексту на акценте», пока не прочтётся на 4,5:1
  const onPrimaryAccent = (() => {
    for (let step = 10; step >= 0; step -= 1) {
      const color = mixColors(mustard, onAccent, step / 10)
      if (contrastRatio(color, accent) >= 4.5) return color
    }
    return blackOrWhite(accent)
  })()
  // Приглушённый текст кабинет кладёт и на приглушённую поверхность (плашка нейтрального
  // статуса), и на «вдавленную»: тема проверяет приглушённый только на фоне и поверхности, а на
  // этих подложках он теряет до 0,5 — сдвиг к тексту, пока не станет 4,5:1 на всех четырёх.
  // Доли — как у --color-surface-muted и --color-surface-inset в _learn.scss
  const mutedBases = [
    background,
    surface,
    mixColors(text, surface, 0.06),
    mixColors(text, background, 0.04),
  ]
  const mutedInk = (() => {
    for (let step = 10; step >= 0; step -= 1) {
      const color = mixColors(muted, text, step / 10)
      if (mutedBases.every((base) => contrastRatio(color, base) >= 4.5))
        return step === 10 ? 'var(--color-muted)' : color
    }
    return 'var(--color-text)'
  })()
  const paletteRules: Record<string, string> = {}
  if (palette) {
    const inkOn = (color: string) => {
      const ink = contrastRatio(surface, color) > contrastRatio(text, color) ? surface : text
      if (contrastRatio(ink, color) >= 4.5) return ink
      // Цвета темы не дотягивают до 4,5:1 (ярлык A2 в «Тёплой» — 4,24:1): белый или чёрный
      const white = contrastRatio('#ffffff', color) > contrastRatio('#000000', color)
      return white ? '#ffffff' : '#000000'
    }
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
    // Тёмный стикер — светлые чернила: тёмный оттенок на нём не прочесть
    palette.stickers.forEach((color, i) => {
      if (stickerNeedsLightInk(color))
        paletteRules[`--theme-sticker-${i + 1}-ink-l`] = LIGHT_STICKER_INK
    })
  } else if (scheme === 'dark') {
    // Без палитры стикер — оттенок, смешанный с тёмной поверхностью, то есть тоже тёмный: тёмный
    // оттенок на нём давал 1,2:1. Светлые чернила — для всех стикеров
    paletteRules['--sticker-ink-l'] = LIGHT_STICKER_INK
  }
  // Светлый акцент на тёмной теме подходит кнопкам, а подвалу нужна тёмная подложка.
  const darkAccent = relativeLuminance(accent) < relativeLuminance(onAccent)
  const rules = {
    'color-scheme': scheme,
    '--font-heading-weight': String(cabinetHeadingWeight(theme.fonts.heading)),
    '--learn-accent-ink': accentInk,
    '--learn-note-ink': noteInk,
    '--learn-success-text': stateInk(STATE_TONES.success),
    '--learn-warning-text': stateInk(STATE_TONES.warning),
    '--learn-danger-text': dangerInk,
    '--learn-inverse-focus':
      contrastRatio(focus, accent) >= 3 ? 'var(--color-focus)' : 'var(--color-on-accent)',
    '--learn-wash': wash,
    '--learn-highlight': highlight,
    '--learn-highlight-ink': highlightInk,
    '--learn-on-primary-accent': onPrimaryAccent,
    '--learn-muted-ink': mutedInk,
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
