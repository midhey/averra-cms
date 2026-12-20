import styles from './Avatar.module.scss'
import { Icon } from './Icon'

/** Первые буквы двух слов, с пропуском цифр и знаков перед буквой. */
export function initialsOf(name: string) {
  return name
    .split(/\s+/u)
    .map((part) => /\p{L}/u.exec(part)?.[0])
    .filter((letter): letter is string => letter !== undefined)
    .slice(0, 2)
    .join('')
    .toUpperCase()
}

/** Размер: small — 32 px (строки списков), large — высота контрола (карточка ученика) */
export type AvatarSize = 'small' | 'large'

/**
 * Рядом с аватаром выводится имя, поэтому инициалы скрыты от диктора. tone="brand" — заливка
 * цветом уровня A2 и крупнее (шапка кабинета на макетах)
 */
export function Avatar({
  name,
  tone = 'info',
  size = 'small',
}: {
  name: string
  tone?: 'info' | 'brand'
  size?: AvatarSize
}) {
  return (
    <span
      className={styles.avatar}
      data-tone={tone === 'brand' ? 'brand' : undefined}
      data-size={size === 'large' ? 'large' : undefined}
      aria-hidden="true"
    >
      {initialsOf(name) || <Icon name="user" />}
    </span>
  )
}
