import { catalogEntry, entryTitle } from '../editor/catalog'
import type { EditorBlock } from '../editor/draft'
import type { ApiIssue } from '../errors'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { DragHandle, SortableList, useSortableItem } from '../ui/SortableList'
import { counted } from './course-outline'
import styles from './LessonEditor.module.scss'
import { isLessonExercise, lessonCatalog } from './lesson-catalog'

export const lessonBlockTitle = (type: string) => entryTitle(type, lessonCatalog)

function hintOf({ props, type }: EditorBlock) {
  if (
    ['examples', 'vocabulary', 'phrases', 'summary', 'sources'].includes(type) &&
    Array.isArray(props.items)
  )
    return String(props.items.length)
  const start = [
    props.prompt,
    props.phrase,
    props.audio,
    props.title,
    props.text,
    props.passage,
  ].find((value) => typeof value === 'string' && value.trim())
  return typeof start === 'string' ? start.trim().split('\n')[0]?.slice(0, 100) : undefined
}

export function LessonOutline({
  blocks,
  selected,
  problems,
  disabled,
  onSelect,
  onMove,
  onAdd,
}: {
  blocks: readonly EditorBlock[]
  selected?: string | undefined
  problems: ReadonlyMap<string, ApiIssue>
  disabled: boolean
  onSelect: (id: string) => void
  onMove: (from: number, to: number) => void
  onAdd: () => void
}) {
  const exercises = blocks.filter(({ type }) => isLessonExercise(type))
  const types = new Set(exercises.map(({ type }) => type)).size
  const entries = blocks.map(({ type, id }, index) => ({
    id,
    label: `${index + 1} · ${catalogEntry(type, lessonCatalog).title}`,
  }))
  let exerciseNumber = 0
  return (
    <nav className={styles.outline} aria-label="Состав урока">
      <h2>Состав урока</h2>
      <SortableList noun="блок" entries={entries} onMove={onMove}>
        <ol className={styles.blockList}>
          {blocks.map((block, index) => {
            const isExercise = isLessonExercise(block.type)
            const number = isExercise ? ++exerciseNumber : undefined
            const previous = blocks[index - 1]
            const heading =
              !previous || isLessonExercise(previous.type) !== isExercise
                ? isExercise
                  ? `Упражнения · ${exercises.length} · ${counted(types, ['тип', 'типа', 'типов'])}`
                  : 'Объяснение'
                : undefined
            return (
              <BlockRow
                key={block.id}
                block={block}
                number={number}
                heading={heading}
                selected={selected === block.id}
                problem={problems.get(block.id)}
                sortable={blocks.length > 1}
                onSelect={() => onSelect(block.id)}
              />
            )
          })}
        </ol>
      </SortableList>
      {blocks.length === 0 && (
        <p className={styles.muted}>Добавьте объяснение или первое упражнение.</p>
      )}
      <Button size="small" icon="plus" disabled={disabled} onClick={onAdd}>
        Добавить блок или упражнение
      </Button>
    </nav>
  )
}

function BlockRow({
  block,
  number,
  heading,
  selected,
  problem,
  sortable,
  onSelect,
}: {
  block: EditorBlock
  number?: number | undefined
  heading?: string | undefined
  selected: boolean
  problem?: ApiIssue | undefined
  sortable: boolean
  onSelect: () => void
}) {
  const item = useSortableItem(block.id)
  const title = lessonBlockTitle(block.type)
  const hint = hintOf(block)
  const field = problem?.path.split('.').at(-1)
  const problemLabel =
    field === 'prompt'
      ? 'Пустое задание'
      : field === 'answer' || field === 'answers'
        ? 'Нужен ответ'
        : 'Ошибка'
  return (
    <li ref={item.ref} style={item.style} data-dragging={item.dragging}>
      {heading && <h3 className={styles.groupTitle}>{heading}</h3>}
      <div className={styles.blockRow} data-selected={selected}>
        {sortable && <DragHandle handle={item.handle} label={`Перетащить блок «${title}»`} />}
        <Button
          size="small"
          variant="ghost"
          className={styles.blockPick}
          aria-current={selected ? 'true' : undefined}
          onClick={onSelect}
        >
          {number !== undefined && <span className={styles.muted}>{number}</span>}
          <span className={styles.blockLabel} title={hint ? `${title} · ${hint}` : title}>
            {title}
            {hint && ` · ${hint}`}
          </span>
          {problem && (
            <span className={styles.problem} title={problem.message}>
              <Icon name="warning" size={14} />
              <span>{problemLabel}</span>
              <span className="visually-hidden">. {problem.message}</span>
            </span>
          )}
        </Button>
      </div>
    </li>
  )
}
