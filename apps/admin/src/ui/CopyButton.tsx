import type { ComponentProps, ReactNode, RefObject } from 'react'
import { Button } from './Button'
import styles from './CopyButton.module.scss'
import { cx } from './cx'
import { useCopy } from './use-copy'

type CopyButtonProps = Omit<ComponentProps<typeof Button>, 'onClick' | 'children'> & {
  /** Что копировать */
  text: string
  /** Что сказать после копирования: «Адрес скопирован» */
  copied: string
  /** Где этот текст на экране: при отказе браузера он выделится (поле, pre, code) */
  source?: RefObject<HTMLElement | null> | undefined
  children: ReactNode
}

/**
 * Кнопка «Скопировать» со строкой состояния рядом. Строка — постоянная живая область
 * (role="status"): она есть ещё до нажатия, поэтому диктор прочитает итог. Появись она вместе с
 * текстом, её объявление часто терялось бы
 */
export function CopyButton({ text, copied, source, children, ...rest }: CopyButtonProps) {
  const { state, copy } = useCopy()
  return (
    <>
      <Button {...rest} onClick={() => void copy(text, { copied, source: source?.current })}>
        {children}
      </Button>
      <span role="status" className={cx(styles.status, state?.ok === false && styles.failed)}>
        {state?.text}
      </span>
    </>
  )
}
