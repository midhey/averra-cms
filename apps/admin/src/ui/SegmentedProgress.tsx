// biome-ignore-all lint/a11y/noRedundantRoles: Safari без маркеров теряет семантику списка.
import type { CSSProperties } from 'react'
import { cx } from './cx'
import type { LevelIndex } from './notebook'
import styles from './SegmentedProgress.module.scss'

type Segment = { label: string; value: number; level?: LevelIndex | undefined }

type SegmentedProgressProps = {
  /** Название полосы для диктора: «Шаги урока», «Части теста» */
  label: string
  /** Подписи под отрезками. Без них — только полоса */
  showLabels?: boolean | undefined
  className?: string | undefined
} & (
  | {
      /** Шаги урока или части теста. Индекс current равен длине списка, если пройдены все */
      segments: readonly string[]
      current: number
      /** Если шаги можно проходить в произвольном порядке, передайте их фактическое состояние */
      completed?: readonly boolean[] | undefined
    }
  | {
      /** Независимый прогресс каждого уровня или модуля в процентах (0–100) */
      progress: readonly Segment[]
    }
)

const STATE_TEXT = { done: 'пройден', current: 'текущий', ahead: 'впереди' } as const

/**
 * Полоса из отрезков: шаги урока или части теста. Пройденный залит, текущий — пустой с обводкой,
 * впереди — тихий. Диктор слышит каждый отрезок с состоянием, текущий отмечен aria-current
 */
export function SegmentedProgress({
  label,
  showLabels = false,
  className,
  ...steps
}: SegmentedProgressProps) {
  if ('progress' in steps) {
    return (
      <ol role="list" aria-label={label} className={cx(styles.root, className)} data-progress="">
        {steps.progress.map(({ label, value, level }, index) => (
          <li
            key={`${index}-${label}`}
            data-level={level}
            style={{ '--segment-value': `${value}%` } as CSSProperties}
          >
            <span className={showLabels ? undefined : 'visually-hidden'}>
              {label} <strong>{value}%</strong>
            </span>
          </li>
        ))}
      </ol>
    )
  }
  const { segments, current, completed } = steps
  return (
    <ol
      role="list"
      aria-label={label}
      className={cx(styles.root, className)}
      data-labels={showLabels ? '' : undefined}
    >
      {segments.map((segment, index) => {
        const done = completed?.[index] ?? index < current
        const active = index === current
        const state = active ? 'current' : done ? 'done' : 'ahead'
        return (
          <li
            key={`${index}-${segment}`}
            data-state={state}
            aria-current={active ? 'step' : undefined}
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
