import { type ReactNode, useId } from 'react'
import { useItemKeys } from '../forms/item-keys'
import { removeAt, replaceAt } from '../forms/list'
import { InlineAlert } from '../ui/InlineAlert'
import { ItemActions } from '../ui/ItemActions'
import { DragHandle, SortableList, useSortableItem } from '../ui/SortableList'
import { moveItem } from '../ui/sortable'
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
  // Метка списка: списки бывают вложенными (примеры внутри раздела), соседа ищем только в своём
  const listId = useId()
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
                listId={listId}
                remove={
                  items.length > min
                    ? () => {
                        remove(index)
                        onChange(removeAt(items, index))
                      }
                    : undefined
                }
              >
                {(controls) =>
                  renderItem(
                    item,
                    index,
                    (next) => onChange(replaceAt(items, index, next)),
                    controls,
                  )
                }
              </ReferenceItem>
            ))}
          </ol>
        </SortableList>
      )}
      {error && <InlineAlert tone="danger">{error}</InlineAlert>}
      <div className={styles.groupFooter} data-reference-footer={listId}>
        {footer}
      </div>
    </fieldset>
  )
}

function ReferenceItem({
  id,
  label,
  index,
  count,
  reorder,
  listId,
  remove,
  children,
}: {
  id: string
  label: string
  index: number
  count: number
  reorder: (from: number, to: number) => void
  listId: string
  remove: (() => void) | undefined
  children: (controls: ReactNode) => ReactNode
}) {
  const sortable = useSortableItem(id)
  // Кнопка уходит вместе с пунктом: фокус — на «Удалить» соседа, иначе на «Добавить…» под
  // списком: выбор (связанные темы; фокус держит сам select, а не его подпись поверх) или кнопка
  const footerControl = () =>
    ['select', 'button']
      .map((tag) =>
        document.querySelector<HTMLElement>(
          `[data-reference-footer="${listId}"] ${tag}:not(:disabled)`,
        ),
      )
      .find(Boolean)
  const controls = (count > 1 || remove) && (
    <ItemActions
      name={label}
      index={index}
      count={count}
      onMove={reorder}
      scope={listId}
      // Списки бывают вложенными (примеры внутри раздела): пункт — по своей метке списка
      focus={{ item: `[data-reference-item="${listId}"]`, fallback: footerControl }}
      leading={count > 1 && <DragHandle handle={sortable.handle} label={`Перетащить «${label}»`} />}
      className={styles.itemActions}
      onRemove={
        remove &&
        (() => {
          remove()
          return true
        })
      }
    />
  )
  return (
    <li
      ref={sortable.ref}
      style={sortable.style}
      data-dragging={sortable.dragging}
      data-reference-item={listId}
    >
      {children(controls)}
    </li>
  )
}
