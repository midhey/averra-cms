import type { ComponentPropsWithRef, ReactNode } from 'react'
import { cx } from './cx'
import styles from './Disclosure.module.scss'

/**
 * Виды по порядку (витрины /dev/ui и кабинета показывают каждый):
 * quiet — заголовок с шевроном без рамки (вопрос «Проверить ответ», «Разбор ответов», «Текстовая
 * версия» письма); card — карточка с рамкой («Приём оплаты», разделы статьи справочника);
 * add — карточка пунктиром для своего («+ своё слово»); action — подчёркнутая ссылка с формой под
 * ней («Изменить цель»); divider — второстепенный раздел под чертой («Мои данные и удаление
 * аккаунта»); toc — надзаголовок колонки оглавления («Все темы», «На странице»)
 */
export const disclosureVariants = ['quiet', 'card', 'add', 'action', 'divider', 'toc'] as const

export type DisclosureVariant = (typeof disclosureVariants)[number]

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
