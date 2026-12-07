import { IconButton } from './Button'
import styles from './ScreenWidthToggle.module.scss'

export function ScreenWidthToggle({
  pressed,
  onToggle,
}: {
  pressed: boolean
  onToggle: () => void
}) {
  return (
    <IconButton
      size="small"
      className={styles.toggle}
      icon={pressed ? 'collapse-width' : 'expand-width'}
      label="Во всю ширину"
      title={pressed ? 'Вернуть ширину колонки' : 'Во всю ширину'}
      aria-pressed={pressed}
      onClick={onToggle}
    />
  )
}
