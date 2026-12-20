import { Button } from './Button'
import { cx } from './cx'
import styles from './Pagination.module.scss'

type PageWindow = { offset: number; pageSize: number; total: number }

/** «21–40 из 45»: номера первой и последней строки страницы */
export function pageRange({ offset, pageSize, total }: PageWindow) {
  return `${Math.min(offset + 1, total)}–${Math.min(offset + pageSize, total)} из ${total}`
}

/** Нужны ли кнопки: строк больше страницы или человек уже не на первой (список сузили) */
export function hasPages({ offset, pageSize, total }: PageWindow) {
  return offset > 0 || total > pageSize
}

type PaginationProps = PageWindow & {
  /**
   * Грузится следующая страница (старая показана как заглушка): листать дальше нельзя, кнопки
   * aria-disabled — второй запрос не уйдёт
   */
  busy?: boolean | undefined
  /** Новое смещение: страница назад или вперёд */
  onChange: (offset: number) => void
  /** Что листаем — подпись навигации для диктора: «Страницы платежей» */
  label: string
  /** Место в раскладке (отступы внутри карточки) */
  className?: string | undefined
}

/**
 * Постраничная навигация списка: «Назад», диапазон строк, «Дальше». На первой и последней
 * странице кнопка недоступна через aria-disabled, а не disabled: нажатая кнопка остаётся в фокусе,
 * иначе он упал бы на body. Одна страница — навигации нет
 */
export function Pagination({
  offset,
  pageSize,
  total,
  busy = false,
  onChange,
  label,
  className,
}: PaginationProps) {
  if (!hasPages({ offset, pageSize, total })) return null
  const first = offset === 0 || busy
  const last = offset + pageSize >= total || busy
  return (
    <nav aria-label={label} className={cx(styles.pagination, className)}>
      <Button
        size="small"
        aria-disabled={first || undefined}
        onClick={() => onChange(Math.max(0, offset - pageSize))}
      >
        Назад
      </Button>
      <span className={styles.range}>{pageRange({ offset, pageSize, total })}</span>
      <Button
        size="small"
        aria-disabled={last || undefined}
        onClick={() => onChange(offset + pageSize)}
      >
        Дальше
      </Button>
    </nav>
  )
}
