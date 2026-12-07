import { type ReactNode, useContext } from 'react'
import styles from './PageHeader.module.scss'
import { ScreenWidthContext } from './Screen'
import { ScreenWidthToggle } from './ScreenWidthToggle'
import { toggleFullScreenWidth } from './screen-width'

type PageHeaderProps = {
  title: ReactNode
  /** Над заголовком: где мы (название сайта) */
  eyebrow?: ReactNode
  /** Строка сведений под заголовком: адрес сайта, состояние публикации */
  meta?: ReactNode
  /** Действия экрана справа: «Новая страница», «Опубликовать правки» */
  actions?: ReactNode
  /** Над заголовком: кнопка-иконка «Назад к сайту» */
  back?: ReactNode
}

/** Шапка экрана: заголовок h1, сведения и действия. На узком экране действия уходят вниз */
export function PageHeader({ title, eyebrow, meta, actions, back }: PageHeaderProps) {
  const fullWidth = useContext(ScreenWidthContext)

  return (
    <header className={styles.header}>
      <div className={styles.main}>
        {back}
        <div className={styles.text}>
          {eyebrow && <p className={styles.eyebrow}>{eyebrow}</p>}
          <div className={styles.titleRow}>
            <h1 className={styles.title}>{title}</h1>
            {fullWidth !== null && (
              <ScreenWidthToggle pressed={fullWidth} onToggle={toggleFullScreenWidth} />
            )}
          </div>
          {meta && <div className={styles.meta}>{meta}</div>}
        </div>
      </div>
      {actions && <div className={styles.actions}>{actions}</div>}
    </header>
  )
}
