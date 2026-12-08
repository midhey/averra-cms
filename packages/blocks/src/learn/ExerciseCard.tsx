import type { ComponentPropsWithoutRef, ReactNode } from 'react'
import styles from './player.module.css'
import { PlayerButton } from './player-ui'

export function ExerciseCard(props: Omit<ComponentPropsWithoutRef<'section'>, 'className'>) {
  return <section {...props} className={`${styles.exercise} ${styles.stack}`} />
}

export function ExerciseSubmit({ children, disabled }: { children: ReactNode; disabled: boolean }) {
  return (
    <PlayerButton type="submit" look="primary" className={styles.check} disabled={disabled}>
      {children}
    </PlayerButton>
  )
}
