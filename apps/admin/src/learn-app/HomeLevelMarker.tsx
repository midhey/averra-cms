import { Icon } from '../ui/Icon'
import styles from './HomePage.module.scss'

export function HomeLevelMarker({
  level,
  current = false,
  completed = false,
}: {
  level: string
  current?: boolean
  completed?: boolean
}) {
  return (
    <div className={styles.levelMarker}>
      <span className={styles.levelCircle} data-reached={current || completed || undefined}>
        {level}
      </span>
      {(current || completed) && (
        <span className={styles.levelStatus}>
          {completed && <Icon name="check" size={15} />}
          {[completed && 'Пройден', current && 'Вы здесь'].filter(Boolean).join(' · ')}
        </span>
      )}
    </div>
  )
}
