import type { ComponentPropsWithRef, ReactNode } from 'react'
import { cx } from './cx'
import { type Tilt, tiltAttribute } from './notebook'
import styles from './PaperSheet.module.scss'

/** lined — линейка, grid — клетка, plain — чистый лист */
export type PaperRule = 'lined' | 'grid' | 'plain'

type PaperSheetProps = Omit<ComponentPropsWithRef<'div'>, 'title'> & {
  rule?: PaperRule | undefined
  /** Красная линия поля слева */
  margin?: boolean | undefined
  /**
   * Номера пунктов `<ol>` внутри листа — на поле, рукописные («1, 2, 3» в упражнении).
   * Включает и поле
   */
  numbered?: boolean | undefined
  /** Шапка листа с подчёркиванием: «Попробуйте · урок 1» */
  title?: ReactNode
  /** Справа в шапке: ярлык уровня, счётчик */
  titleAside?: ReactNode
  tilt?: Tilt | undefined
  /** Элемент листа: секция с заголовком, статья или просто блок */
  as?: 'div' | 'section' | 'article' | undefined
}

/**
 * Лист тетради: линейка или клетка (строки текста стоят на линиях), поле с красной линией,
 * нумерация строк на поле, шапка с подчёркиванием, лёгкий наклон. Скотч — дочерний `Tape`
 */
export function PaperSheet({
  rule = 'lined',
  margin = false,
  numbered = false,
  title,
  titleAside,
  tilt = 'none',
  as: Element = 'div',
  className,
  children,
  ...rest
}: PaperSheetProps) {
  return (
    <Element
      {...rest}
      className={cx(styles.root, className)}
      data-rule={rule}
      data-margin={margin || numbered ? '' : undefined}
      data-numbered={numbered ? '' : undefined}
      data-tilt={tiltAttribute(tilt)}
    >
      {(title || titleAside) && (
        <header>
          <span>{title}</span>
          {titleAside}
        </header>
      )}
      <div>{children}</div>
    </Element>
  )
}
