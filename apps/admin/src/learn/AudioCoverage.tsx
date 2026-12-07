import styles from './AudioScreen.module.scss'

export function AudioCoverage({
  title,
  ready,
  total,
}: {
  title: string
  ready: number
  total: number
}) {
  return (
    <div className={styles.coverage}>
      <span>{title}</span>
      <span className={styles.count}>
        {ready} из {total}
      </span>
      <progress
        className={styles.meter}
        aria-label={title}
        max={Math.max(1, total)}
        value={ready}
      />
    </div>
  )
}
