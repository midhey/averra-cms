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

/** Рядом с аватаром выводится имя, поэтому инициалы скрыты от диктора. */
export function Avatar({ name }: { name: string }) {
  return (
    <span className={styles.avatar} aria-hidden="true">
      {initialsOf(name) || <Icon name="user" />}
    </span>
  )
}
