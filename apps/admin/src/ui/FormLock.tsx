import type { ReactNode } from 'react'
import styles from './FormLock.module.scss'

type FormLockProps = {
  /** Идёт действие, которое заменит форму целиком: правки за это время пропали бы */
  locked: boolean
  children: ReactNode
}

/**
 * Поля, которые не принимают правок, пока возвращается версия или загружается свежий черновик.
 * inert, а не disabled у каждого поля: закрывает и списки с перетаскиванием, и редактор кода.
 * Кнопку, которая запустила действие, держите снаружи — иначе с неё уйдёт фокус
 */
export function FormLock({ locked, children }: FormLockProps) {
  return (
    <div className={styles.lock} inert={locked}>
      {children}
    </div>
  )
}
