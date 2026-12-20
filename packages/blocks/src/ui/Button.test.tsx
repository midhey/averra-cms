import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { Button } from './Button'

// Мастер кнопки сайта: одна кнопка на все блоки, ссылкой или настоящей <button>, без JavaScript

/**
 * Текст CSS рядом с тестом: Vitest отдаёт CSS-модули без правил, поэтому читаем файл. Модули Node —
 * через process.getBuiltinModule: пакет блоков собирается без типов Node
 */
type NodeModules = {
  'node:fs': { readFileSync: (path: string, encoding: 'utf8') => string }
  'node:url': { fileURLToPath: (url: string) => string }
}
const builtin = <K extends keyof NodeModules>(id: K) =>
  (
    globalThis as unknown as {
      process: { getBuiltinModule: (id: K) => NodeModules[K] }
    }
  ).process.getBuiltinModule(id)
const css = (relative: string) =>
  builtin('node:fs').readFileSync(
    builtin('node:url')
      .fileURLToPath(import.meta.url)
      .replace(/[^/\\]+$/, relative),
    'utf8',
  )

describe('Button', () => {
  it('с адресом — ссылка, без него — настоящая кнопка с явным типом', () => {
    const link = renderToStaticMarkup(<Button href="/price/">Цены</Button>)
    expect(link).toMatch(/^<a href="\/price\/" class="[^"]+" data-appearance="filled">Цены<\/a>$/)
    const submit = renderToStaticMarkup(<Button type="submit">Отправить</Button>)
    expect(submit).toMatch(/^<button type="submit" class="[^"]+" data-appearance="filled">/)
  })

  it('вид, размер и ширина — признаками, класс блока добавляется к классу мастера', () => {
    const html = renderToStaticMarkup(
      <Button type="button" appearance="outline" size="compact" wide className="block-class">
        Ок
      </Button>,
    )
    expect(html).toMatch(/class="[^"]+ block-class"/)
    expect(html).toContain('data-appearance="outline"')
    expect(html).toContain('data-size="compact"')
    expect(html).toContain('data-wide="true"')
    // Обычный размер и не на всю ширину — без признаков
    const plain = renderToStaticMarkup(<Button href="/">Ок</Button>)
    expect(plain).not.toContain('data-size')
    expect(plain).not.toContain('data-wide')
  })

  it('остальные атрибуты доходят до элемента: окно, вкладка, действие cookie', () => {
    const html = renderToStaticMarkup(
      <Button href="/a/" target="_blank" rel="noopener noreferrer" data-av-window="">
        A
      </Button>,
    )
    expect(html).toContain('target="_blank"')
    expect(html).toContain('rel="noopener noreferrer"')
    expect(html).toContain('data-av-window=""')
    const action = renderToStaticMarkup(
      <Button type="button" data-consent-action="all">
        Принять
      </Button>,
    )
    expect(action).toContain('data-consent-action="all"')
  })
})

describe('стили кнопки', () => {
  it('кнопка берёт форму и цвета из переменных: блок подменяет их, а не перебивает свойства', () => {
    const button = css('Button.module.css')
    expect(button).toContain('border-radius: var(--button-radius, var(--radius))')
    expect(button).toContain('background: var(--button-bg, var(--color-accent))')
    expect(button).toContain('color: var(--button-text, var(--color-on-accent))')
  })

  it('форма кнопки из настройки шапки — переменной у html', () => {
    const base = css('../base.css')
    expect(base).toMatch(/html\[data-button-shape="pill"\] \{\s*--button-radius: 999px;/)
    expect(base).toMatch(/html\[data-button-shape="square"\] \{\s*--button-radius: 0;/)
  })
})
