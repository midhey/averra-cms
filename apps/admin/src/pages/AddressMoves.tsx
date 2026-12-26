import type { PageMove } from '@averra/schema'
import { pagePath } from '../pages-format'
import styles from './AddressMoves.module.scss'

/** Список «было — станет»: какие адреса сменятся. Длинный прокручивается внутри себя */
export function AddressMoves({ moves, label }: { moves: readonly PageMove[]; label: string }) {
  return (
    <ul
      className={styles.moves}
      aria-label={label}
      // Длинный список прокручивается: до него нужно дойти с клавиатуры
      tabIndex={moves.length > SHOWN_WHOLE ? 0 : undefined}
    >
      {moves.map(({ from, to }) => (
        <li key={from} className={styles.move}>
          <span className={styles.term}>Было</span>
          <span className={styles.from}>{pagePath(from)}</span>
          <span className={styles.term}>Станет</span>
          <span className={styles.to}>{pagePath(to)}</span>
        </li>
      ))}
    </ul>
  )
}

/** Столько пар помещается без прокрутки (max-height в стилях) */
const SHOWN_WHOLE = 4
