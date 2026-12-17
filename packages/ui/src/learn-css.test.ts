import { describe, expect, it } from 'vitest'
import { leadPageCss } from '../../../apps/api/src/modules/leads/page-css'
import { referenceKitCss } from '../../../apps/api/src/modules/learn/reference-kit-css'
import { compileServerCss, leadPageStyle, learnServerCss } from '../tools/learn-css'

describe('CSS серверного справочника', () => {
  const css = learnServerCss()

  it('собран из текущих токенов и миксинов (иначе — pnpm --filter @averra/ui build:learn-css)', () => {
    // Сверяется строка, а не файл: форматер вправе переставить кавычки
    expect(referenceKitCss).toBe(css)
  })

  it('несёт шкалу кита, роли темы сайта и мастер-компоненты', () => {
    expect(css).toMatch(/--space-8: ?4\.5rem/u)
    expect(css).toContain('[data-learn-theme]{')
    expect(css).toMatch(/--color-text-muted: ?var\(--color-muted\)/u)
    expect(css).toMatch(/\.crumbs ol\{/u)
    expect(css).toMatch(/\.disclosure>summary\{/u)
    expect(css).toMatch(/scrollbar-color: ?var\(--color-scrollbar-thumb\)/u)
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
