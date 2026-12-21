import type { ReactNode } from 'react'
import { cx } from '../ui/cx'
import styles from './CourseTag.module.scss'

/** Состояние курса или юнита: не начат, идёт, пройден, есть бесплатное, платный */
export type CourseTone = 'new' | 'started' | 'done' | 'free' | 'paid'

/**
 * Метка состояния в тетради кабинета: на обложке курса в каталоге и в карточке юнита программы.
 * Тон — цвет стикера темы, текст сам называет состояние, так что цвет не единственный признак
 */
export function CourseTag({
  tone,
  className,
  children,
}: {
  tone: CourseTone
  className?: string | undefined
  children: ReactNode
}) {
  return (
    <span className={cx(styles.root, className)} data-tone={tone}>
      {children}
    </span>
  )
}
