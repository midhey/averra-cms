import type { ReactNode } from 'react'
import { useItemKeys } from '../forms/item-keys'
import { IconButton } from '../ui/Button'
import { InlineAlert } from '../ui/InlineAlert'
import { DragHandle, SortableList, useSortableItem } from '../ui/SortableList'
import { moveItem } from '../ui/sortable'
import { useMoveButtons } from '../ui/use-move-buttons'
import styles from './ReferenceScreen.module.scss'

export function ReferenceItems<T>({
  label,
  items,
  min = 0,
  error,
  name,
  onChange,
  renderItem,
  footer,
}: {
  label: string
  items: T[]
  min?: number
  error?: string | undefined
  name: (item: T, index: number) => string
  onChange: (items: T[]) => void
  renderItem: (item: T, index: number, change: (item: T) => void, controls: ReactNode) => ReactNode
  footer: ReactNode
}) {
  const { keys, move, remove } = useItemKeys(items.length)
  const entries = items.map((item, index) => ({
    id: keys[index] ?? String(index),
    label: name(item, index),
    item,
  }))
  const reorder = (from: number, to: number) => {
    move(from, to)
    onChange([...moveItem(items, from, to)])
  }
  return (
    <fieldset className={styles.group}>
      <legend>{label}</legend>
      {entries.length > 0 && (
        <SortableList entries={entries} noun="пункт" onMove={reorder}>
          <ol className={styles.items}>
            {entries.map(({ id, label, item }, index) => (
              <ReferenceItem
                key={id}
                id={id}
                label={label}
                index={index}
                count={items.length}
                reorder={reorder}
                remove={
                  items.length > min
                    ? () => {
                        remove(index)
                        onChange(items.toSpliced(index, 1))
                      }
                    : undefined
                }
              >
                {(controls) =>
                  renderItem(item, index, (next) => onChange(items.with(index, next)), controls)
                }
              </ReferenceItem>
            ))}
          </ol>
        </SortableList>
      )}
      {error && <InlineAlert tone="danger">{error}</InlineAlert>}
      {footer}
    </fieldset>
  )
}

function ReferenceItem({
  id,
  label,
  index,
  count,
  reorder,
  remove,
  children,
}: {
  id: string
  label: string
  index: number
  count: number
  reorder: (from: number, to: number) => void
  remove: (() => void) | undefined
  children: (controls: ReactNode) => ReactNode
}) {
  const sortable = useSortableItem(id)
  const { up, down } = useMoveButtons(index, count, reorder)
  const controls = (count > 1 || remove) && (
    <div className={styles.itemActions}>
      {count > 1 && (
        <>
          <DragHandle handle={sortable.handle} label={`Перетащить «${label}»`} />
          <IconButton label={`Поднять «${label}»`} icon="arrow-up" size="small" {...up} />
          <IconButton label={`Опустить «${label}»`} icon="arrow-down" size="small" {...down} />
        </>
      )}
      {remove && (
        <IconButton label={`Удалить «${label}»`} icon="trash" size="small" onClick={remove} />
      )}
    </div>
  )
  return (
    <li ref={sortable.ref} style={sortable.style} data-dragging={sortable.dragging}>
      {children(controls)}
    </li>
  )
}
