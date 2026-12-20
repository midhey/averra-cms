import type { DetailsHTMLAttributes, ReactNode } from 'react'
import styles from './Accordion.module.css'

type AccordionProps = Omit<DetailsHTMLAttributes<HTMLDetailsElement>, 'className' | 'children'> & {
  /** Строка-заголовок. Без заголовков h1–h6 внутри: у роли «кнопка» summary они теряются */
  summary: ReactNode
  children: ReactNode
  /** Класс самого details: рамка, фон, отступы карточки */
  className?: string
  /** Класс строки summary: шрифт и поля по вертикали; место под значок и сам значок — мастера */
  summaryClassName?: string
}

/**
 * Раскрывашка сайта — одна на все блоки (эталон — «Вопросы и ответы»): настоящие details и
 * summary раскрываются без JavaScript, с клавиатуры (Enter, пробел) и для диктора. Значок «+»,
 * у открытой — «−», одинаковый во всех браузерах вместо их треугольников; кольцо фокуса — своё
 */
export function Accordion({
  summary,
  children,
  className,
  summaryClassName,
  ...rest
}: AccordionProps) {
  return (
    <details className={[styles.item, className].filter(Boolean).join(' ')} {...rest}>
      <summary className={[styles.summary, summaryClassName].filter(Boolean).join(' ')}>
        {summary}
        <span className={styles.marker} aria-hidden="true" />
      </summary>
      {children}
    </details>
  )
}
