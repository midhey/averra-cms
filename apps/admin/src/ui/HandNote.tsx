import type { ReactNode } from 'react'
import { cx } from './cx'
import styles from './HandNote.module.scss'
import { type Tilt, tiltAttribute } from './notebook'

/** Куда смотрит стрелка-росчерк после подписи */
export type HandArrow = 'right' | 'down' | 'up-right' | 'wave'

type HandNoteProps = {
  children?: ReactNode
  arrow?: HandArrow | undefined
  /** ink — чернила пометок темы, muted — тихий, text — цвет окружения */
  tone?: 'ink' | 'muted' | 'text' | undefined
  size?: 'small' | 'medium' | 'large' | undefined
  tilt?: Tilt | undefined
  /** p — отдельной строкой (надзаголовок), span — внутри строки или поверх карточки */
  as?: 'p' | 'span' | undefined
  className?: string | undefined
}

// Росчерки нарисованы под свои пропорции: поворот одной стрелки исказил бы изгиб
const ARROWS: Record<HandArrow, { viewBox: string; paths: readonly string[] }> = {
  right: { viewBox: '0 0 60 24', paths: ['M3 16C18 6 34 20 54 10', 'M45 4l10 6-7 9'] },
  down: { viewBox: '0 0 24 48', paths: ['M7 3c12 10 14 26 7 40', 'M5 35l9 9 7-11'] },
  wave: { viewBox: '0 0 100 40', paths: ['M4 28c10-22 22-22 30 0s22 22 30 0 22-22 30 0'] },
  'up-right': {
    viewBox: '0 0 130 70',
    paths: ['M6 60C40 62 80 50 110 18', 'M96 16l16-2-4 16'],
  },
}

/**
 * Рукописная пометка шрифтом --font-hand («выберите тетрадь», «вы здесь ↓»), по желанию со
 * стрелкой-росчерком. Без рукописного шрифта в теме — курсив
 */
export function HandNote({
  children,
  arrow,
  tone = 'ink',
  size = 'medium',
  tilt = 'none',
  as: Element = 'p',
  className,
}: HandNoteProps) {
  const drawing = arrow && ARROWS[arrow]
  return (
    <Element
      className={cx(styles.root, className)}
      data-tone={tone}
      data-size={size}
      data-arrow={arrow}
      data-tilt={tiltAttribute(tilt)}
    >
      {children}
      {drawing && (
        <svg aria-hidden="true" data-part="arrow" viewBox={drawing.viewBox} strokeWidth={4}>
          {drawing.paths.map((d) => (
            <path key={d} d={d} />
          ))}
        </svg>
      )}
    </Element>
  )
}
