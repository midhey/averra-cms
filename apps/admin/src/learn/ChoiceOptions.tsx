import { type ReactNode, useId, useRef } from 'react'
import { useItemKeys } from '../forms/item-keys'
import { removeAt, replaceAt } from '../forms/list'
import { Button, IconButton } from '../ui/Button'
import { TextInput } from '../ui/Field'
import { focusAfterRemoval, neighbourTargets } from '../ui/focus-after-removal'
import { Icon } from '../ui/Icon'
import { DragHandle, SortableList, useSortableItem } from '../ui/SortableList'
import { moveItem } from '../ui/sortable'
import { LearnActions } from './LearnActions'
import styles from './LessonEditor.module.scss'

type Values = Record<string, unknown>

export function ChoiceOptions({
  value,
  errors,
  min = 0,
  max,
  reorderable,
  onChange,
}: {
  value: Values
  errors: Readonly<Record<string, string>>
  min?: number | undefined
  max: number
  reorderable?: boolean
  onChange: (value: Values) => void
}) {
  const options: string[] = Array.isArray(value.options)
    ? value.options.map((option) => (typeof option === 'string' ? option : ''))
    : []
  const { keys, move, remove } = useItemKeys(options.length)
  const id = useId()
  const addButton = useRef<HTMLButtonElement>(null)
  const canRemove = options.length > min
  const canAdd = options.length < max
  const error = errors.answer ?? errors.options
  const entries = keys.map((id, index) => ({
    id,
    label: options[index]?.trim() || `Вариант ${index + 1}`,
  }))

  function reorder(from: number, to: number) {
    const next = moveItem(entries, from, to)
    if (next === entries) return
    // Вместе с вариантами переносим отметку по ключу строки, иначе ответ сменится.
    const correctId = typeof value.answer === 'number' ? keys[value.answer] : undefined
    move(from, to)
    onChange({
      ...value,
      options: moveItem(options, from, to),
      answer: correctId ? next.findIndex((item) => item.id === correctId) : value.answer,
    })
  }

  function removeOption(index: number, button: HTMLElement) {
    // Кнопка уходит вместе с вариантом: фокус — на «Удалить» соседнего варианта или на «Добавить»
    const item = button.closest(reorderable ? 'li' : `.${styles.choiceOption}`)
    const targets = [...neighbourTargets(item, '[data-remove-option]'), addButton.current]
    focusAfterRemoval(targets)
    remove(index)
    const answer =
      typeof value.answer === 'number' && value.answer > index
        ? value.answer - 1
        : value.answer === index
          ? undefined
          : value.answer
    onChange({ ...value, options: removeAt(options, index), answer })
  }

  const rows = entries.map(({ id: key }, index) => {
    const checked = value.answer === index
    const row = (
      <div className={styles.choiceOption} key={key} data-correct={checked}>
        <label className={styles.choiceRadio}>
          <input
            type="radio"
            className={styles.choiceRadioInput}
            name={id}
            checked={checked}
            aria-invalid={errors.answer ? true : undefined}
            onChange={() => onChange({ ...value, answer: index })}
          />
          <span className="visually-hidden">Правильный вариант {index + 1}</span>
        </label>
        <TextInput
          hideLabel
          label={`Вариант ${index + 1}`}
          value={options[index] ?? ''}
          error={errors[`options.${index}`]}
          onChange={(event) =>
            onChange({ ...value, options: replaceAt(options, index, event.target.value) })
          }
        />
        {checked && <Icon name="check" />}
        <IconButton
          label={`Удалить вариант ${index + 1}`}
          icon="trash"
          size="small"
          data-remove-option=""
          aria-disabled={canRemove ? undefined : true}
          onClick={(event) => {
            if (canRemove) removeOption(index, event.currentTarget)
          }}
        />
      </div>
    )
    return reorderable ? (
      <SortableChoice key={key} id={key} index={index} count={entries.length} onMove={reorder}>
        {row}
      </SortableChoice>
    ) : (
      row
    )
  })

  return (
    <fieldset className={styles.fieldArray} aria-describedby={error ? id : undefined}>
      <legend>
        {reorderable ? 'Варианты — отметьте верный' : 'Варианты · отметьте правильный'}
      </legend>
      {reorderable ? (
        <SortableList entries={entries} noun="пункт" onMove={reorder}>
          <ol className={styles.sortableChoices}>{rows}</ol>
        </SortableList>
      ) : (
        rows
      )}
      {error && (
        <p id={id} className={styles.fieldError}>
          {error}
        </p>
      )}
      {/* На пределе — aria-disabled: кнопка, нажатая последней, остаётся в фокусе */}
      <Button
        ref={addButton}
        size="small"
        variant="quiet"
        icon="plus"
        aria-disabled={canAdd ? undefined : true}
        title={canAdd ? undefined : `Больше ${max} вариантов не добавить`}
        onClick={() => {
          if (canAdd) onChange({ ...value, options: [...options, ''] })
        }}
      >
        {reorderable ? 'Добавить вариант' : 'Вариант'}
      </Button>
    </fieldset>
  )
}

function SortableChoice({
  id,
  index,
  count,
  onMove,
  children,
}: {
  id: string
  index: number
  count: number
  onMove: (from: number, to: number) => void
  children: ReactNode
}) {
  const item = useSortableItem(id)
  return (
    <li className={styles.sortableChoice} ref={item.ref} style={item.style}>
      <DragHandle handle={item.handle} label={`Перетащить вариант ${index + 1}`} />
      {children}
      <LearnActions
        label={`Переместить вариант ${index + 1}`}
        actions={[
          { label: 'Выше', disabled: index === 0, run: () => onMove(index, index - 1) },
          { label: 'Ниже', disabled: index === count - 1, run: () => onMove(index, index + 1) },
        ]}
      />
    </li>
  )
}
