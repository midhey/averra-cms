import { createContext, type ReactNode, type Ref, useId } from 'react'
import { cardClassName } from './Card'
import { cx } from './cx'
import styles from './Screen.module.scss'
import { useFullScreenWidth } from './screen-width'

export const ScreenWidthContext = createContext<boolean | null>(null)

/** Колонка для настроек и сведений, вся рабочая область для списков и редакторов */
export function Screen({ children, layout }: { children: ReactNode; layout: 'column' | 'wide' }) {
  const fullWidth = useFullScreenWidth()
  const column = layout === 'column'
  return (
    <ScreenWidthContext value={column ? fullWidth : null}>
      <main
        className={cx(
          styles.screen,
          column && styles.column,
          column && fullWidth && styles.fullWidth,
        )}
      >
        {children}
      </main>
    </ScreenWidthContext>
  )
}

/** Список с таблицей и панель деталей, если она открыта */
export const splitLayoutClassName = styles.splitLayout

type SectionProps = {
  title: ReactNode
  /** Под заголовком: что это за раздел */
  description?: ReactNode
  /** Справа от заголовка: «Все заявки», «Обновить», поиск */
  actions?: ReactNode
  /** На телефоне действия занимают всю строку: поиск над списком — во всю ширину */
  wideActions?: boolean
  /** Обернуть содержимое в карточку (форма, сведения). Таблица и сетка карточек — без неё */
  card?: boolean
  /** Карточка целиком, с заголовком внутри: небольшие карточки состояния рядом с формой */
  panel?: boolean
  /** Заголовок, на который переводят фокус после удаления строки (tabIndex={-1}) */
  headingRef?: Ref<HTMLHeadingElement>
  /** Якорь раздела: ссылка «Подробнее» с другого экрана */
  id?: string
  children: ReactNode
}

/**
 * Раздел экрана — ориентир region с именем по заголовку h2: по нему его находит диктор
 * (и e2e). Заголовок и действия — строкой над содержимым, как «Страницы» и «Последние заявки»
 */
export function Section({
  title,
  description,
  actions,
  wideActions,
  card,
  panel,
  headingRef,
  id,
  children,
}: SectionProps) {
  const headingId = useId()
  return (
    <section
      id={id}
      aria-labelledby={headingId}
      className={panel ? cardClassName() : styles.section}
    >
      <div className={styles.sectionHead}>
        <div className={styles.sectionText}>
          <h2
            id={headingId}
            ref={headingRef}
            tabIndex={headingRef ? -1 : undefined}
            className={styles.sectionTitle}
          >
            {title}
          </h2>
          {description && <div className={styles.sectionDescription}>{description}</div>}
        </div>
        {actions && (
          <div className={cx(styles.sectionActions, wideActions && styles.wideActions)}>
            {actions}
          </div>
        )}
      </div>
      {card ? <div className={cx(cardClassName(), styles.cardBody)}>{children}</div> : children}
    </section>
  )
}

/** Сведения «название — значение» (почта, состояние установки, согласие посетителя) */
export function Facts({
  items,
  label,
}: {
  items: ReadonlyArray<readonly [ReactNode, ReactNode]>
  label?: string
}) {
  return (
    <dl className={styles.facts} aria-label={label}>
      {items.map(([term, value], index) => (
        // Строки сведений не переставляются: ключ по месту
        <div key={index} className={styles.fact}>
          <dt className={styles.term}>{term}</dt>
          <dd className={styles.value}>{value}</dd>
        </div>
      ))}
    </dl>
  )
}

/** Строка формы с кнопками: «Сохранить», «Сохранить без проверки» */
export function FormActions({ children }: { children: ReactNode }) {
  return <div className={styles.formActions}>{children}</div>
}

/** Форма столбиком с ритмом концепта */
export const formClassName = styles.form
/** Приглушённый поясняющий текст */
export const mutedClassName = styles.muted
/** Моноширинный: адреса, версии */
export const monoClassName = styles.mono
