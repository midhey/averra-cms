import type { ComponentPropsWithRef } from 'react'
import styles from './CardStack.module.scss'
import { cx } from './cx'

type CardStackProps = ComponentPropsWithRef<'div'> & {
  /** Сколько листов под карточкой: один или два */
  depth?: 1 | 2 | undefined
}

/**
 * Стопка листов: карточка на бумаге, под ней один-два пастельных листа вразнобой — «карточек
 * ещё много» (словарь, повторение). Содержимое — внутри верхней карточки, скотч — дочерний `Tape`
 */
export function CardStack({ depth = 2, className, children, ...rest }: CardStackProps) {
  return (
    <div {...rest} className={cx(styles.root, className)} data-depth={depth}>
      <span aria-hidden="true" data-sheet="1" />
      {depth === 2 && <span aria-hidden="true" data-sheet="2" />}
      <div data-part="card">{children}</div>
    </div>
  )
}
