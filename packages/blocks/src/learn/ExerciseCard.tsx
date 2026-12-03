import type { ComponentPropsWithoutRef, ReactNode } from 'react'
import styles from './player.module.css'

export function ExerciseCard(props: Omit<ComponentPropsWithoutRef<'section'>, 'className'>) {
  return <section {...props} className={`${styles.exercise} ${styles.stack}`} />
}

export function ExerciseSubmit({ children, disabled }: { children: ReactNode; disabled: boolean }) {
  return (
    <button type="submit" className={styles.check} disabled={disabled}>
      {children}
    </button>
  )
}
