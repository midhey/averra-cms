import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import postcss from 'postcss'
import { compile } from 'sass'
import { describe, expect, it } from 'vitest'
import { learnServerStyle } from '../tools/learn-css'
import { averraUiImporter } from '../tools/sass-importer'

const adminUi = resolve(import.meta.dirname, '../../../apps/admin/src/ui')
const css = (file: string) => compile(resolve(adminUi, file), { importers: [averraUiImporter] }).css

/** Есть ли в CSS правило с таким селектором (в том числе внутри медиазапроса) */
function hasRule(source: string, selector: string) {
  let found = false
  postcss.parse(source).walkRules((node) => {
    if (node.selector === selector) found = true
  })
  return found
}

/** Объявления правила вне медиазапросов: значение для телефона не перекрывает основное */
function topRule(source: string, selector: string) {
  const found: Record<string, string> = {}
  postcss.parse(source).walkRules((node) => {
    if (node.selector !== selector || node.parent?.type !== 'root') return
    node.walkDecls((decl) => {
      found[decl.prop] = decl.value
    })
  })
  return found
}

/** Объявления правила с данным селектором: { свойство: значение } */
function rule(source: string, selector: string) {
  const found: Record<string, string> = {}
  postcss.parse(source).walkRules((node) => {
    if (node.selector !== selector) return
    node.walkDecls((decl) => {
      found[decl.prop] = decl.value
    })
  })
  return found
}

describe('мастер-компоненты: стили', () => {
  it('кнопки одного размера во всех видах: рамка у каждого, высоту меняет только размер', () => {
    const source = css('Button.module.scss')
    const base = rule(source, '.button')
    expect(base['min-height']).toBe('var(--size-control)')
    expect(base.border).toMatch(/solid/u)
    expect(base['line-height']).toBe('var(--line-height-tight)')
    for (const variant of ['primary', 'secondary', 'inverse']) {
      const look = rule(source, `.${variant}`)
      expect(look['border-color'], variant).toBeDefined()
      expect(look['min-height'], variant).toBeUndefined()
      expect(look.padding ?? look['padding-inline'], variant).toBeUndefined()
      expect(look['line-height'], variant).toBeUndefined()
    }
    // У залитой рамка цвета заливки — главная и вторичная рядом не расходятся на 2 px
    expect(rule(source, '.primary')['border-color']).toBe('var(--color-primary)')
    expect(rule(source, '.large')['min-height']).toBe('var(--size-control-large)')
    // Вес подписи — из темы (кабинет — 800), странице не нужно перебивать его снаружи
    expect(base['font-weight']).toBe('var(--button-font-weight, var(--font-weight-semibold))')
  })

  it('компактная кнопка — 28 px, на сенсорном экране полная цель; круг — проп формы', () => {
    const source = css('Button.module.scss')
    expect(topRule(source, '.compact')['min-height']).toBe('1.75rem')
    expect(topRule(source, '.iconOnly.compact')['min-width']).toBe('1.75rem')
    expect(source).toMatch(
      /@media \(pointer: coarse\)\s*\{\s*\.compact\s*\{\s*min-height: var\(--size-control\)/u,
    )
    expect(source).toMatch(
      /@media \(pointer: coarse\)\s*\{\s*\.iconOnly\.compact\s*\{\s*min-width: var\(--size-control\)/u,
    )
    expect(rule(source, '.round')['border-radius']).toBe('var(--radius-pill)')
  })

  it('плашка: цвет уровня и крупный размер — пропсы мастера', () => {
    const source = css('StatusPill.module.scss')
    for (const level of [1, 2, 3, 4, 5, 6]) {
      const tone = rule(source, `.level${level}`)
      expect(tone['--status-surface'], `level-${level}`).toBe(
        `var(--level-${level}, var(--color-primary))`,
      )
      expect(tone['--status-text'], `level-${level}`).toBe(
        `var(--level-${level}-text, var(--color-primary-text))`,
      )
    }
    const large = topRule(source, '.large')
    expect(large['font-weight']).toBe('var(--font-weight-action)')
    expect(large['font-size']).toBe('0.875rem')
    // Перекрывает поля вида label при равном весе селектора — значит, ниже по файлу
    expect(source.lastIndexOf('.large {')).toBeGreaterThan(source.indexOf('.label {'))
    expect(source).toMatch(/width < 40rem\)\s*\{\s*\.large\s*\{[^}]*font-size: 0\.8125rem/u)
  })

  it('карточка: просторные поля — пропс padding="roomy", на телефоне 16 px', () => {
    const source = css('Card.module.scss')
    expect(topRule(source, '.roomy').padding).toBe('1.125rem 1.25rem')
    expect(source).toMatch(/width < 40rem\)\s*\{\s*\.roomy\s*\{\s*padding: 1rem/u)
  })

  it('крошки — одна строка с многоточием, на телефоне видны два последних пункта', () => {
    const source = css('Breadcrumbs.module.scss')
    expect(rule(source, '.root ol')['white-space']).toBe('nowrap')
    expect(rule(source, '.root a,\n.root [aria-current]')['text-overflow']).toBe('ellipsis')
    expect(source).toMatch(/width < 40rem[^}]*li:not\(:nth-last-child\(-n ?\+ ?2\)\)/u)
    expect(rule(source, '.root a')['text-decoration']).toBe('none')
  })

  it('раскрывашка открывается плавно, но не при prefers-reduced-motion', () => {
    const source = css('Disclosure.module.scss')
    expect(rule(source, '.root')['interpolate-size']).toBe('allow-keywords')
    expect(source).toMatch(/@supports selector\(::details-content\)/u)
    expect(source).toMatch(/prefers-reduced-motion: reduce\)\s*\{\s*\.root::details-content/u)
    expect(rule(source, '.root > summary')['list-style']).toBe('none')
  })

  it('виды раскрывашки задаёт мастер: пунктирная карточка, ссылка-действие, раздел под чертой', () => {
    const source = css('Disclosure.module.scss')
    // add — та же карточка, что card: одно правило на оба вида
    expect(source).toMatch(
      /\.root:is\(\[data-variant="?card"?\], ?\[data-variant="?add"?\]\)\s*\{[^}]*border: [^;]*var\(--color-border\)/u,
    )
    expect(rule(source, '.root[data-variant=add]')['border-style']).toBe('dashed')
    const action = rule(source, '.root[data-variant=action] > summary')
    expect(action['text-decoration-color']).toBe('var(--color-link-line)')
    expect(action['font-weight']).toBe('var(--font-weight-action)')
    expect(rule(source, '.root[data-variant=divider]')['border-block-start']).toMatch(/solid/u)
  })

  it('фильтр-кнопки: на телефоне лента без видимой полосы прокрутки', () => {
    const source = css('FilterChips.module.scss')
    expect(source).toMatch(/width < 40rem[^@]*scrollbar-width: none/u)
    expect(source).toMatch(/::-webkit-scrollbar\s*\{\s*display: none/u)
    // Выбранный — сплошная заливка против рамки у остальных (макеты), без галочки
    expect(rule(source, '.root button[aria-pressed=true]').background).toBeDefined()
  })

  it('пилюля выбора одна: FilterChips и SegmentedControl chips — общий миксин вида', () => {
    const filter = css('FilterChips.module.scss')
    const segmented = css('SegmentedControl.module.scss')
    const look = ['min-block-size', 'padding-inline', 'border', 'border-radius', 'font-size']
    const pick = (source: string, selector: string) => {
      const declared = rule(source, selector)
      return Object.fromEntries(look.map((prop) => [prop, declared[prop]]))
    }
    const button = pick(filter, '.root button')
    expect(button['min-block-size']).toBe('2.5rem')
    expect(pick(segmented, '.chips .option')).toEqual(button)
    expect(rule(segmented, '.chips .option:hover:not(:has(.input:disabled))').background).toBe(
      rule(filter, '.root button:hover').background,
    )
    expect(rule(segmented, '.chips .option:has(.input:checked)').background).toBe(
      rule(filter, '.root button[aria-pressed=true]').background,
    )
  })

  it('папка приподнимается под курсором, но без движения при prefers-reduced-motion', () => {
    const source = css('FolderCard.module.scss')
    expect(source).toMatch(/@media \(hover: hover\)\s*\{\s*\.root:hover\s*\{[^}]*translateY/u)
    expect(source).toMatch(
      /prefers-reduced-motion: reduce\)\s*\{\s*\.root\s*\{\s*transition: none;[^@]*\.root:hover,\s*\.root:has\(:focus-visible\)\s*\{\s*transform: rotate\(var\(--tilt, 0deg\)\)/u,
    )
    // Вся папка — одна ссылка: растянута на карточку, кольцо фокуса у карточки
    expect(rule(source, '.root a::after').inset).toBe('0')
    expect(rule(source, '.root:has(a:focus-visible)').outline).toMatch(/--color-focus-ring/u)
  })

  it('наклон на телефоне вдвое спокойнее', () => {
    const source = css('Sticker.module.scss')
    expect(source).toMatch(/^\.root\[data-tilt=left\]\s*\{\s*--tilt: -2deg/mu)
    expect(source).toMatch(/width < 40rem\)\s*\{\s*\.root\[data-tilt=left\]\s*\{\s*--tilt: -1deg/u)
  })

  it('штамп — круг с двойной рамкой и прозрачным фоном', () => {
    const stamp = rule(css('Stamp.module.scss'), '.root')
    expect(stamp['border-radius']).toBe('var(--radius-pill)')
    expect(stamp.border).toMatch(/solid currentcolor/u)
    expect(stamp.outline).toMatch(/solid currentcolor/u)
    expect(stamp['outline-offset']).toMatch(/^-/u)
    expect(stamp.background).toBeUndefined()
  })

  it('бургер: details без JS, крестик в открытом виде, движение только без reduced-motion', () => {
    const source = css('BurgerMenu.module.scss')
    expect(rule(source, '.root > details > summary')['list-style']).toBe('none')
    expect(
      rule(source, '.root > details[open] [data-part=burger-icon] > :nth-child(1)').transform,
    ).toMatch(/rotate\(45deg\)/u)
    expect(rule(source, '.root > details > nav').position).toBe('absolute')
    expect(source).toMatch(/prefers-reduced-motion: no-preference\)\s*\{[^@]*transition/u)
    expect(source).not.toMatch(/prefers-reduced-motion: reduce/u)
  })

  it('дорога уровней на телефоне — лента без видимой полосы прокрутки', () => {
    const source = css('LevelRoad.module.scss')
    expect(source).toMatch(/width < 40rem[^@]*grid-auto-flow: column[^@]*scrollbar-width: none/u)
    expect(
      rule(source, '.root[data-variant=scale] > li[data-state=current]')['box-shadow'],
    ).toMatch(/--hand-ink/u)
    expect(rule(source, '.root[data-variant=compact] > li[data-state=current]').outline).toMatch(
      /--hand-ink/u,
    )
  })

  it('ссылки без браузерного синего: цвет текста темы, действие — линия цвета темы', () => {
    const source = css('TextLink.module.scss')
    expect(rule(source, '.link').color).toBe('var(--color-text)')
    expect(rule(source, '.action')['text-decoration-color']).toBe('var(--color-link-line)')
  })

  it('кегль ссылки — пропс size, и font: inherit кнопки-ссылки его не сбрасывает', () => {
    const source = css('TextLink.module.scss')
    expect(rule(source, '.caption')['font-size']).toBe('var(--font-size-caption)')
    expect(rule(source, '.body')['font-size']).toBe('var(--font-size-body)')
    // Тот же вес селектора, поэтому выигрывает правило ниже по файлу
    expect(source.indexOf('.caption {')).toBeGreaterThan(source.indexOf('.button {'))
  })

  it('вес «действия» — одна роль во всех мастерах, числа 800 в них нет', () => {
    const action = 'var(--font-weight-action)'
    const link = css('TextLink.module.scss')
    expect(rule(link, '.action')['font-weight']).toBe(action)
    expect(rule(link, '.button:where(.action)')['font-weight']).toBe(action)
    const button = css('Button.module.scss')
    expect(rule(button, '.highlight')['font-weight']).toBe(action)
    expect(rule(button, '.xl')['font-weight']).toBe(action)
    expect(
      rule(css('Disclosure.module.scss'), '.root[data-variant=action] > summary')['font-weight'],
    ).toBe(action)
    for (const file of ['TextLink.module.scss', 'Button.module.scss', 'Disclosure.module.scss'])
      expect(css(file), file).not.toMatch(/font-weight: 800/u)
    const semantic = compile(resolve(import.meta.dirname, 'foundation/tokens/_semantic.scss')).css
    expect(semantic).toMatch(/--font-weight-action: 800/u)
  })
})

describe('токены тетради', () => {
  it('использует палитру с откатом к формулам и смешивает мягкую подложку с итоговым цветом', () => {
    const source = compile(resolve(import.meta.dirname, 'foundation/tokens/_notebook.scss')).css
    const tokens = rule(source, ':root,\n[data-theme-scope]')
    expect(tokens['--sticker-1']).toContain('var(--theme-sticker-1, color-mix(')
    expect(tokens['--sticker-text']).toBe('var(--theme-sticker-text, var(--color-text))')
    expect(tokens['--level-1']).toBe(
      'var(--theme-level-1, color-mix(in oklab, var(--level-1-hue) 62%, var(--color-text)))',
    )
    expect(tokens['--level-1-text']).toBe('var(--theme-level-1-text, var(--color-surface))')
    expect(tokens['--level-1-soft']).toBe(
      'color-mix(in oklab, var(--level-1) 18%, var(--color-surface))',
    )
    expect(tokens['--tape']).toBe('color-mix(in srgb, var(--sticker-1) 72%, transparent)')
  })

  const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
  const hex = (value: string) =>
    [1, 3, 5].map((i) => toLinear(Number.parseInt(value.slice(i, i + 2), 16) / 255)) as [
      number,
      number,
      number,
    ]

  /** Линейный sRGB → OKLab (Björn Ottosson) */
  function oklab([r, g, b]: [number, number, number]): [number, number, number] {
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
    return [
      0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
      1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
      0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
    ]
  }

  /** OKLab → линейный sRGB, за пределами охвата — обрезка, как у браузера */
  function linear([L, a, b]: [number, number, number]): [number, number, number] {
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
    const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
    const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
    const clamp = (v: number) => Math.min(1, Math.max(0, v))
    return [
      clamp(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
      clamp(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
      clamp(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
    ]
  }

  const luminance = ([r, g, b]: [number, number, number]) => 0.2126 * r + 0.7152 * g + 0.0722 * b
  const contrast = (x: number, y: number) => (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)

  it.each([
    ['светлая', '#1d2b23', '#fbf8f2'],
    ['тёмная', '#f2ece1', '#1d2b23'],
    ['светлая нейтральная', '#252a34', '#ffffff'],
  ])('%s тема без палитры: не ниже 4,5:1 на любом оттенке', (_name, text, surface) => {
    const ink = oklab(hex(text))
    const paper = luminance(hex(surface))
    for (let hue = 0; hue < 360; hue += 10) {
      const radians = (hue * Math.PI) / 180
      const tint: [number, number, number] = [
        0.64,
        0.14 * Math.cos(radians),
        0.14 * Math.sin(radians),
      ]
      const level = tint.map((v, i) => v * 0.62 + (ink[i] as number) * 0.38) as [
        number,
        number,
        number,
      ]
      expect(contrast(luminance(linear(level)), paper), `оттенок ${hue}`).toBeGreaterThanOrEqual(
        4.5,
      )
    }
  })
})

describe('шапка и подвал кабинета и справочника — одни миксины', () => {
  // Две копии уже расходились дважды: высота логотипа, вес «Войти», пункты разделов. Сверяем
  // итоговые объявления: кабинет (learn.module.scss) и справочник (learn-server.scss)
  const compressed = (file: string) =>
    compile(file, { importers: [averraUiImporter], style: 'compressed' }).css
  const cabinet = compressed(resolve(adminUi, '../learn-app/learn.module.scss'))
  const reference = compressed(learnServerStyle.source)

  it.each([
    ['.header', '.site-header'],
    ['.header [data-part=bar]', '.site-header [data-part=bar]'],
    ['.brand', '.brand'],
    ['.brand img[data-image-only]', '.brand img[data-image-only]'],
    ['.nav a', '.cabinet-nav a'],
    ['.nav [aria-current]', '.cabinet-nav [aria-current]'],
    ['.footer', '.site-footer'],
    ['.footer [data-part=contacts] a', '.site-footer [data-part=contacts] a'],
    ['.footer [data-part=legal]', '.site-footer [data-part=legal]'],
  ])('%s в кабинете = %s в справочнике', (inCabinet, inReference) => {
    const declarations = rule(cabinet, inCabinet)
    expect(Object.keys(declarations).length, inCabinet).toBeGreaterThan(0)
    expect(rule(reference, inReference)).toEqual(declarations)
  })

  it('высота логотипа-картинки — один токен, в меню телефона и подвале меньше', () => {
    expect(rule(cabinet, '.brand')['--learn-logo-height']).toBe('2.22rem')
    expect(rule(cabinet, '.brand[data-size=small]')['--learn-logo-height']).toBe('2rem')
    expect(rule(cabinet, '.brand img[data-image-only]')['block-size']).toBe(
      'var(--learn-logo-height)',
    )
  })

  it('пункты разделов кабинета — ссылки вида learn-nav, а не перебитая мастер-кнопка', () => {
    const source = readFileSync(resolve(adminUi, '../learn-app/LearnHeader.tsx'), 'utf8')
    const nav = source.slice(source.indexOf('<nav className={styles.nav}'))
    expect(nav.slice(0, nav.indexOf('</nav>'))).not.toContain('buttonClassName')
  })
})

describe('вариант ответа, поле и полоса прогресса — миксины кабинета и справочника', () => {
  const compressed = (file: string) =>
    compile(file, { importers: [averraUiImporter], style: 'compressed' }).css
  const reference = compressed(learnServerStyle.source)

  it('вариант ответа: тот же вид у ChoiceOption и «Проверьте себя» справочника', () => {
    const option = rule(compressed(resolve(adminUi, 'ChoiceOption.module.scss')), '.option')
    expect(option.border).toBe('.0625rem solid var(--color-control-border)')
    expect(rule(reference, '.question-options label')).toEqual(option)
  })

  it('карточка теста уровня: радио скрыто, но в контрастном режиме видно; выбор не только цветом', () => {
    const source = compressed(resolve(adminUi, 'ChoiceOption.module.scss'))
    expect(topRule(source, '.option[data-appearance=card]>input').opacity).toBe('0')
    expect(source).toMatch(
      /@media ?\(forced-colors: ?active\) ?\{\.option\[data-appearance=card\]>input\{[^}]*opacity:1/u,
    )
    expect(rule(source, '.option:has(:checked)')['font-weight']).toBe('var(--font-weight-bold)')
    expect(rule(source, '.option[data-result=incorrect]')['border-style']).toBe('dashed')
  })

  it('поле: Field и поиск справочника на одном миксине, полоса — тоже', () => {
    const input = rule(compressed(resolve(adminUi, 'Field.module.scss')), '.input')
    const search = rule(reference, '.catalog-controls :is(input,select,[data-part=trigger])')
    expect(search.border).toBe(input.border)
    expect(search['border-radius']).toBe(input['border-radius'])
    const bar = rule(compressed(resolve(adminUi, 'ProgressBar.module.scss')), '.bar')
    expect(bar.height).toBe('.5rem')
    const meter = rule(reference, '.reading-meter progress')
    expect(meter['--progress-fill']).toBe('var(--hand-ink)')
    expect(meter['accent-color']).toBe(bar['accent-color'])
  })
})

describe('кабинет не меняет размер мастер-кнопки снаружи', () => {
  // Высоту, поля, кегль и вес даёт Button (size, токен --button-font-weight). Странице остаются
  // место в сетке и цвет рамки
  const sizing = [
    'min-height',
    'min-block-size',
    'padding',
    'padding-inline',
    'padding-block',
    'font-size',
    'font-weight',
    'line-height',
  ]
  const learnApp = (file: string) => css(`../learn-app/${file}`)

  it.each([
    ['CatalogPage.module.scss', ['.more']],
    ['VocabPage.module.scss', ['.addAction', '.revealAction', '.reviewControls > a']],
    ['placement.module.scss', ['.audioPlayer .audioButton']],
    ['HomePage.module.scss', ['.courseEnd > a:not(.cardAction)']],
    ['learn.module.scss', ['.lessonActionsInner .lessonForward']],
  ])('%s', (file, selectors) => {
    const source = learnApp(file)
    for (const selector of selectors) {
      // Селектор, которого больше нет, проверял бы пустоту: переименовали — поправьте и список
      expect(hasRule(source, selector), `${file}: нет правила ${selector}`).toBe(true)
      const declared = Object.keys(rule(source, selector))
      expect(
        declared.filter((prop) => sizing.includes(prop)),
        selector,
      ).toEqual([])
    }
  })

  // Мастер-кнопка и мастер-ссылка в разметке страницы — `> a`, `> button`, `> :is(a, button)` или
  // `button` где угодно внутри класса. Обходим все модули кабинета, а не ручной список: так
  // ловятся и новые правила (раньше `.heroActions > a` и `.coursesHead > a` прошли мимо списка)
  const masterTag =
    /(?:>\s*(?:a|button|:is\((?:a|button)(?:,\s*(?:a|button))*\))|\sbutton)(?:::?[\w-]+(?:\([^)]*\))?)*$/u

  // Правила общих миксинов кита, а не страницы: ссылка карточки-папки — часть мастера folder-card
  const fromKitMixins = new Set(['.folders > li > a'])

  it('ни один модуль кабинета не меняет размер мастер-кнопки или ссылки по тегу', () => {
    const files = readdirSync(resolve(adminUi, '../learn-app')).filter((name) =>
      name.endsWith('.module.scss'),
    )
    expect(files.length).toBeGreaterThan(5)
    const found: string[] = []
    for (const file of files) {
      postcss.parse(learnApp(file)).walkRules((node) => {
        for (const selector of node.selectors) {
          if (!masterTag.test(selector.trim()) || fromKitMixins.has(selector.trim())) continue
          node.each((child) => {
            if (child.type === 'decl' && sizing.includes(child.prop))
              found.push(`${file}: ${selector} { ${child.prop} }`)
          })
        }
      })
    }
    expect(found).toEqual([])
  })

  // stylelint ловит тег мастера в селекторах всех модулей админки (кроме самих мастеров). Проверяем
  // выражение из конфига: правило с опечаткой в регулярке молча пропускало бы всё
  it('правило stylelint запрещает тег мастера в селекторах модулей админки', async () => {
    const configUrl = pathToFileURL(resolve(import.meta.dirname, '../../../stylelint.config.mjs'))
    const config = (await import(configUrl.href)).default as {
      overrides: { files: string[]; rules: Record<string, unknown> }[]
    }
    const pages = config.overrides.find((item) =>
      item.files.includes('apps/admin/src/**/*.module.scss'),
    )
    const masters = config.overrides.find((item) =>
      item.files.includes('apps/admin/src/ui/**/*.module.scss'),
    )
    expect(masters?.rules['selector-disallowed-list']).toBeNull()
    if (!pages) throw new Error('нет правила selector-disallowed-list для модулей админки')
    const [patterns, options] = pages.rules['selector-disallowed-list'] as [
      string[],
      { splitList: boolean },
    ]
    expect(options.splitList).toBe(true)
    const source = patterns[0] ?? ''
    const pattern = new RegExp(source.slice(1, -1), 'u')
    for (const selector of [
      '.cardRow > button',
      '.heroActions > a',
      '.word button',
      '.heading input',
      '> :is(a, button)',
      '.accountAction:is(a)',
      'a:where(:not(:first-child))',
      '.focusDemo input + span',
      'textarea',
      '.form select:focus-visible',
    ])
      expect(pattern.test(selector), selector).toBe(true)
    for (const selector of [
      '.button',
      '.actions',
      '.input',
      '.selectBox',
      '.textarea',
      '[type="button"]',
      '.card > .cardAction',
      '.anchor',
      'article > header',
    ])
      expect(pattern.test(selector), selector).toBe(false)
  })

  it('размер озвучки и «Удалить» в списках слов задаёт мастер, а не страница', () => {
    // Были .word button (28 px и круг) и .wordActions > button (40 px)
    expect(hasRule(learnApp('lesson.module.scss'), '.word button')).toBe(false)
    expect(learnApp('VocabPage.module.scss')).not.toMatch(/\.wordActions > (span > )?button/u)
  })

  it('перенос подписи, поле поиска и код из письма — пропсы мастеров, а не правила страниц', () => {
    expect(learnApp('CatalogPage.module.scss')).not.toMatch(/\binput\s*\{/u)
    expect(learnApp('learn.module.scss')).not.toMatch(/\.codeField\b|\.authHint a\b/u)
    expect(learnApp('lesson.module.scss')).not.toMatch(/\.summaryAction\b/u)
    expect(learnApp('HomePage.module.scss')).not.toMatch(/white-space: normal/u)
    expect(learnApp('PurchasePanel.module.scss')).not.toMatch(/:is\(a, button\)/u)
    expect(css('Button.module.scss')).toMatch(/\.brand\s*\{[^}]*--button-secondary-border/u)
    expect(rule(css('Field.module.scss'), '.inputLarge')['min-block-size']).toBeDefined()
  })

  it('прежние классы-размеры удалены', () => {
    expect(learnApp('CatalogPage.module.scss')).not.toMatch(/\.myAction\b/u)
    expect(learnApp('placement.module.scss')).not.toMatch(/\.(startAction|recommendationAction)\b/u)
    // Ссылка-действие — TextLink/TextLinkButton с size, своей копии вида у страниц нет
    expect(learnApp('learn.module.scss')).not.toMatch(/\.textAction\b/u)
    expect(hasRule(learnApp('lesson.module.scss'), '.doneHead > button')).toBe(false)
    expect(learnApp('HomePage.module.scss')).not.toMatch(/\.(heroActions|coursesHead) > a/u)
    // Поля и цвет карточек — пропсы Card (padding="roomy") и мастер Sticker, а не правила страниц
    expect(rule(learnApp('CatalogPage.module.scss'), '.tutor').padding).toBeUndefined()
    expect(rule(learnApp('lesson.module.scss'), '.words').padding).toBeUndefined()
    expect(learnApp('ProgressPage.module.scss')).not.toMatch(/background: var\(--sticker-1\)/u)
    // Вкладки-карточки модулей — Tabs appearance="cards", без селекторов по [role] поверх мастера
    expect(learnApp('learn.module.scss')).not.toMatch(/moduleTabs|\[role=("?)tab/u)
    // Бейджи кабинета — StatusPill: ни своих .chip/.freeChip, ни перекраски по номеру пункта
    expect(learnApp('learn.module.scss')).not.toMatch(/\.(chip|freeChip)\b/u)
    expect(learnApp('HomePage.module.scss')).not.toMatch(/\.badges[^{]*(nth-child|> span)/u)
  })
})

describe('кабинет: заливка акцентом, горчица и стикеры', () => {
  const learnApp = (file: string) => css(`../learn-app/${file}`)

  // Кольцо фокуса зависит от подложки: на заливке акцентом цвет фокуса (= акцент) не виден
  it.each([
    ['Card.module.scss', '.inverse'],
    ['Tabs.module.scss', '.cards > .tab[aria-selected=true]'],
    ['../learn-app/lesson.module.scss', 'section.outro'],
    ['../learn-app/placement.module.scss', 'section.recommendation'],
    ['../learn-app/learn.module.scss', '.resume'],
    ['../learn-app/student.module.scss', '.goal'],
  ])('%s %s: заливка общим миксином, кольцо фокуса видно', (file, selector) => {
    const source = css(file)
    expect(hasRule(source, selector), `${file}: нет правила ${selector}`).toBe(true)
    const look = rule(source, selector)
    expect(look.background).toBe('var(--color-primary)')
    expect(look['--color-focus-ring']).toBe('var(--learn-inverse-focus, var(--color-primary-text))')
  })

  it('формула горчицы осталась только запасной в теме: страницы берут роли', () => {
    for (const file of [
      'lesson.module.scss',
      'placement.module.scss',
      'CatalogPage.module.scss',
      'VocabPage.module.scss',
    ]) {
      expect(learnApp(file), file).not.toMatch(/var\(--level-3\) 70%, var\(--sticker-1\)/u)
    }
    const theme = rule(
      compile(resolve(import.meta.dirname, 'learn.scss'), { importers: [averraUiImporter] }).css,
      '[data-learn-theme]',
    )
    expect(theme['--button-highlight']).toMatch(/^var\(--learn-highlight, /u)
    expect(theme['--button-highlight-text']).toBe('var(--learn-highlight-ink, var(--color-text))')
    expect(theme['--color-primary-accent']).toBe(
      'var(--learn-on-primary-accent, var(--color-primary-text))',
    )
    expect(theme['--color-neutral-text']).toBe('var(--learn-muted-ink, var(--color-muted))')
  })

  it('вид главной plain подменяет стикеры вместе с их чернилами', () => {
    const source = learnApp('HomePage.module.scss')
    // Sass убирает кавычки в значении атрибута, если они не нужны
    const plain = {
      ...rule(source, '.home[data-home-style=plain]'),
      ...rule(source, '.home[data-home-style="plain"]'),
    }
    const stickers = Object.keys(plain).filter((name) => /^--sticker-\d$/u.test(name))
    expect(stickers.length).toBeGreaterThan(0)
    // Чернила на корне посчитаны от прежнего стикера: без подмены — тёмное на тёмном
    for (const sticker of stickers)
      expect(plain[`${sticker}-ink`], sticker).toBe('var(--color-text)')
  })

  it('тени кабинета — чернилами теней темы, а не цветом текста', () => {
    for (const file of [
      'HomePage.module.scss',
      'lesson.module.scss',
      'placement.module.scss',
      'ProgressPage.module.scss',
      'VocabPage.module.scss',
    ]) {
      expect(learnApp(file), file).not.toMatch(
        /box-shadow:[^;]*(?<!--paper-shadow-ink, )var\(--color-text\)/u,
      )
    }
  })
})
