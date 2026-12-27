import { describe, expect, it } from 'vitest'
import { cabinetPageCss } from '../../../apps/api/src/modules/cabinet/page-css'
import { leadPageCss } from '../../../apps/api/src/modules/leads/page-css'
import { paymentPageCss } from '../../../apps/api/src/modules/learn/payment-page-css'
import { referenceKitCss } from '../../../apps/api/src/modules/learn/reference-kit-css'
import { searchPageCss } from '../../../apps/api/src/modules/search/page-css'
import {
  cabinetPageStyle,
  compileServerCss,
  leadPageStyle,
  learnServerCss,
  paymentPageStyle,
  searchPageStyle,
  serverStyles,
  withoutRangeQueries,
} from '../tools/learn-css'

describe('CSS серверного справочника', () => {
  const css = learnServerCss()

  it('собран из текущих токенов и миксинов (иначе — pnpm --filter @averra/ui build:learn-css)', () => {
    // Сверяется строка, а не файл: форматер вправе переставить кавычки
    expect(referenceKitCss).toBe(css)
  })

  it('несёт шкалу кита, роли темы сайта и мастер-компоненты', () => {
    expect(css).toMatch(/--space-8: ?4\.5rem/u)
    expect(css).toContain('[data-learn-theme]{')
    expect(css).toMatch(/--color-text-muted: ?var\(--learn-muted-ink, ?var\(--color-muted\)\)/u)
    expect(css).toMatch(/\.crumbs ol\{/u)
    expect(css).toMatch(/\.disclosure>summary\{/u)
    expect(css).toMatch(/scrollbar-color: ?var\(--color-scrollbar-thumb\)/u)
  })

  it('кнопка справочника — мастер кабинета: вес из темы, размеры и недоступность миксинами', () => {
    // Раньше вес был зашит в button-base, и «Войти» справочника весила 600 против 800 в кабинете
    expect(css).toMatch(
      /\.ref-button\{[^}]*font-weight:var\(--button-font-weight, ?var\(--font-weight-semibold\)\)/u,
    )
    expect(css).toMatch(
      /\.ref-button\[data-size=small\]\{[^}]*min-height:var\(--size-control-small\)/u,
    )
    expect(css).toMatch(
      /\.ref-button:is\(:disabled, ?\[aria-disabled=true\]\)\{[^}]*cursor:not-allowed/u,
    )
    // Свёртка панели — размер small мастера, а не уменьшение кнопки снаружи
    expect(css).not.toMatch(/\.pane-toggle\{[^}]*padding-inline/u)
  })

  it('раскладка страниц справочника идёт после мастер-компонентов и уточняет их', () => {
    // Порядок — как у прежней строки reference-styles.ts: селект курса и карточка темы
    // справочника перебивают вид мастер-компонентов при равном весе
    const kit = css.indexOf('.select-menu{')
    const layout = css.indexOf('.catalog-controls{')
    expect(kit).toBeGreaterThan(-1)
    expect(layout).toBeGreaterThan(kit)
    expect(css).toContain('.site-footer{')
  })
})

describe('CSS страницы ответа на форму', () => {
  const css = compileServerCss(leadPageStyle)

  it('собран из page.scss (иначе — pnpm --filter @averra/ui build:learn-css)', () => {
    expect(leadPageCss).toBe(css)
  })

  it('берёт цвета только из темы сайта', () => {
    expect(css).toContain('var(--color-text)')
    expect(css).not.toMatch(/#[\da-f]{3,8}\b/iu)
  })
})

describe('CSS личного кабинета', () => {
  const css = compileServerCss(cabinetPageStyle)

  it('собран из cabinet/page.scss (иначе — pnpm --filter @averra/ui build:learn-css)', () => {
    expect(cabinetPageCss).toBe(css)
  })

  it('берёт цвета только из темы сайта', () => {
    expect(css).not.toMatch(/#[\da-f]{3,8}\b/iu)
  })
})

describe('CSS страницы поиска', () => {
  const css = compileServerCss(searchPageStyle)

  it('собран из search/page.scss и мастеров блоков (иначе — pnpm --filter @averra/ui build:learn-css)', () => {
    expect(searchPageCss).toBe(css)
  })

  it('мастера — внутри своей области: шапку и подвал сайта не задевают', () => {
    expect(css).toContain('.site-search .button{')
    expect(css).toContain('.site-search .trail .crumbs{')
    expect(css).toContain('.site-search .nothing .link{')
    expect(css).not.toMatch(/[}{,]\s*(?:\.(?:button|crumbs|link)|a|body|\*)[\s{:,]/u)
  })

  it('берёт цвета только из темы сайта', () => {
    expect(css).not.toMatch(/#[\da-f]{3,8}\b/iu)
  })
})

describe('CSS страницы оплаты', () => {
  const css = compileServerCss(paymentPageStyle)

  it('собран из payment-page.scss (иначе — pnpm --filter @averra/ui build:learn-css)', () => {
    expect(paymentPageCss).toBe(css)
  })

  it('оболочка общая со страницей заявки, цвета только из темы сайта', () => {
    const lead = compileServerCss(leadPageStyle)
    const shell = 'a:focus-visible{outline:2px solid var(--color-focus);outline-offset:3px}'
    expect(css).toContain(shell)
    expect(lead).toContain(shell)
    expect(css).not.toMatch(/#[\da-f]{3,8}\b/iu)
  })

  it('кнопка главного действия не ниже 44 px, логотип — картинкой', () => {
    expect(css).toMatch(/\.primary\{[^}]*min-block-size:2\.75rem/u)
    expect(css).toMatch(/\.brand img\[data-image-only\]\{[^}]*block-size:2\.22rem/u)
  })
})

describe('медиазапросы серверных страниц для Safari до 16.4', () => {
  it('ширина — через min-width, остальное не меняется', () => {
    expect(withoutRangeQueries('@media(width < 40rem){a{b:c}}')).toBe(
      '@media not all and (min-width: 40rem){a{b:c}}',
    )
    expect(withoutRangeQueries('@media (width >= 56rem){a>b{c:d}}')).toBe(
      '@media(min-width: 56rem){a>b{c:d}}',
    )
    const other = '@media(hover: hover){a{b:c}}@container (width >= 34rem){a{b:c}}'
    expect(withoutRangeQueries(other)).toBe(other)
  })

  it('сложный запрос с шириной — ошибка, а не молча сломанная страница', () => {
    expect(() => withoutRangeQueries('@media(hover: hover) and (width < 40rem){a{b:c}}')).toThrow(
      'Safari до 16.4',
    )
  })

  it('во всех собранных страницах новой записи нет', () => {
    for (const style of serverStyles)
      expect(compileServerCss(style)).not.toMatch(/@media[^{]*[<>]/u)
  })
})
