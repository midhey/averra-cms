import type { HTMLAttributes } from 'react'
import styles from './Card.module.scss'
import { cx } from './cx'

type CardLook = {
  /**
   * none — содержимое само задаёт поля (таблица), compact — плотнее (заявка в списке), roomy —
   * колонка помощи кабинета 18 × 20, на телефоне 16 («Слова урока», «Преподаватель»)
   */
  padding?: 'normal' | 'compact' | 'roomy' | 'none' | undefined
  /** Вся карточка — ссылка или кнопка: подсветка при наведении */
  interactive?: boolean | undefined
  /** inverse — контрастная карточка с главным следующим действием */
  tone?: 'default' | 'inverse' | undefined
}

/** Вид карточки для ссылки роутера: карточка-цифра «Новые заявки», заявка в списке */
export function cardClassName({
  padding = 'normal',
  interactive = false,
  tone = 'default',
}: CardLook = {}) {
  return cx(
    styles.card,
    styles[padding],
    interactive && styles.interactive,
    tone === 'inverse' && styles.inverse,
  )
}

type CardProps = HTMLAttributes<HTMLElement> &
  CardLook & {
    as?: 'div' | 'section' | 'article' | 'li'
  }

/** Белая поверхность с рамкой: раздел экрана, карточка-цифра, заявка */
export function Card({
  as: Tag = 'div',
  padding,
  interactive,
  tone,
  className,
  ...rest
}: CardProps) {
  return <Tag {...rest} className={cx(cardClassName({ padding, interactive, tone }), className)} />
}
