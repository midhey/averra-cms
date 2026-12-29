import { type ReactNode, type RefObject, useId, useMemo, useRef } from 'react'
import { AddItemButton } from '../ui/AddItemButton'
import { ItemActions } from '../ui/ItemActions'
import { DragHandle, SortableList, useSortableItem } from '../ui/SortableList'
import { moveItem, type SortableNoun } from '../ui/sortable'
import { useItemKeys } from './item-keys'
import { removeAt } from './list'
import styles from './SchemaForm.module.scss'

type CardListProps<Item> = {
  label: string
  items: readonly Item[]
  /** Имя пункта для шапки карточки, диктора и подписей кнопок */
  nameOf: (item: Item, index: number) => string
  /** Как называется пункт в подписях кнопок */
  noun?: SortableNoun | undefined
  error?: string | undefined
  /** Меньше пунктов быть не может */
  fixed?: boolean | undefined
  /** Что добавит кнопка под списком */
  newItem: () => Item
  addLabel: string
  /** Почему больше не добавить */
  limit?: string | undefined
  onChange: (items: Item[]) => void
  children: (item: Item, index: number) => ReactNode
}

/**
 * Список карточек, которые переставляют, удаляют и добавляют: пункты блока в SchemaForm и поля записи
 * в шаблоне. Поля самой карточки рисует тот, кто зовёт
 */
export function CardList<Item>({
  label,
  items,
  nameOf,
  noun = 'пункт',
  error,
  fixed = false,
  newItem,
  addLabel,
  limit,
  onChange,
  children,
}: CardListProps<Item>) {
  const itemKeys = useItemKeys(items.length)
  const { keys } = itemKeys
  const entries = useMemo(
    () => items.map((item, index) => ({ id: keys[index] ?? '', label: nameOf(item, index) })),
    [keys, items, nameOf],
  )
  const errorId = useId()
  const addButton = useRef<HTMLButtonElement>(null)
  const move = (from: number, to: number) => {
    itemKeys.move(from, to)
    onChange([...moveItem(items, from, to)])
  }

  return (
    <fieldset className={styles.group} aria-describedby={error ? errorId : undefined}>
      <legend className={styles.legend}>{label}</legend>
      <SortableList entries={entries} noun={noun} onMove={move}>
        <ol className={styles.items}>
          {items.map((item, index) => (
            <CardItem
              key={keys[index]}
              id={keys[index] ?? String(index)}
              name={entries[index]?.label ?? `№ ${index + 1}`}
              noun={noun}
              index={index}
              count={items.length}
              fixed={fixed}
              addButton={addButton}
              onMove={move}
              onRemove={() => {
                itemKeys.remove(index)
                onChange(removeAt(items, index))
              }}
            >
              {children(item, index)}
            </CardItem>
          ))}
        </ol>
      </SortableList>
      {error && (
        <p id={errorId} className={styles.error}>
          {error}
        </p>
      )}
      <AddItemButton
        ref={addButton}
        size="small"
        className={styles.add}
        limit={limit}
        onAdd={() => onChange([...items, newItem()])}
      >
        {addLabel}
      </AddItemButton>
    </fieldset>
  )
}

type CardItemProps = {
  id: string
  name: string
  noun: SortableNoun
  index: number
  count: number
  fixed: boolean
  /** Кнопка под списком: фокус после удаления, когда соседей не осталось */
  addButton: RefObject<HTMLButtonElement | null>
  onMove: (from: number, to: number) => void
  onRemove: () => void
  children: ReactNode
}

/** Карточка пункта: шапка с ручкой, номером и именем, стрелками и удалением, ниже поля */
function CardItem(props: CardItemProps) {
  const { id, name, noun, index, count, fixed, addButton, onMove, onRemove, children } = props
  const sortable = useSortableItem(id)
  return (
    <li
      ref={sortable.ref}
      style={sortable.style}
      className={styles.item}
      data-dragging={sortable.dragging}
    >
      <div className={styles.itemBar}>
        <DragHandle handle={sortable.handle} label={`Перетащить ${noun} «${name}»`} />
        <span className={styles.itemName}>
          <span className={styles.itemNumber}>№ {index + 1}</span>
          {name !== `№ ${index + 1}` && <span className={styles.itemTitle}>{name}</span>}
        </span>
        <ItemActions
          noun={noun}
          name={name}
          index={index}
          count={count}
          onMove={onMove}
          scope="schema-item"
          focus={{ fallback: () => addButton.current }}
          removeUnavailable={fixed ? 'меньше пунктов быть не может' : undefined}
          onRemove={() => {
            onRemove()
            return true
          }}
        />
      </div>
      <div className={styles.itemFields}>{children}</div>
    </li>
  )
}
