import type { ReactNode } from 'react'
import { IconButton } from '../ui/Button'
import { DragHandle, SortableList, useSortableItem } from '../ui/SortableList'
import { moveItem } from '../ui/sortable'
import { useMoveButtons } from '../ui/use-move-buttons'
import styles from './Authoring.module.scss'

type Entry = {
  id: string
  label: string
  heading: ReactNode
  actions?: ReactNode
  children?: ReactNode
}
type Noun = 'юнит' | 'урок'

export function CourseTree({
  entries,
  noun,
  pending,
  onOrder,
}: {
  entries: readonly Entry[]
  noun: Noun
  pending?: boolean
  onOrder?: (ids: string[]) => void
}) {
  const move = (from: number, to: number) => {
    if (!onOrder || pending) return
    const ordered = moveItem(entries, from, to)
    if (ordered !== entries) onOrder(ordered.map(({ id }) => id))
  }
  return (
    <SortableList entries={entries} noun={noun} onMove={move}>
      <ol className={styles.list} aria-label={noun === 'юнит' ? 'Юниты курса' : 'Уроки юнита'}>
        {entries.map((entry, index) => (
          <TreeRow
            key={entry.id}
            entry={entry}
            noun={noun}
            index={index}
            count={entries.length}
            sortable={Boolean(onOrder)}
            pending={pending}
            move={move}
          />
        ))}
      </ol>
    </SortableList>
  )
}

function TreeRow({
  entry,
  noun,
  index,
  count,
  sortable,
  pending,
  move,
}: {
  entry: Entry
  noun: Noun
  index: number
  count: number
  sortable: boolean
  pending?: boolean
  move: (from: number, to: number) => void
}) {
  const item = useSortableItem(entry.id)
  const arrows = useMoveButtons(index, count, move)
  const canMove = sortable && count > 1
  return (
    <li ref={item.ref} style={item.style} className={styles.treeItem} data-dragging={item.dragging}>
      <span>
        {canMove && (
          <DragHandle handle={item.handle} label={`Перетащить ${noun} «${entry.label}»`} />
        )}
      </span>
      <div className={styles.itemBody}>
        <div className={styles.itemHeading}>
          <div className={styles.itemTitle}>{entry.heading}</div>
          <div className={styles.toolbar}>
            {canMove && (
              <>
                <IconButton
                  label={`Поднять ${noun} «${entry.label}»`}
                  icon="arrow-up"
                  size="small"
                  aria-disabled={pending}
                  {...arrows.up}
                />
                <IconButton
                  label={`Опустить ${noun} «${entry.label}»`}
                  icon="arrow-down"
                  size="small"
                  aria-disabled={pending}
                  {...arrows.down}
                />
              </>
            )}
            {entry.actions}
          </div>
        </div>
        {entry.children}
      </div>
    </li>
  )
}
