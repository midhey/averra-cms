import { type LearnExerciseSet, learnExerciseCatalog } from '@averra/schema'
import { useId, useRef, useState } from 'react'
import { catalogEntry } from '../editor/catalog'
import type { EditorBlock } from '../editor/draft'
import { useItemKeys } from '../forms/item-keys'
import { removeAt, replaceAt } from '../forms/list'
import { SchemaForm } from '../forms/SchemaForm'
import { Button, IconButton } from '../ui/Button'
import { Select, TextInput } from '../ui/Field'
import { focusAfterRemoval, neighbourTargets } from '../ui/focus-after-removal'
import { LongTextField } from '../ui/LongTextField'
import { moveItem } from '../ui/sortable'
import { ChoiceOptions } from './ChoiceOptions'
import styles from './LessonEditor.module.scss'
import { availableLessonBlocks, isLessonExercise, lessonCatalog } from './lesson-catalog'

type Fields = Record<string, unknown>
type Errors = Readonly<Record<string, string>>
const text = (value: unknown) => (typeof value === 'string' ? value : '')
const array = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])

export function LessonBlockFields({
  block,
  sets,
  errors,
  onChange,
  onType,
}: {
  block: EditorBlock
  sets: readonly LearnExerciseSet[]
  errors: Errors
  onChange: (value: Fields) => void
  onType: (type: string) => void
}) {
  const { type, props } = block
  const { schema, title } = catalogEntry(type, lessonCatalog)
  const change = (key: string, value: unknown) => onChange({ ...props, [key]: value })
  const exercise = isLessonExercise(type)
  const options = type === 'choice' || type === 'listen'
  const special = new Set(exercise ? ['prompt', 'translation', 'explanation'] : [])
  if (options) {
    special.add('options')
    special.add('answer')
  }
  if (type === 'match') special.add('pairs')
  if (type === 'order') special.add('answer')
  if (type === 'reading') special.add('questions')
  const rest = {
    ...schema,
    properties: Object.fromEntries(
      Object.entries(schema.properties ?? {}).filter(([key]) => !special.has(key)),
    ),
  }

  return (
    <>
      {exercise && (
        <Select
          label="Тип упражнения"
          value={type}
          error={errors.type}
          onChange={(event) => onType(event.target.value)}
        >
          {availableLessonBlocks(sets)
            .filter((entry) => isLessonExercise(entry.type))
            .map((entry) => (
              <option key={entry.type} value={entry.type}>
                {entry.title}
              </option>
            ))}
          {!sets.includes(learnExerciseCatalog[type].set) && <option value={type}>{title}</option>}
        </Select>
      )}
      {exercise && schema.properties?.prompt && (
        <LongTextField
          label="Задание"
          hint={
            type === 'choice' || type === 'gap'
              ? 'Три подчёркивания ___ обозначают место для ответа.'
              : undefined
          }
          error={errors.prompt}
          value={text(props.prompt)}
          onChange={(value) => change('prompt', value)}
        />
      )}
      {exercise && (
        <TextInput
          label="Перевод"
          value={text(props.translation)}
          error={errors.translation}
          onChange={(event) => change('translation', event.target.value || undefined)}
        />
      )}
      {options && (
        <ChoiceOptions
          value={props}
          errors={errors}
          max={schema.properties?.options?.maxItems ?? 5}
          onChange={onChange}
        />
      )}
      {type === 'match' && (
        <MatchPairs
          value={props.pairs}
          errors={errors}
          max={schema.properties?.pairs?.maxItems ?? 6}
          onChange={(pairs) => change('pairs', pairs)}
        />
      )}
      {type === 'order' && (
        <WordOrderField
          value={text(props.answer)}
          error={errors.answer}
          onChange={(answer) => change('answer', answer)}
        />
      )}
      <SchemaForm schema={rest} value={props} errors={errors} onChange={onChange} />
      {type === 'reading' && (
        <ReadingQuestions
          value={props.questions}
          errors={errors}
          max={schema.properties?.questions?.maxItems ?? 5}
          optionMax={schema.properties?.questions?.items?.properties?.options?.maxItems ?? 4}
          onChange={(questions) => change('questions', questions)}
        />
      )}
      {exercise && (
        <LongTextField
          label="Пояснение после ответа"
          value={text(props.explanation)}
          error={errors.explanation}
          onChange={(value) => change('explanation', value || undefined)}
        />
      )}
    </>
  )
}

function WordOrderField({
  value,
  error,
  onChange,
}: {
  value: string
  error?: string | undefined
  onChange: (value: string) => void
}) {
  const sentence = value.trim()
  const words = sentence ? sentence.split(/\s+/) : []
  const { keys, move } = useItemKeys(words.length)
  const [selected, setSelected] = useState<number>()

  function reorder(from: number, to: number) {
    const ordered = moveItem(words, from, to)
    if (ordered === words) return
    move(from, to)
    setSelected(to)
    onChange(ordered.join(' '))
  }

  return (
    <fieldset className={styles.fieldArray}>
      <legend>Порядок слов</legend>
      <TextInput
        label="Правильное предложение"
        hint="Слова разделяются пробелами. Чтобы переставить слово, выделите его и нажмите стрелку."
        error={error}
        value={value}
        onChange={(event) => {
          setSelected(undefined)
          onChange(event.target.value)
        }}
      />
      {words.length > 1 && (
        <div className={styles.wordOrder}>
          <ol className={styles.words} aria-label="Слова в порядке ответа">
            {words.map((word, index) => (
              <li key={keys[index]}>
                <Button
                  size="small"
                  wrap
                  variant={selected === index ? 'primary' : 'secondary'}
                  aria-pressed={selected === index}
                  onClick={() => setSelected(index)}
                  onKeyDown={(event) => {
                    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
                    event.preventDefault()
                    reorder(index, index + (event.key === 'ArrowLeft' ? -1 : 1))
                  }}
                >
                  {word}
                </Button>
              </li>
            ))}
          </ol>
          {/* На краю — aria-disabled, а не disabled: слово сдвинули к краю, кнопка осталась в
              фокусе, иначе фокус упал бы на body */}
          {selected !== undefined && (
            <span className={styles.wordControls}>
              <IconButton
                label="Сдвинуть слово влево"
                icon="chevron-left"
                size="small"
                aria-disabled={selected === 0 || undefined}
                onClick={() => reorder(selected, selected - 1)}
              />
              <IconButton
                label="Сдвинуть слово вправо"
                icon="chevron-right"
                size="small"
                aria-disabled={selected === words.length - 1 || undefined}
                onClick={() => reorder(selected, selected + 1)}
              />
            </span>
          )}
        </div>
      )}
    </fieldset>
  )
}

function MatchPairs({
  value,
  errors,
  max,
  onChange,
}: {
  value: unknown
  errors: Errors
  max: number
  onChange: (value: string[][]) => void
}) {
  const pairs = array(value).map((pair) => array(pair).map(text))
  const { keys, remove } = useItemKeys(pairs.length)
  const errorId = useId()
  const addButton = useRef<HTMLButtonElement>(null)
  const full = pairs.length >= max
  return (
    <fieldset className={styles.fieldArray} aria-describedby={errors.pairs ? errorId : undefined}>
      <legend>Пары соответствия</legend>
      {pairs.map((pair, index) => (
        <div key={keys[index]} className={styles.pair}>
          <TextInput
            label={`Исходный текст ${index + 1}`}
            value={pair[0] ?? ''}
            error={errors[`pairs.${index}.0`]}
            onChange={(event) =>
              onChange(replaceAt(pairs, index, [event.target.value, pair[1] ?? '']))
            }
          />
          <TextInput
            label={`Соответствие ${index + 1}`}
            value={pair[1] ?? ''}
            error={errors[`pairs.${index}.1`]}
            onChange={(event) =>
              onChange(replaceAt(pairs, index, [pair[0] ?? '', event.target.value]))
            }
          />
          <IconButton
            label={`Удалить пару ${index + 1}`}
            icon="trash"
            size="small"
            data-remove-pair=""
            onClick={(event) => {
              // Кнопка уходит вместе с парой: фокус — на соседнюю пару или на «Пара»
              const row = event.currentTarget.closest(`.${styles.pair}`)
              const targets = [...neighbourTargets(row, '[data-remove-pair]'), addButton.current]
              remove(index)
              onChange(removeAt(pairs, index))
              focusAfterRemoval(targets)
            }}
          />
        </div>
      ))}
      {errors.pairs && (
        <p id={errorId} className={styles.fieldError}>
          {errors.pairs}
        </p>
      )}
      <Button
        ref={addButton}
        size="small"
        variant="quiet"
        icon="plus"
        aria-disabled={full || undefined}
        title={full ? `Больше ${max} пар не добавить` : undefined}
        onClick={() => {
          if (!full) onChange([...pairs, ['', '']])
        }}
      >
        Пара
      </Button>
    </fieldset>
  )
}

function ReadingQuestions({
  value,
  errors,
  max,
  optionMax,
  onChange,
}: {
  value: unknown
  errors: Errors
  max: number
  optionMax: number
  onChange: (value: Fields[]) => void
}) {
  const questions = array(value).map((item) => item as Fields)
  const { keys, remove } = useItemKeys(questions.length)
  const errorId = useId()
  const addButton = useRef<HTMLButtonElement>(null)
  const full = questions.length >= max
  return (
    <fieldset
      className={styles.fieldArray}
      aria-describedby={errors.questions ? errorId : undefined}
    >
      <legend>Вопросы к тексту</legend>
      {questions.map((question, index) => {
        const prefix = `questions.${index}.`
        const issues = Object.fromEntries(
          Object.entries(errors)
            .filter(([path]) => path.startsWith(prefix))
            .map(([path, message]) => [path.slice(prefix.length), message]),
        )
        return (
          <fieldset key={keys[index]} className={styles.fieldArray}>
            <legend>Вопрос {index + 1}</legend>
            <LongTextField
              label="Задание"
              value={text(question.prompt)}
              error={issues.prompt}
              onChange={(prompt) => onChange(replaceAt(questions, index, { ...question, prompt }))}
            />
            <ChoiceOptions
              value={question}
              errors={issues}
              max={optionMax}
              onChange={(next) => onChange(replaceAt(questions, index, next))}
            />
            <Button
              size="small"
              variant="danger"
              data-remove-question=""
              onClick={(event) => {
                // Кнопка уходит вместе с вопросом: фокус — на соседний вопрос или на «Вопрос»
                const item = event.currentTarget.closest('fieldset')
                const targets = [
                  ...neighbourTargets(item, '[data-remove-question]'),
                  addButton.current,
                ]
                remove(index)
                onChange(removeAt(questions, index))
                focusAfterRemoval(targets)
              }}
            >
              Удалить вопрос
            </Button>
          </fieldset>
        )
      })}
      {errors.questions && (
        <p id={errorId} className={styles.fieldError}>
          {errors.questions}
        </p>
      )}
      <Button
        ref={addButton}
        size="small"
        variant="quiet"
        icon="plus"
        aria-disabled={full || undefined}
        title={full ? `Больше ${max} вопросов не добавить` : undefined}
        onClick={() => {
          if (!full) onChange([...questions, { prompt: '', options: ['', ''] }])
        }}
      >
        Вопрос
      </Button>
    </fieldset>
  )
}
