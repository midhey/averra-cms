import { learnCourseCoverPath } from '@averra/schema'
import { type ReactNode, useState } from 'react'
import { cx } from '../ui/cx'
import { Icon } from '../ui/Icon'
import styles from './CourseCover.module.scss'

/** Название курса рядом с картинкой уже подписывает карточку. */
export function CourseCover({
  mediaId,
  className,
  children,
}: {
  mediaId?: string | null | undefined
  className?: string | undefined
  children?: ReactNode
}) {
  const [failed, setFailed] = useState<string>()
  return (
    <div className={cx(styles.cover, className)}>
      <div className={styles.visual} aria-hidden="true">
        <Icon name="book" size={52} />
        {mediaId && mediaId !== failed && (
          <img
            key={mediaId}
            src={learnCourseCoverPath(mediaId)}
            alt=""
            loading="lazy"
            decoding="async"
            onError={() => setFailed(mediaId)}
          />
        )}
      </div>
      {children}
    </div>
  )
}
