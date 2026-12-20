import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { Accordion } from './Accordion'

// Мастер раскрывашки сайта: details и summary, раскрывается без JavaScript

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

describe('Accordion', () => {
  it('details и summary со своим значком, атрибуты details — на месте', () => {
    const html = renderToStaticMarkup(
      <Accordion summary="Вопрос" open data-av-details="">
        <p>Ответ</p>
      </Accordion>,
    )
    expect(html).toMatch(
      /^<details class="[^"]+" open="" data-av-details=""><summary class="[^"]+">Вопрос<span class="[^"]+" aria-hidden="true"><\/span><\/summary><p>Ответ<\/p><\/details>$/,
    )
    const closed = renderToStaticMarkup(
      <Accordion summary="Вопрос" className="card" summaryClassName="title">
        <p>Ответ</p>
      </Accordion>,
    )
    expect(closed).toMatch(/^<details class="[^"]+ card"><summary class="[^"]+ title">/)
  })
})

describe('стили раскрывашки', () => {
  it('раскрывашка: без треугольника браузера, с кольцом фокуса и значком в контрастной теме', () => {
    const accordion = css('Accordion.module.css')
    expect(accordion).toContain('list-style: none')
    expect(accordion).toContain('::-webkit-details-marker')
    expect(accordion).toMatch(/\.summary:focus-visible \{\s*outline: 3px solid/)
    expect(accordion).toContain('@media (forced-colors: active)')
  })
})
