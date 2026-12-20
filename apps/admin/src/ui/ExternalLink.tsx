import type { ComponentPropsWithRef } from 'react'
import { type ButtonSize, type ButtonVariant, buttonClassName } from './Button'
import { cx } from './cx'
import { Icon } from './Icon'
import { type TextLinkVariant, textLinkClassName } from './TextLink'

/** Скрытая подпись по умолчанию: диктор заранее слышит, что откроется новая вкладка */
export const newTabNote = '(откроется в новой вкладке)'

type ExternalLinkProps = Omit<ComponentPropsWithRef<'a'>, 'target' | 'rel'> & {
  /**
   * Вид ссылки в тексте: plain и action — как у TextLink; inherit — без своего класса, вид даёт
   * окружение (ссылка внутри подписи согласия в кабинете, домен в шапке боковой панели)
   */
  variant?: TextLinkVariant | 'inherit' | undefined
  /** Ссылка в виде кнопки («Открыть чат с ботом»): вид и высота мастера Button */
  button?: { variant?: ButtonVariant | undefined; size?: ButtonSize | undefined } | undefined
  /**
   * Значок «наружу»: видно глазами, что уйдёте с админки. Убирать — только внутри фразы, где
   * значок разорвал бы текст (условия оферты в кабинете)
   */
  icon?: boolean | undefined
  /** Скрытая подпись для диктора, если о новой вкладке нужно сказать точнее («сайт, …») */
  note?: string | undefined
}

/**
 * Ссылка в новой вкладке. Одна на админку и кабинет: rel без доступа новой вкладки к этой
 * странице и без адреса откуда, значок «наружу» и скрытая подпись о новой вкладке (WCAG 3.2.5).
 * Раньше такие ссылки верстали по месту, и подпись для диктора была у двух из девяти. Значок
 * скрыт от диктора — о вкладке говорит подпись
 */
export function ExternalLink({
  variant = 'plain',
  button,
  icon = true,
  note = newTabNote,
  className,
  children,
  ...rest
}: ExternalLinkProps) {
  const look = button
    ? buttonClassName(button)
    : variant === 'inherit'
      ? undefined
      : textLinkClassName({ variant })
  const mark = icon && <Icon name="external" size={button ? 16 : 14} />
  return (
    <a {...rest} target="_blank" rel="noopener noreferrer" className={cx(look, className)}>
      {/* У кнопки значок перед подписью, как у мастера Button; в тексте — после слова */}
      {button && mark}
      {children}
      {!button && mark}
      <span className="visually-hidden"> {note}</span>
    </a>
  )
}
