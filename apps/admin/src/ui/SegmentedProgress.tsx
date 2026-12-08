import { cx } from './cx'
import styles from './SegmentedProgress.module.scss'

type SegmentedProgressProps = {
  /** Название полосы для диктора: «Шаги урока», «Части теста» */
  label: string
  /** Названия отрезков по порядку: «Шаг 1» … или «Грамматика», «Лексика», «Чтение» */
  segments: readonly string[]
  /**
   * Индекс текущего отрезка (с нуля): до него — пройдены, после — впереди. Равен длине
   * списка — пройдено всё
   */
  current: number
  /** Подписи под отрезками (части теста); без них — только полоса (шаги урока) */
  showLabels?: boolean | undefined
  className?: string | undefined
}

const STATE_TEXT = { done: 'пройден', current: 'текущий', ahead: 'впереди' } as const

/**
 * Полоса из отрезков: шаги урока или части теста. Пройденный залит, текущий — пустой с обводкой,
 * впереди — тихий. Диктор слышит каждый отрезок с состоянием, текущий отмечен aria-current
 */
export function SegmentedProgress({
  label,
  segments,
  current,
  showLabels = false,
  className,
}: SegmentedProgressProps) {
  return (
    <ol
      aria-label={label}
      className={cx(styles.root, className)}
      data-labels={showLabels ? '' : undefined}
    >
      {segments.map((segment, index) => {
        const state = index < current ? 'done' : index === current ? 'current' : 'ahead'
        return (
          <li
            key={`${index}-${segment}`}
            data-state={state}
            aria-current={state === 'current' ? 'step' : undefined}
          >
            <span data-part="label" className={showLabels ? undefined : 'visually-hidden'}>
              {segment}
            </span>
            <span className="visually-hidden">, {STATE_TEXT[state]}</span>
          </li>
        )
      })}
    </ol>
  )
}
