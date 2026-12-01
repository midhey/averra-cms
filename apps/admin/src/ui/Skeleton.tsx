import type { ReactNode } from 'react'
import styles from './Skeleton.module.scss'

export function Skeleton({
  label,
  className,
  children,
}: {
  label: string
  className?: string
  children: ReactNode
}) {
  return (
    <div className={className} role="status" aria-busy="true">
      <span className={styles.label}>{label}</span>
      {children}
    </div>
  )
}

export function SkeletonBar({
  shape = 'line',
  width = 'full',
}: {
  shape?: 'line' | 'heading' | 'control' | 'card'
  width?: 'short' | 'medium' | 'full'
}) {
  return <span className={styles.bar} data-shape={shape} data-width={width} aria-hidden="true" />
}

export function SkeletonLines({ label }: { label: string }) {
  return (
    <Skeleton className={styles.lines} label={label}>
      <SkeletonBar width="medium" />
      <SkeletonBar />
      <SkeletonBar />
      <SkeletonBar width="medium" />
    </Skeleton>
  )
}
