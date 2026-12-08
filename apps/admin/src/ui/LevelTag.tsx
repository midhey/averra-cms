import type { ReactNode } from 'react'
import { cx } from './cx'
import styles from './LevelTag.module.scss'
import type { LevelIndex } from './notebook'

type LevelTagProps = {
  /** Номер уровня 1…6 — цвет из темы */
  level: LevelIndex
  /** Код уровня из данных курса: «A1» */
  children: ReactNode
  /** tag — плашка в строке (шапка урока), tab — язычок над карточкой */
  shape?: 'tag' | 'tab' | undefined
  /** Полное название для диктора и подсказки: «Уровень A1 — начальный» */
  title?: string | undefined
  className?: string | undefined
}

/** Ярлык уровня цветом уровня темы: плашка «A1» или язычок над карточкой */
export function LevelTag({ level, children, shape = 'tag', title, className }: LevelTagProps) {
  return (
    <span
      className={cx(styles.root, className)}
      data-level={level}
      data-shape={shape}
      data-part={shape === 'tab' ? 'tab' : undefined}
      title={title}
    >
      {children}
    </span>
  )
}
