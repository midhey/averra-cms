import type { ComponentPropsWithRef } from 'react'
import { cx } from './cx'
import styles from './TextLink.module.scss'

/**
 * plain — обычная ссылка в тексте: цвет текста темы, тонкая линия, под курсором акцент.
 * action — ссылка-действие («Все курсы →»): жирная, линия цвета темы со смещением
 */
export type TextLinkVariant = 'plain' | 'action'

/** Вид ссылки для Link роутера: `<LearnLink className={textLinkClassName({ variant: 'action' })}>` */
export function textLinkClassName({ variant = 'plain' }: { variant?: TextLinkVariant } = {}) {
  return cx(styles.link, variant === 'action' && styles.action)
}

type TextLinkProps = ComponentPropsWithRef<'a'> & { variant?: TextLinkVariant | undefined }

/** Текстовая ссылка. Кнопкой не выглядит: для действия-кнопки — buttonClassName */
export function TextLink({ variant, className, ...rest }: TextLinkProps) {
  return <a {...rest} className={cx(textLinkClassName({ variant }), className)} />
}
