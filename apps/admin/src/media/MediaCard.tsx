import type { ReactNode } from 'react'
import { cx } from '../ui/cx'
import { Icon } from '../ui/Icon'
import styles from './MediaCard.module.scss'

type MediaCardProps = {
  /** Превью; нет — значок картинки */
  thumbnail?: string | undefined
  /** Имя файла; нет — только строка meta */
  name?: string | undefined
  /** Размеры и форматы или почему картинки нет: «Картинка не выбрана» */
  meta: ReactNode
  /** Кнопка справа: «Выбрать картинку», «Заменить». Нет — только просмотр */
  action?: ReactNode
  /** Ошибка у поля: красная рамка (сам текст ошибки — под карточкой) */
  invalid?: boolean
  /** Превью квадратом и целиком — для иконки сайта */
  square?: boolean
  /** Превью целиком, без обрезки (SVG-логотип) */
  whole?: boolean
  /** card — строкой, tile — крупное превью 4:3, имя и действие под ним */
  layout?: 'card' | 'tile' | undefined
}

/** Карточка картинки в поле выбора из медиатеки: превью, имя и размеры, действие */
export function MediaCard({
  thumbnail,
  name,
  meta,
  action,
  invalid,
  square,
  whole,
  layout = 'card',
}: MediaCardProps) {
  return (
    <div
      className={layout === 'tile' ? styles.tile : styles.card}
      data-invalid={invalid ? true : undefined}
    >
      {thumbnail ? (
        <img
          className={cx(styles.thumb, square && styles.square, whole && styles.whole)}
          src={thumbnail}
          alt=""
        />
      ) : (
        <span className={cx(styles.placeholder, square && styles.square)} aria-hidden="true">
          <Icon name="media" />
        </span>
      )}
      {/* У крупного превью имени файла нет: картинку и так видно, а место под ней — для кнопок */}
      <span className={cx(styles.about, layout === 'tile' && name && 'visually-hidden')}>
        {name && <span className={styles.name}>{name}</span>}
        <span className={styles.meta}>{meta}</span>
      </span>
      {action}
    </div>
  )
}
