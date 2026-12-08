import type { ReactNode } from 'react'
import { cx } from './cx'
import styles from './StatusPill.module.scss'

export type StatusTone = 'success' | 'warning' | 'danger' | 'info' | 'neutral' | 'accent'

type StatusPillProps = {
  tone: StatusTone
  /** label — плашка со счётчиком, pill и dot — состояние с индикатором */
  appearance?: 'pill' | 'dot' | 'label'
  /** Место в раскладке экрана (не меняет вид плашки) */
  className?: string | undefined
  children: ReactNode
}

/**
 * Состояние словами и цветом: «Опубликована», «Черновик», «Есть правки», «Новая», «Ошибка».
 * Цвет только помогает — смысл несёт текст, а точки тонов различаются ещё и по светлоте
 */
export function StatusPill({ tone, appearance = 'pill', className, children }: StatusPillProps) {
  return (
    <span className={cx(styles.status, styles[appearance], styles[tone], className)}>
      {appearance !== 'label' && <span className={styles.indicator} aria-hidden="true" />}
      {children}
    </span>
  )
}
