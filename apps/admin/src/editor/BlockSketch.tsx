import type { BlockType } from '@averra/schema'
import { cx } from '../ui/cx'
import styles from './BlockSketch.module.scss'

/**
 * Деталь наброска: полоса (строка текста), плашка (картинка, карточка, кнопка), card — карточка с фото
 * и подписью, lines — заголовок и текст под ним
 */
type Part = {
  kind: 'bar' | 'box' | 'card' | 'lines'
  /** Ширина: доля наброска («45%») или размер в rem */
  width: string
  /** Высота в пикселях макета — переводится в rem */
  height: number
  /** light — фон и текст, dark — заголовок и главное, accent — кнопка и акцент */
  tone: 'light' | 'dark' | 'accent'
}

export type Sketch = { direction: 'row' | 'column'; parts: readonly Part[] }

const bar = (width: string, height: number, tone: Part['tone'] = 'light'): Part => ({
  kind: 'bar',
  width,
  height,
  tone,
})
const box = (width: string, height: number, tone: Part['tone'] = 'light'): Part => ({
  kind: 'box',
  width,
  height,
  tone,
})
const card = (width: string, height: number): Part => ({
  kind: 'card',
  width,
  height,
  tone: 'light',
})
const lines = (width: string, height: number): Part => ({
  kind: 'lines',
  width,
  height,
  tone: 'light',
})
const repeat = (count: number, part: Part) => Array.from({ length: count }, () => part)

/**
 * Наброски блоков для каталога — по концепту Catalog.dc.html. Набор полный: блок без наброска не
 * скомпилируется (satisfies Record<BlockType, …>)
 */
const sketches = {
  hero: { direction: 'row', parts: [bar('45%', 30, 'dark'), box('35%', 60)] },
  'text-image': { direction: 'row', parts: [box('40%', 60), bar('45%', 40)] },
  features: { direction: 'row', parts: repeat(3, box('28%', 44)) },
  stats: { direction: 'row', parts: repeat(3, bar('24%', 26, 'dark')) },
  steps: {
    direction: 'row',
    parts: [
      box('1.125rem', 18, 'accent'),
      bar('16%', 3),
      box('1.125rem', 18, 'accent'),
      bar('16%', 3),
      box('1.125rem', 18, 'accent'),
    ],
  },
  pricing: { direction: 'row', parts: [box('26%', 64), box('28%', 72, 'dark'), box('26%', 64)] },
  'record-list': { direction: 'row', parts: repeat(3, card('28%', 58)) },
  'record-hero': { direction: 'row', parts: [lines('42%', 44), box('40%', 60)] },
  'record-fields': { direction: 'row', parts: repeat(2, lines('42%', 50)) },
  'course-programme': {
    direction: 'column',
    parts: [bar('66%', 12, 'dark'), ...repeat(3, bar('90%', 8)), bar('40%', 16, 'accent')],
  },
  gallery: { direction: 'row', parts: repeat(3, box('30%', 60)) },
  reviews: { direction: 'row', parts: repeat(2, box('44%', 56)) },
  clients: { direction: 'row', parts: repeat(4, bar('16%', 14, 'dark')) },
  team: { direction: 'row', parts: repeat(3, box('22%', 56)) },
  faq: { direction: 'column', parts: [bar('90%', 12, 'dark'), ...repeat(3, bar('90%', 12))] },
  cta: { direction: 'column', parts: [box('100%', 46, 'accent')] },
  'level-test': {
    direction: 'column',
    parts: [bar('46%', 12, 'dark'), bar('80%', 8), bar('62%', 16, 'accent')],
  },
  form: { direction: 'column', parts: [bar('70%', 12), bar('70%', 12), bar('40%', 16, 'accent')] },
  contacts: { direction: 'row', parts: [bar('40%', 40), box('44%', 60)] },
  video: { direction: 'column', parts: [box('70%', 60, 'dark')] },
  text: {
    direction: 'column',
    parts: [bar('50%', 12, 'dark'), bar('90%', 6), bar('90%', 6), bar('70%', 6)],
  },
} as const satisfies Record<BlockType, Sketch>

/**
 * Общий набросок своего блока, у которого не выбран набросок встроенного: акцентные «скобки»
 * вокруг содержимого — блок, сделанный под этот сайт
 */
const customSketch: Sketch = {
  direction: 'row',
  parts: [
    bar('0.375rem', 40, 'accent'),
    box('34%', 56),
    bar('30%', 26, 'dark'),
    bar('0.375rem', 40, 'accent'),
  ],
}

/**
 * Набросок блока: рисунок, а не содержание — скрыт от диктора, смысл несут название и описание.
 * sketch — тип встроенного блока, чей рисунок взять; нет — общий набросок своего блока
 */
export function BlockSketch({
  sketch: type,
  className,
}: {
  sketch: BlockType | Sketch | undefined
  className?: string
}) {
  const sketch = typeof type === 'string' ? sketches[type] : (type ?? customSketch)
  return (
    <span className={cx(styles.sketch, styles[sketch.direction], className)} aria-hidden="true">
      {sketch.parts.map((part, index) => (
        <span
          // Набросок статичен, детали не переставляются: ключ по месту
          key={index}
          className={cx(
            styles[part.kind],
            // Карточка и текст рисуют свои части сами, общего фона у них нет
            (part.kind === 'bar' || part.kind === 'box') && styles[part.tone],
          )}
          // Размеры — данные наброска, а не оформление: у каждой детали свои
          style={{ width: part.width, height: `${part.height / 16}rem` }}
        />
      ))}
    </span>
  )
}
