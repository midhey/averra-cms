import type { ReactNode } from 'react'
import { IconButton } from './Button'
import styles from './RemovableChip.module.scss'
import { PHONE_SCREEN, useMediaQuery } from './use-media-query'

type RemovableChipProps = {
  children: ReactNode
  /** Подпись кнопки: «Убрать «Студия с нишей под кровать»» */
  removeLabel: string
  /** button — нажатая кнопка: по ней находят соседа для фокуса */
  onRemove: (button: HTMLElement) => void
}

/** Выбранный вариант с крестиком: записи связи и другие короткие наборы. Ставят в `ul` */
export function RemovableChip({ children, removeLabel, onRemove }: RemovableChipProps) {
  const phone = useMediaQuery(PHONE_SCREEN)
  return (
    <li className={styles.chip}>
      <span className={styles.text}>{children}</span>
      <IconButton
        label={removeLabel}
        icon="close"
        variant="quiet"
        size={phone ? 'medium' : 'small'}
        data-chip-remove=""
        onClick={(event) => onRemove(event.currentTarget)}
      />
    </li>
  )
}
