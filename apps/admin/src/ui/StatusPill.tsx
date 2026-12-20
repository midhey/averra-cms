import type { ReactNode } from 'react'
import { cx } from './cx'
import styles from './StatusPill.module.scss'

/** level-1…6 — цвет уровня темы: плашки первого экрана кабинета («48 уроков», «12 бесплатно») */
export type StatusTone =
  | 'success'
  | 'warning'
  | 'danger'
  | 'info'
  | 'neutral'
  | 'accent'
  | `level-${1 | 2 | 3 | 4 | 5 | 6}`

type StatusPillProps = {
  tone: StatusTone
  /**
   * label — плашка со счётчиком, pill и dot — состояние с индикатором, chip — короткий факт в рамке
   * («48 уроков», «B1+», «от 990 ₽»): компактный, чтобы несколько фактов умещались строкой; tag —
   * тот же факт плоской плашкой цвета тона (карточки курсов на главной)
   */
  appearance?: 'pill' | 'dot' | 'label' | 'chip' | 'tag'
  /**
   * large — крупная плашка первого экрана кабинета (14 px, на телефоне 13 px). Страница размер
   * плашки снаружи не меняет
   */
  size?: 'medium' | 'large' | undefined
  /** Место в раскладке экрана (не меняет вид плашки) */
  className?: string | undefined
  children: ReactNode
}

/**
 * Состояние словами и цветом: «Опубликована», «Черновик», «Есть правки», «Новая», «Ошибка».
 * Цвет только помогает — смысл несёт текст, а точки тонов различаются ещё и по светлоте
 */
export function StatusPill({
  tone,
  appearance = 'pill',
  size = 'medium',
  className,
  children,
}: StatusPillProps) {
  return (
    <span
      className={cx(
        styles.status,
        styles[appearance],
        // Классы CSS-модуля — camelCase: tone="level-2" → .level2
        styles[tone.replace('level-', 'level')],
        size === 'large' && styles.large,
        className,
      )}
    >
      {appearance !== 'label' && appearance !== 'chip' && appearance !== 'tag' && (
        <span className={styles.indicator} aria-hidden="true" />
      )}
      {children}
    </span>
  )
}
