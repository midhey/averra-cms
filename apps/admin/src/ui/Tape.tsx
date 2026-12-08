import { cx } from './cx'
import styles from './Tape.module.scss'

/** Где приклеен: по центру верхнего края, ближе к углу, наискось через угол */
export type TapePosition = 'top' | 'top-left' | 'top-right' | 'corner-left' | 'corner-right'

/**
 * Полоска скотча поверх края листа, стикера или карточки. Кладётся внутрь них (у мастер-
 * компонентов тетради position: relative уже есть). Украшение — диктору не видна
 */
export function Tape({
  position = 'top',
  className,
}: {
  position?: TapePosition | undefined
  className?: string | undefined
}) {
  return <span aria-hidden="true" className={cx(styles.root, className)} data-position={position} />
}
