import { cx } from './cx'
import styles from './FilterChips.module.scss'

export type FilterChip<T extends string> = {
  value: T
  label: string
  /** Сколько записей под фильтром: «Все 128», «Пора повторить 12» */
  count?: number | undefined
}

type FilterChipsProps<T extends string> = {
  /** Что фильтрует группа — для диктора: «Показать слова» */
  label: string
  options: readonly FilterChip<T>[]
  value: T
  onChange: (value: T) => void
  className?: string | undefined
}

/**
 * Фильтр-кнопки: группа кнопок с aria-pressed, выбран один фильтр. Выбранный — сплошная заливка
 * против рамки у остальных (вид — общий миксин chip-pill с SegmentedControl appearance="chips").
 * На телефоне — горизонтальная лента без видимой полосы прокрутки
 */
export function FilterChips<T extends string>({
  label,
  options,
  value,
  onChange,
  className,
}: FilterChipsProps<T>) {
  return (
    <fieldset className={cx(styles.root, className)}>
      <legend className="visually-hidden">{label}</legend>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
          {option.count !== undefined && <small>{option.count}</small>}
        </button>
      ))}
    </fieldset>
  )
}
