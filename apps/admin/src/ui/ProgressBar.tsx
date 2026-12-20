import type { ComponentPropsWithRef } from 'react'
import { cx } from './cx'
import styles from './ProgressBar.module.scss'

/**
 * Цвет заполнения. primary — акцент темы (прогресс курса в кабинете), action — читаемые «чернила
 * акцента» на мягкой дорожке (админка: озвучка, ученики), level — уровень темы (словарь), inverse —
 * на акцентной карточке («Продолжить» в программе курса), success — готовность («Что заполнить»
 * на обзоре: сколько пунктов уже сделано)
 */
export type ProgressTone = 'primary' | 'action' | 'level' | 'inverse' | 'success'
/** Толщина: medium — 8 px, thin — 6 px (полоса внутри тёмной карточки) */
export type ProgressSize = 'medium' | 'thin'

type ProgressBarProps = Omit<ComponentPropsWithRef<'progress'>, 'children' | 'value' | 'max'> & {
  value: number
  max: number
  tone?: ProgressTone | undefined
  size?: ProgressSize | undefined
}

/**
 * Полоса прогресса — нативный `<progress>`: диктор сам читает долю. Подпись — aria-label или
 * текст рядом. Одна на админку и кабинет: плоская и скруглённая в любом браузере
 */
export function ProgressBar({
  tone = 'primary',
  size = 'medium',
  className,
  ...rest
}: ProgressBarProps) {
  return (
    <progress
      {...rest}
      className={cx(styles.bar, styles[tone], size === 'thin' && styles.thin, className)}
    />
  )
}
