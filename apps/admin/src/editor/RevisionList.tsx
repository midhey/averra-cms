import type { ReactNode } from 'react'
import styles from './History.module.scss'

export type RevisionListItem = {
  id: string
  version: number
  /** Дата публикации и автор одной строкой */
  meta: string
  /** Заголовок версии — у страницы и урока; у настроек сайта его нет */
  title?: string | undefined
  /** Пометка рядом с номером: «сейчас на сайте», «текущая» */
  badge?: ReactNode
}

type RevisionListProps = {
  items: readonly RevisionListItem[]
  selectedId: string | null | undefined
  /** Имя списка для диктора, если рядом нет заголовка «История публикаций» */
  label?: string | undefined
  /** Идёт возврат версии: выбор другой подождёт */
  disabled?: boolean | undefined
  onSelect: (id: string) => void
}

/**
 * Список версий из истории: карточка-кнопка на версию, выбранная — нажатая (aria-pressed) в рамке
 * акцента. Один на историю страницы, общих настроек и материалов Learn — чтобы выбор везде
 * выглядел одинаково, а не только там, где список верстали заново
 */
export function RevisionList({ items, selectedId, label, disabled, onSelect }: RevisionListProps) {
  return (
    <ol className={styles.list} aria-label={label}>
      {items.map((item) => (
        <li key={item.id}>
          <button
            type="button"
            className={styles.item}
            data-revision-id={item.id}
            aria-pressed={item.id === selectedId}
            disabled={disabled}
            onClick={() => onSelect(item.id)}
          >
            <span className={styles.version}>
              Версия {item.version}
              {item.badge}
            </span>
            <span className={styles.meta}>{item.meta}</span>
            {item.title !== undefined && <span className={styles.title}>{item.title}</span>}
          </button>
        </li>
      ))}
    </ol>
  )
}
