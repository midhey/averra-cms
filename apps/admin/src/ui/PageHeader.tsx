import { type ReactNode, type Ref, useContext } from 'react'
import styles from './PageHeader.module.scss'
import { ScreenWidthContext } from './Screen'
import { ScreenWidthToggle } from './ScreenWidthToggle'
import { toggleFullScreenWidth } from './screen-width'

type PageHeaderProps = {
  title: ReactNode
  /** Куда уходит фокус, когда кнопки, приведшей сюда, на экране нет (запись только что создали) */
  titleRef?: Ref<HTMLHeadingElement> | undefined
  /** Над заголовком: где мы (название сайта) */
  eyebrow?: ReactNode
  /** Строка сведений под заголовком: адрес сайта, состояние публикации */
  meta?: ReactNode
  /** Действия экрана справа: «Новая страница», «Опубликовать правки» */
  actions?: ReactNode
  /** Над заголовком: кнопка-иконка «Назад к сайту» */
  back?: ReactNode
  /** Крошки над всей шапкой: «Услуги › Ремонт квартир под ключ» */
  breadcrumbs?: ReactNode
}

/** Шапка экрана: заголовок h1, сведения и действия. На узком экране действия уходят вниз */
export function PageHeader({
  title,
  titleRef,
  eyebrow,
  meta,
  actions,
  back,
  breadcrumbs,
}: PageHeaderProps) {
  const fullWidth = useContext(ScreenWidthContext)

  const header = (
    <header className={styles.header}>
      <div className={styles.main}>
        {back}
        <div className={styles.text}>
          {eyebrow && <p className={styles.eyebrow}>{eyebrow}</p>}
          <div className={styles.titleRow}>
            <h1 ref={titleRef} tabIndex={titleRef ? -1 : undefined} className={styles.title}>
              {title}
            </h1>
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
  if (!breadcrumbs) return header
  return (
    <div className={styles.withBreadcrumbs}>
      {breadcrumbs}
      {header}
    </div>
  )
}
