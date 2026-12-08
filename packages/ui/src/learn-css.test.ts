import { describe, expect, it } from 'vitest'
import { referenceKitCss } from '../../../apps/api/src/modules/learn/reference-kit-css'
import { learnServerCss } from '../tools/learn-css'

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
})
