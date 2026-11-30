import { type LearnExerciseSet, learnExerciseCatalog } from '@averra/schema'
import { useId, useState } from 'react'
import { catalogEntry } from '../editor/catalog'
import type { EditorBlock } from '../editor/draft'
import { useItemKeys } from '../forms/item-keys'
import { SchemaForm } from '../forms/SchemaForm'
import { Button, IconButton } from '../ui/Button'
import { Select, TextArea, TextInput } from '../ui/Field'
import { Icon } from '../ui/Icon'
import { moveItem } from '../ui/sortable'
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
        <TextArea
          label="Задание"
          rows={2}
          hint={
            type === 'choice' || type === 'gap'
              ? 'Три подчёркивания ___ обозначают место для ответа.'
              : undefined
          }
          error={errors.prompt}
          value={text(props.prompt)}
          onChange={(event) => change('prompt', event.target.value)}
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
        <TextArea
          label="Пояснение после ответа"
          rows={2}
          value={text(props.explanation)}
          error={errors.explanation}
          onChange={(event) => change('explanation', event.target.value || undefined)}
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
          {selected !== undefined && (
            <span className={styles.wordControls}>
              <IconButton
                label="Сдвинуть слово влево"
                icon="chevron-left"
                size="small"
                disabled={selected === 0}
                onClick={() => reorder(selected, selected - 1)}
              />
              <IconButton
                label="Сдвинуть слово вправо"
                icon="chevron-right"
                size="small"
                disabled={selected === words.length - 1}
                onClick={() => reorder(selected, selected + 1)}
              />
            </span>
          )}
        </div>
      )}
    </fieldset>
  )
}

export function ChoiceOptions({
  value,
  errors,
  max,
  onChange,
}: {
  value: Fields
  errors: Errors
  max: number
  onChange: (value: Fields) => void
}) {
  const options = array(value.options).map(text)
  const { keys, remove } = useItemKeys(options.length)
  const id = useId()
  const error = errors.answer ?? errors.options
  return (
    <fieldset className={styles.fieldArray} aria-describedby={error ? id : undefined}>
      <legend>Варианты · отметьте правильный</legend>
      {options.map((option, index) => (
        <div
          className={styles.choiceOption}
          key={keys[index]}
          data-correct={value.answer === index}
        >
          <label className={styles.choiceRadio}>
            <input
              type="radio"
              name={id}
              checked={value.answer === index}
              aria-invalid={errors.answer ? true : undefined}
              onChange={() => onChange({ ...value, answer: index })}
            />
            <span className="visually-hidden">Правильный вариант {index + 1}</span>
          </label>
          <TextInput
            hideLabel
            label={`Вариант ${index + 1}`}
            value={option}
            error={errors[`options.${index}`]}
            onChange={(event) =>
              onChange({ ...value, options: options.with(index, event.target.value) })
            }
          />
          {value.answer === index && <Icon name="check" />}
          <IconButton
            label={`Удалить вариант ${index + 1}`}
            icon="trash"
            size="small"
            onClick={() => {
              remove(index)
              const answer =
                typeof value.answer === 'number' && value.answer > index
                  ? value.answer - 1
                  : value.answer === index
                    ? undefined
                    : value.answer
              onChange({ ...value, options: options.toSpliced(index, 1), answer })
            }}
          />
        </div>
      ))}
      {error && (
        <p id={id} className={styles.fieldError}>
          {error}
        </p>
      )}
      <Button
        size="small"
        variant="ghost"
        icon="plus"
        disabled={options.length >= max}
        onClick={() => onChange({ ...value, options: [...options, ''] })}
      >
        Вариант
      </Button>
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
  return (
    <fieldset className={styles.fieldArray}>
      <legend>Пары соответствия</legend>
      {pairs.map((pair, index) => (
        <div key={keys[index]} className={styles.pair}>
          <TextInput
            label={`Исходный текст ${index + 1}`}
            value={pair[0] ?? ''}
            error={errors[`pairs.${index}.0`]}
            onChange={(event) => onChange(pairs.with(index, [event.target.value, pair[1] ?? '']))}
          />
          <TextInput
            label={`Соответствие ${index + 1}`}
            value={pair[1] ?? ''}
            error={errors[`pairs.${index}.1`]}
            onChange={(event) => onChange(pairs.with(index, [pair[0] ?? '', event.target.value]))}
          />
          <IconButton
            label={`Удалить пару ${index + 1}`}
            icon="trash"
            size="small"
            onClick={() => {
              remove(index)
              onChange(pairs.toSpliced(index, 1))
            }}
          />
        </div>
      ))}
      {errors.pairs && <p className={styles.fieldError}>{errors.pairs}</p>}
      <Button
        size="small"
        variant="ghost"
        icon="plus"
        disabled={pairs.length >= max}
        onClick={() => onChange([...pairs, ['', '']])}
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
  return (
    <fieldset className={styles.fieldArray}>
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
            <TextArea
              label="Задание"
              rows={2}
              value={text(question.prompt)}
              error={issues.prompt}
              onChange={(event) =>
                onChange(questions.with(index, { ...question, prompt: event.target.value }))
              }
            />
            <ChoiceOptions
              value={question}
              errors={issues}
              max={optionMax}
              onChange={(next) => onChange(questions.with(index, next))}
            />
            <Button
              size="small"
              variant="danger"
              onClick={() => {
                remove(index)
                onChange(questions.toSpliced(index, 1))
              }}
            >
              Удалить вопрос
            </Button>
          </fieldset>
        )
      })}
      {errors.questions && <p className={styles.fieldError}>{errors.questions}</p>}
      <Button
        size="small"
        variant="ghost"
        icon="plus"
        disabled={questions.length >= max}
        onClick={() => onChange([...questions, { prompt: '', options: ['', ''] }])}
      >
        Вопрос
      </Button>
    </fieldset>
  )
}
