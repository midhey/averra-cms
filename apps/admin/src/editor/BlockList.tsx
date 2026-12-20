import { PAGE_MAX_BLOCKS } from '@averra/schema'
import { type ReactNode, type RefObject, useId, useMemo, useRef } from 'react'
import { AddItemButton } from '../ui/AddItemButton'
import { useConfirm } from '../ui/Confirm'
import { ItemActions } from '../ui/ItemActions'
import { DragHandle, SortableList, useSortableItem } from '../ui/SortableList'
import { StatusPill } from '../ui/StatusPill'
import styles from './BlockList.module.scss'
import { blockHint, blockName } from './block-hint'
import { entryTitle } from './catalog'
import type { EditorBlock } from './draft'

type BlockListProps = {
  blocks: readonly EditorBlock[]
  selectedId: string | null
  invalidIds: ReadonlySet<string>
  onSelect: (id: string) => void
  /** Перестановка и стрелками, и перетаскиванием: блок с места from встаёт на место to */
  onMove: (from: number, to: number) => void
  onRemove: (id: string) => void
  /** «Добавить блок»: окно с каталогом открывает редактор */
  onAdd: () => void
  /**
   * Стрелки и удаление у каждого блока, а не только у выбранного. На узком экране выбор блока
   * уводит на вкладку «Поля», и до действий выбранного пришлось бы возвращаться
   */
  actionsOnEvery?: boolean
  /** Под списком: на узком экране — кнопка «SEO страницы» (в полосе для неё нет места) */
  footer?: ReactNode
  /** Название блока по типу: из каталога со своими блоками сайта */
  titleOf?: (type: string) => string
  hintOf?: (block: EditorBlock) => string
  lesson?: boolean
}

/**
 * Блоки страницы по порядку: ручка, тип и подсказка содержимого. Выбранный блок — в рамке,
 * со стрелками и удалением (на узком экране они у каждого блока), его поля справа
 */
export function BlockList(props: BlockListProps) {
  const {
    blocks,
    selectedId,
    invalidIds,
    onSelect,
    onMove,
    onRemove,
    onAdd,
    actionsOnEvery,
    footer,
    titleOf = entryTitle,
    hintOf = blockHint,
    lesson = false,
  } = props
  const headingId = useId()
  const addButton = useRef<HTMLButtonElement>(null)
  const full = !lesson && blocks.length >= PAGE_MAX_BLOCKS
  const entries = useMemo(
    () => blocks.map((block) => ({ id: block.id, label: blockName(block) })),
    [blocks],
  )

  return (
    <nav className={styles.panel} aria-label={lesson ? 'Блоки урока' : 'Блоки страницы'}>
      <div className={styles.header}>
        <h2 id={headingId} className={styles.heading}>
          Блоки
        </h2>
        <span className={styles.count}>
          {blocks.length}
          {!lesson && ` из ${PAGE_MAX_BLOCKS}`}
        </span>
      </div>
      {blocks.length === 0 && (
        <p className={styles.empty}>
          {lesson
            ? 'В уроке пока нет блоков.'
            : 'На странице пока нет блоков. Начните с первого экрана.'}
        </p>
      )}
      <SortableList entries={entries} noun="блок" onMove={onMove}>
        <ol className={styles.list} aria-labelledby={headingId}>
          {blocks.map((block, index) => (
            <BlockItem
              key={block.id}
              block={block}
              index={index}
              count={blocks.length}
              selected={block.id === selectedId}
              withActions={actionsOnEvery === true || block.id === selectedId}
              invalid={invalidIds.has(block.id)}
              title={titleOf(block.type)}
              hint={hintOf(block)}
              lesson={lesson}
              onSelect={onSelect}
              onMove={onMove}
              onRemove={onRemove}
              fallbackFocus={addButton}
            />
          ))}
        </ol>
      </SortableList>
      <AddItemButton
        ref={addButton}
        block
        className={styles.add}
        limit={
          full ? `На странице уже ${PAGE_MAX_BLOCKS} блоков — больше не поместится.` : undefined
        }
        onAdd={onAdd}
      >
        Добавить блок
      </AddItemButton>
      {footer}
    </nav>
  )
}

type BlockItemProps = {
  block: EditorBlock
  index: number
  count: number
  selected: boolean
  /** Показать стрелки и удаление */
  withActions: boolean
  invalid: boolean
  /** Название типа блока */
  title: string
  hint: string
  lesson: boolean
  onSelect: (id: string) => void
  onMove: (from: number, to: number) => void
  onRemove: (id: string) => void
  /** Куда фокус, если удалили последний блок: «Добавить блок» */
  fallbackFocus: RefObject<HTMLButtonElement | null>
}

function BlockItem(props: BlockItemProps) {
  const {
    block,
    index,
    count,
    selected,
    withActions,
    invalid,
    title,
    hint,
    lesson,
    fallbackFocus,
    ...actions
  } = props
  const sortable = useSortableItem(block.id)
  const name = blockName(block)
  const confirm = useConfirm()

  return (
    <li
      ref={sortable.ref}
      style={sortable.style}
      className={styles.item}
      data-selected={selected}
      data-dragging={sortable.dragging}
    >
      <DragHandle handle={sortable.handle} label={`Перетащить блок «${name}»`} />
      <button
        type="button"
        className={styles.select}
        aria-current={selected ? 'true' : undefined}
        onClick={() => actions.onSelect(block.id)}
      >
        <span className={styles.type}>
          {title}
          {block.hidden && <StatusPill tone="neutral">Скрыт на сайте</StatusPill>}
          {invalid && <StatusPill tone="danger">Ошибка</StatusPill>}
        </span>
        <span className={styles.hint}>{hint}</span>
      </button>
      {/* Стрелки и удаление — у выбранного блока: список остаётся чистым, как в концепте,
          а лишних остановок Tab у каждого блока нет. Переставить любой блок можно и ручкой.
          На узком экране — у каждого (withActions) */}
      {withActions && (
        <ItemActions
          noun="блок"
          name={name}
          index={index}
          count={count}
          onMove={actions.onMove}
          className={styles.actions}
          // Корзина есть только у выбранного блока: фокус — на соседний блок (его кнопку выбора),
          // а в пустом списке — на «Добавить блок»
          focus={{ neighbour: `.${styles.select}`, fallback: () => fallbackFocus.current }}
          onRemove={async () => {
            const yes = await confirm({
              title: `Удалить блок «${name}»?`,
              description: lesson
                ? 'В кабинете ученика блок пропадёт после публикации урока.'
                : 'На сайте он пропадёт после публикации.',
              confirmLabel: 'Удалить блок',
              cancelLabel: 'Оставить',
            })
            if (yes) actions.onRemove(block.id)
            return yes
          }}
        />
      )}
    </li>
  )
}
