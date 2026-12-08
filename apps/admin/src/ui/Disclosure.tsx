import type { ComponentPropsWithRef, ReactNode } from 'react'
import { cx } from './cx'
import styles from './Disclosure.module.scss'

/**
 * quiet — заголовок с шевроном без рамки (вопрос «Проверить ответ», «Разбор ответов»);
 * card — карточка с рамкой; toc — надзаголовок колонки оглавления («Все темы», «На странице»)
 */
export type DisclosureVariant = 'quiet' | 'card' | 'toc'

type DisclosureProps = Omit<ComponentPropsWithRef<'details'>, 'title'> & {
  summary: ReactNode
  variant?: DisclosureVariant | undefined
}

/**
 * Раскрывашка на <details>: работает без JS, открывается плавно (::details-content), без движения
 * при prefers-reduced-motion. open/onToggle — как у самого <details>. Та же разметка и тот же CSS —
 * у серверного справочника (класс disclosure, миксин disclosure в @averra/ui)
 */
export function Disclosure({
  summary,
  variant = 'quiet',
  className,
  children,
  ...rest
}: DisclosureProps) {
  return (
    <details {...rest} data-variant={variant} className={cx(styles.root, className)}>
      <summary>{summary}</summary>
      <div>{children}</div>
    </details>
  )
}
