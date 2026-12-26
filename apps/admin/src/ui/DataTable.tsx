import { type CSSProperties, type Key, type ReactNode, useEffect, useRef, useState } from 'react'
import { IconButton } from './Button'
import { cx } from './cx'
import styles from './DataTable.module.scss'
import { DragHandle, SortableList, useSortableItem } from './SortableList'
import type { SortableNoun } from './sortable'

export type Column<Row> = {
  key: string
  header: ReactNode
  cell: (row: Row) => ReactNode
  /** Моноширинный шрифт: адреса, версии, id */
  mono?: boolean
  /** Приглушённый текст: даты, второстепенное */
  muted?: boolean
  align?: 'start' | 'end'
  /**
   * Перенос текста в ячейках. По умолчанию слово не рвётся. anywhere — для длинных строк без
   * пробелов (заголовок, адрес страницы), чтобы они не растягивали таблицу; nowrap — для почты,
   * роли, дат и кнопок, которые нельзя разрывать
   */
  wrap?: 'anywhere' | 'nowrap'
  /** Ширина колонки (%, rem) — для таблицы с fixed: остаток делят колонки без ширины */
  width?: string
  /**
   * Наименьшая ширина колонки (rem): с wrap anywhere длинная почта сжимается, а обычная не рвётся
   * на буквы. Задаётся заголовку, ячейки следуют за ним
   */
  minWidth?: string
  /**
   * Колонка прижата к правому краю рамки и не уезжает при прокрутке вбок: действия строки
   * («Отозвать», «Удалить») всегда на виду. Годится последней колонке
   */
  pinned?: boolean
  /**
   * Подпись значения в карточке на телефоне. По умолчанию — заголовок, если он строка; у
   * колонки без подписи (действия) значение стоит без неё
   */
  label?: string
  /**
   * Место значения в карточке на телефоне. По умолчанию — «подпись: значение». line — своей строкой
   * без подписи (адрес страницы), plain — без подписи в общей строке (плашка состояния), hidden —
   * на телефоне не показывается (дата, без которой строка читается быстрее)
   */
  card?: 'line' | 'plain' | 'hidden'
}

/** Дерево в первой колонке: отступ по уровню строки и кнопка «свернуть» у строк с вложенными */
export type TableTree<Row> = {
  /** Уровень строки, с нуля. Отступ — 28 px на уровень, у карточки на телефоне — 20 px */
  depth: (row: Row) => number
  /**
   * Кнопка сворачивания перед названием. Строки прячет экран: таблица получает уже видимые. Без
   * кнопки место под неё остаётся, и названия одного уровня стоят друг под другом
   */
  toggle?:
    | ((row: Row) => { expanded: boolean; label: string; onToggle: () => void } | undefined)
    | undefined
  /** Сворачивать нечего ни в одной строке: места под кнопку нет, названия — под заголовком колонки */
  flat?: boolean
}

/** Строки переставляют: слева колонка с ручкой, порядок меняется мышью, пальцем и с клавиатуры */
export type TableOrder<Row> = {
  noun: SortableNoun
  /** Имя строки: подпись ручки и объявления диктора */
  name: (row: Row) => string
  /** Подпись ручки. По умолчанию — «Переместить «имя»» */
  handleLabel?: ((row: Row) => string) | undefined
  onMove: (from: number, to: number) => void
  /** Ширина колонки с ручкой */
  width?: string | undefined
  /** Строка, которую не двигают («Название» у типа записей). Такие стоят первыми */
  fixed?: ((row: Row) => boolean) | undefined
  /** Сейчас порядок не меняют (идёт поиск): ручек нет, а колонка на месте — таблица не прыгает */
  paused?: boolean | undefined
}

/**
 * Есть ли справа ещё не показанные колонки. Нужно прижатой колонке действий: её тень (CSS не
 * знает, прокручивается ли область) рисуется, только когда под ней что-то спрятано
 */
function useMoreAtEnd(shown: boolean) {
  const ref = useRef<HTMLDivElement>(null)
  const [more, setMore] = useState(false)
  useEffect(() => {
    // Область появляется не сразу: пока строк нет, вместо неё показан empty
    const el = ref.current
    if (!shown || !el) return
    const update = () => setMore(el.scrollLeft + el.clientWidth < el.scrollWidth - 1)
    update()
    el.addEventListener('scroll', update, { passive: true })
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(update)
    observer?.observe(el)
    if (el.firstElementChild) observer?.observe(el.firstElementChild)
    return () => {
      el.removeEventListener('scroll', update)
      observer?.disconnect()
    }
  }, [shown])
  return [ref, more] as const
}

/**
 * Явные роли таблицы. На телефоне у table, tbody, tr и td меняется display (строка — карточка), а
 * Safari с VoiceOver при display: block/flex теряет семантику таблицы: заголовки колонок и связь
 * ячеек с ними. Роль возвращает её. Подставляются распространением, а не атрибутом: для обычных
 * элементов линтер счёл бы роль лишней, а здесь она нужна именно из-за CSS
 */
const tableRoles = {
  table: { role: 'table' },
  rowgroup: { role: 'rowgroup' },
  row: { role: 'row' },
  columnheader: { role: 'columnheader' },
  rowheader: { role: 'rowheader' },
  cell: { role: 'cell' },
} as const

/** Подпись значения в карточке: свой label, иначе заголовок-строка */
const labelOf = <Row,>(column: Column<Row>) =>
  column.label ?? (typeof column.header === 'string' ? column.header : undefined)

type DataTableProps<Row> = {
  className?: string
  /** Что в таблице: подпись таблицы и области прокрутки для диктора */
  caption: string
  /** Показать подпись над таблицей; по умолчанию её видит только диктор (рядом есть заголовок) */
  showCaption?: boolean
  columns: ReadonlyArray<Column<Row>>
  rows: ReadonlyArray<Row>
  rowKey: (row: Row) => Key
  /** Текущая строка при открытой карточке записи */
  currentRowKey?: Key | undefined
  /** Что показать вместо пустой таблицы */
  empty?: ReactNode
  /** Ширина, уже которой таблица не сжимается, а прокручивается по горизонтали */
  minWidth?: string
  /**
   * fixed — колонки по заданным ширинам, а не по содержимому: длинная строка переносится внутри
   * своей колонки и не раздвигает таблицу шире рамки (очередь писем)
   */
  layout?: 'auto' | 'fixed'
  /** Плотная: меньше поля у ячеек — для таблиц с 5–6 колонками (приглашения) */
  compact?: boolean
  /** Строки — дерево: разделы и вложенные страницы. Поля ячеек у такой таблицы свои, 12 и 16 px */
  tree?: TableTree<Row> | undefined
  /** Строки можно переставлять. Поля ячеек — как у дерева: в строке кнопки-иконки */
  order?: TableOrder<Row> | undefined
}

/**
 * Таблица: колонки описываются данными, первая ячейка строки — её заголовок (th scope="row").
 * Шире 40rem прокручивается внутри своей рамки (край с продолжением подсвечен, действия
 * прижаты), а не всей страницей; область прокрутки (группа с подписью) в порядке Tab — её можно
 * листать стрелками. На телефоне строка — карточка: название, затем «подпись: значение» и действия
 */
export function DataTable<Row>({
  className,
  caption,
  showCaption = false,
  columns,
  rows,
  rowKey,
  currentRowKey,
  empty,
  minWidth = '40rem',
  layout = 'auto',
  compact = false,
  tree,
  order,
}: DataTableProps<Row>) {
  const [scrollerRef, more] = useMoreAtEnd(!(rows.length === 0 && empty))
  if (rows.length === 0 && empty) return <div className={cx(styles.frame, className)}>{empty}</div>
  const movable = order && !order.paused ? rows.filter((row) => !order.fixed?.(row)) : []
  const RowShell = order ? OrderedRow<Row> : PlainRow<Row>
  const table = (
    // Группа, а не region: таблица стоит в разделе экрана с тем же именем, и два ориентира
    // «Страницы» подряд диктору только мешали бы. Подпись нужна: область в порядке Tab
    // biome-ignore lint/a11y/useSemanticElements: fieldset — для полей формы, здесь область прокрутки таблицы
    <div
      role="group"
      className={cx(styles.frame, styles.scroller, className)}
      aria-label={caption}
      ref={scrollerRef}
      data-more={more || undefined}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: прокручиваемая область должна быть доступна с клавиатуры
      tabIndex={0}
    >
      <table
        {...tableRoles.table}
        className={cx(
          styles.table,
          layout === 'fixed' && styles.fixed,
          compact && styles.compact,
          (tree || order) && styles.rows,
          tree && styles.tree,
          order && styles.ordered,
        )}
        style={{ '--table-min-width': minWidth } as CSSProperties}
      >
        <caption className={showCaption ? styles.caption : 'visually-hidden'}>{caption}</caption>
        {columns.some((column) => column.width) && (
          <colgroup>
            {order && <col style={{ width: order.width ?? '5%' }} />}
            {columns.map((column) => (
              <col key={column.key} style={column.width ? { width: column.width } : undefined} />
            ))}
          </colgroup>
        )}
        <thead {...tableRoles.rowgroup}>
          <tr {...tableRoles.row}>
            {order && (
              <th scope="col" {...tableRoles.columnheader}>
                <span className="visually-hidden">Порядок</span>
              </th>
            )}
            {columns.map((column) => (
              <th
                key={column.key}
                scope="col"
                {...tableRoles.columnheader}
                className={cx(column.align === 'end' && styles.end, column.pinned && styles.pinned)}
                style={column.minWidth ? { minWidth: column.minWidth } : undefined}
              >
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody {...tableRoles.rowgroup}>
          {rows.map((row) => (
            <RowShell
              key={rowKey(row)}
              id={String(rowKey(row))}
              row={row}
              order={order}
              current={rowKey(row) === currentRowKey}
              style={tree && ({ '--tree-depth': tree.depth(row) } as CSSProperties)}
            >
              {columns.map((column, index) => {
                const className = cx(
                  column.mono && styles.mono,
                  column.muted && styles.muted,
                  column.align === 'end' && styles.end,
                  column.wrap === 'anywhere' && styles.wrapAnywhere,
                  column.wrap === 'nowrap' && styles.nowrap,
                  column.pinned && styles.pinned,
                )
                return index === 0 ? (
                  <th
                    key={column.key}
                    scope="row"
                    {...tableRoles.rowheader}
                    className={cx(styles.rowHeader, className)}
                  >
                    {tree ? (
                      <TreeCell toggle={tree.toggle?.(row)} flat={tree.flat}>
                        {column.cell(row)}
                      </TreeCell>
                    ) : (
                      column.cell(row)
                    )}
                  </th>
                ) : (
                  <td
                    key={column.key}
                    {...tableRoles.cell}
                    className={className}
                    data-label={column.card ? undefined : labelOf(column)}
                    data-card={column.card}
                  >
                    {column.cell(row)}
                  </td>
                )
              })}
            </RowShell>
          ))}
        </tbody>
      </table>
    </div>
  )
  if (!order) return table
  // Неподвижные строки стоят первыми: место в списке подвижных сдвинуто на их число
  const offset = rows.length - movable.length
  return (
    <SortableList
      entries={movable.map((row) => ({ id: String(rowKey(row)), label: order.name(row) }))}
      noun={order.noun}
      onMove={(from, to) => order.onMove(from + offset, to + offset)}
    >
      {table}
    </SortableList>
  )
}

type RowShellProps<Row> = {
  id: string
  row: Row
  order: TableOrder<Row> | undefined
  current: boolean
  style: CSSProperties | undefined
  children: ReactNode
}

function PlainRow<Row>({ current, style, children }: RowShellProps<Row>) {
  return (
    <tr data-current={current || undefined} style={style} {...tableRoles.row}>
      {children}
    </tr>
  )
}

/** Строка с ручкой. Неподвижной и на время поиска ручки нет, ячейка под неё остаётся */
function OrderedRow<Row>({ id, row, order, current, style, children }: RowShellProps<Row>) {
  const sortable = useSortableItem(id)
  const still = !order || order.paused || order.fixed?.(row)
  return (
    <tr
      ref={sortable.ref}
      data-current={current || undefined}
      data-dragging={sortable.dragging || undefined}
      style={{ ...style, ...sortable.style }}
      {...tableRoles.row}
    >
      <td {...tableRoles.cell} className={styles.handle} data-card="handle">
        {!still && (
          <DragHandle
            size="medium"
            handle={sortable.handle}
            label={order.handleLabel?.(row) ?? `Переместить «${order.name(row)}»`}
          />
        )}
      </td>
      {children}
    </tr>
  )
}

/** Первая ячейка дерева: отступ уровня, кнопка сворачивания (или её место) и название */
function TreeCell({
  toggle,
  flat = false,
  children,
}: {
  toggle: { expanded: boolean; label: string; onToggle: () => void } | undefined
  flat?: boolean | undefined
  children: ReactNode
}) {
  return (
    <span className={styles.treeCell}>
      {!flat && (
        <span className={styles.treeToggle}>
          {toggle && (
            <IconButton
              label={toggle.label}
              icon={toggle.expanded ? 'chevron-down' : 'chevron-right'}
              size="compact"
              aria-expanded={toggle.expanded}
              onClick={toggle.onToggle}
            />
          )}
        </span>
      )}
      <span className={styles.treeText}>{children}</span>
    </span>
  )
}
