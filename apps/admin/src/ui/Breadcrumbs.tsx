import type { ReactNode } from 'react'
import styles from './Breadcrumbs.module.scss'
import { cx } from './cx'

/** Что получает ссылка пункта: полный текст в title (строка может обрезаться многоточием) */
export type CrumbLinkProps = { title: string; children: string }

export type Crumb = {
  label: string
  /** Ссылка пункта — Link роутера или <a>. Без неё пункт — просто текст */
  link?: ((props: CrumbLinkProps) => ReactNode) | undefined
}

type BreadcrumbsProps = {
  items: readonly Crumb[]
  /** Название навигации для диктора */
  label?: string | undefined
  /**
   * Последний пункт — текущая страница (aria-current="page", без ссылки). false — когда путь ведёт
   * к странице, но не называет её саму (урок: «Курс › Юнит»)
   */
  current?: boolean | undefined
  className?: string | undefined
}

/**
 * Хлебные крошки — одни на кабинет, справочник и админку. Одна строка: длинное — многоточием,
 * полный текст — в title; разделитель — шеврон; на телефоне «… › Раздел › Тема». Разметку и CSS
 * повторяет серверный справочник (referenceBreadcrumbs, миксин breadcrumbs в @averra/ui)
 */
export function Breadcrumbs({
  items,
  label = 'Хлебные крошки',
  current = true,
  className,
}: BreadcrumbsProps) {
  return (
    <nav aria-label={label} className={cx(styles.root, className)}>
      {/* biome-ignore lint/a11y/noRedundantRoles: Safari без маркеров списка теряет роль list */}
      <ol role="list">
        {items.map((item, index) => {
          const here = current && index === items.length - 1
          return (
            <li key={`${index}-${item.label}`}>
              {item.link && !here ? (
                item.link({ title: item.label, children: item.label })
              ) : (
                <span title={item.label} aria-current={here ? 'page' : undefined}>
                  {item.label}
                </span>
              )}
            </li>
          )
        })}
      </ol>
    </nav>
  )
}
