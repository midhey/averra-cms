import type { ReactNode } from 'react'
import { cx } from './cx'
import { type Tilt, tiltAttribute } from './notebook'
import styles from './Stamp.module.scss'

/** success — «пройдено/верно», accent — акцент темы, ink — чернила пометок («100%» курса) */
export type StampTone = 'success' | 'accent' | 'ink'

type StampProps = {
  children: ReactNode
  tone?: StampTone | undefined
  /** small — 78 px (на карточке), medium — 104 px, large — 120 px и шрифт заголовков (уровень) */
  size?: 'small' | 'medium' | 'large' | undefined
  tilt?: Tilt | undefined
  /**
   * Что слышит диктор, когда на штампе сокращение («4/5» → «4 из 5 верно»). Без него читается
   * сам текст штампа
   */
  label?: string | undefined
  /** single — одна рамка без внутренней обводки (штамп «Верно» на примере задания) */
  ring?: 'double' | 'single' | undefined
  className?: string | undefined
}

/** Круглый штамп с двойной рамкой и наклоном: «Верно», «Пройдено», уровень «A2» */
export function Stamp({
  children,
  tone = 'success',
  size = 'medium',
  tilt = 'left',
  label,
  ring = 'double',
  className,
}: StampProps) {
  return (
    <span
      className={cx(styles.root, className)}
      data-tone={tone}
      data-size={size}
      data-tilt={tiltAttribute(tilt)}
      data-ring={ring === 'single' ? 'single' : undefined}
    >
      {label ? (
        <>
          <span aria-hidden="true">{children}</span>
          <span className="visually-hidden">{label}</span>
        </>
      ) : (
        children
      )}
    </span>
  )
}
