import type { ReactNode } from 'react'
import { cx } from '../ui/cx'
import styles from './cabinet.module.scss'

export function CabinetHeading({
  children,
  aside,
  className,
}: {
  children: ReactNode
  aside?: ReactNode
  className?: string
}) {
  return (
    <header className={styles.paper}>
      <div className={cx(styles.container, styles.heading, className)}>
        <div className={styles.headingCopy}>{children}</div>
        {aside}
      </div>
    </header>
  )
}
