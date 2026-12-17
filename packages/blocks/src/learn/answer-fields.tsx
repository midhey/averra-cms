import type { LearnExercise } from '@averra/schema'
import { type ReactNode, type Ref, useContext, useId, useState } from 'react'
import { ExerciseSubmit } from './ExerciseCard'
import { ListenButton } from './ListenButton'
import styles from './player.module.css'
import { LearnPlayerUi, PlayerButton } from './player-ui'
import { RichText } from './RichText'
import { shuffled } from './shuffle'

export type ExerciseAnswer = string | number | number[]
export type ExerciseFieldsProps<T extends LearnExercise['type']> = {
  exercise: Extract<LearnExercise, { type: T }>
  language: string
  checked: boolean
  submit: (answer: ExerciseAnswer) => void
}

function AnswerForm({
  answer,
  ready,
  checked,
  submit,
  children,
}: {
  answer: ExerciseAnswer
  ready: boolean
  checked: boolean
  submit: (answer: ExerciseAnswer) => void
  children: ReactNode
}) {
  return (
    <form
      className={styles.stack}
      onSubmit={(event) => {
        event.preventDefault()
        if (ready && !checked) submit(answer)
      }}
    >
      <fieldset className={styles.fields} disabled={checked}>
        {children}
      </fieldset>
      {!checked && <ExerciseSubmit disabled={!ready}>Проверить</ExerciseSubmit>}
    </form>
  )
}

export function ExerciseChoices({
  prompt,
  options,
  value,
  onPick,
  language,
  result,
  ref,
  shortcuts,
  letters,
  className,
}: {
  prompt: string
  options: readonly string[]
  value: number | null
  onPick: (value: number) => void
  language: string
  result?: 'correct' | 'incorrect' | 'skipped'
  ref?: Ref<HTMLFieldSetElement>
  shortcuts?: boolean
  letters?: boolean
  className?: string
}) {
  const name = useId()
  const feedback = `${name}-feedback`
  return (
    <fieldset
      ref={ref}
      className={[styles.fields, styles.choices, className].filter(Boolean).join(' ')}
    >
      <legend lang={language}>{prompt}</legend>
      {options.map((option, index) => {
        const selected = index === value
        const status =
          selected && (result === 'correct' || result === 'incorrect') ? result : undefined
        const label = `${name}-${index}`
        return (
          <label key={option} className={styles.option} data-result={status} data-part="option">
            <input
              type="radio"
              name={name}
              value={index}
              checked={selected}
              aria-labelledby={label}
              aria-describedby={status ? feedback : undefined}
              aria-keyshortcuts={shortcuts ? String(index + 1) : undefined}
              onChange={() => onPick(index)}
            />
            {(shortcuts || letters) && (
              <span className={styles.optionKey} data-part="option-key" aria-hidden="true">
                {letters ? String.fromCharCode(65 + index) : index + 1}
              </span>
            )}
            <span className={styles.optionText} id={label} lang={language}>
              {option}
            </span>
            {status && (
              <span id={feedback} className={styles.optionResult}>
                <span aria-hidden="true">{status === 'correct' ? '✓' : '×'}</span>
                {status === 'correct' ? 'Верный ответ' : 'Неверный ответ'}
              </span>
            )}
          </label>
        )
      })}
    </fieldset>
  )
}

export function ChoiceFields({
  exercise,
  language,
  checked,
  submit,
  result,
}: ExerciseFieldsProps<'choice' | 'listen'> & { result?: 'correct' | 'incorrect' | 'skipped' }) {
  const [answer, setAnswer] = useState(-1)
  return (
    <>
      {exercise.type === 'listen' && (
        <ListenButton text={exercise.audio} language={language} slow transcriptOnError />
      )}
      <AnswerForm answer={answer} ready={answer >= 0} checked={checked} submit={submit}>
        <ExerciseChoices
          prompt={exercise.prompt}
          options={exercise.options}
          value={answer}
          onPick={setAnswer}
          language={language}
          result={result}
        />
      </AnswerForm>
    </>
  )
}

export function TextFields({
  exercise,
  language,
  checked,
  submit,
}: ExerciseFieldsProps<'gap' | 'dictation'>) {
  const id = useId()
  const ui = useContext(LearnPlayerUi)
  const [answer, setAnswer] = useState('')
  const input = {
    id,
    lang: language,
    autoComplete: 'off',
    autoCapitalize: 'off',
    spellCheck: false,
    value: answer,
    'data-user-answer': '',
  }
  return (
    <>
      {exercise.type === 'dictation' && (
        <ListenButton text={exercise.audio} language={language} slow transcriptOnError />
      )}
      <AnswerForm answer={answer} ready={Boolean(answer.trim())} checked={checked} submit={submit}>
        {exercise.type === 'gap' ? (
          <>
            <p className={styles.prompt} id={`${id}-prompt`} lang={language}>
              {exercise.prompt}
            </p>
            <label htmlFor={id}>Пропущенное слово</label>
            <input
              {...input}
              aria-describedby={`${id}-prompt`}
              onChange={(event) => setAnswer(event.target.value)}
            />
            {exercise.hint &&
              (ui ? (
                <ui.Hint>{exercise.hint}</ui.Hint>
              ) : (
                <p className={styles.note}>Подсказка. {exercise.hint}</p>
              ))}
          </>
        ) : (
          <>
            <label htmlFor={id}>Запишите услышанное</label>
            <textarea {...input} rows={2} onChange={(event) => setAnswer(event.target.value)} />
          </>
        )}
      </AnswerForm>
    </>
  )
}

export function OrderFields({ exercise, language, checked, submit }: ExerciseFieldsProps<'order'>) {
  const words = [...exercise.answer.split(/\s+/), ...(exercise.distractors ?? [])]
  const tokens = shuffled(
    words.map((word, index) => ({ word, index })),
    exercise.id,
  )
  const [answer, setAnswer] = useState<number[]>([])
  const sentence = answer.map((index) => words[index]).join(' ')

  function toggle(index: number) {
    setAnswer((current) =>
      current.includes(index) ? current.filter((token) => token !== index) : [...current, index],
    )
  }

  return (
    <AnswerForm answer={sentence} ready={answer.length > 0} checked={checked} submit={submit}>
      <p className={styles.prompt}>{exercise.prompt}</p>
      <output
        className={styles.sentence}
        data-user-answer=""
        aria-label="Собранное предложение"
        lang={sentence ? language : undefined}
      >
        {sentence || 'Выберите слова по порядку'}
      </output>
      <div className={styles.actions} lang={language}>
        {tokens.map(({ word, index }) => (
          <PlayerButton
            key={index}
            type="button"
            aria-pressed={answer.includes(index)}
            onClick={() => toggle(index)}
          >
            {word}
          </PlayerButton>
        ))}
      </div>
      {/* После сброса кнопка остаётся в фокусе: aria-disabled вместо disabled */}
      <PlayerButton
        type="button"
        aria-disabled={answer.length === 0 || undefined}
        onClick={() => setAnswer([])}
      >
        Сбросить
      </PlayerButton>
    </AnswerForm>
  )
}

export function MatchFields({ exercise, language, checked, submit }: ExerciseFieldsProps<'match'>) {
  const ui = useContext(LearnPlayerUi)
  const [answer, setAnswer] = useState(() => exercise.pairs.map(() => -1))
  const right = shuffled(
    exercise.pairs.map(([, text], index) => ({ text, index })),
    exercise.id,
  )

  return (
    <AnswerForm
      answer={answer}
      ready={answer.every((index) => index >= 0)}
      checked={checked}
      submit={submit}
    >
      <p className={styles.prompt}>{exercise.prompt}</p>
      <ul className={styles.rows}>
        {exercise.pairs.map(([left], row) => (
          <li key={left}>
            <label className={styles.match}>
              <span lang={language}>{left}</span>
              <select
                value={answer[row]}
                data-user-answer={ui && checked && answer[row] !== row ? '' : undefined}
                onChange={(event) => {
                  const value = Number(event.target.value)
                  setAnswer((current) =>
                    current.map((entry, index) => (index === row ? value : entry)),
                  )
                }}
              >
                <option value={-1}>Выберите пару</option>
                {right.map(({ text, index }) => (
                  <option
                    key={index}
                    value={index}
                    disabled={answer[row] !== index && answer.includes(index)}
                  >
                    {text}
                  </option>
                ))}
              </select>
            </label>
          </li>
        ))}
      </ul>
    </AnswerForm>
  )
}

export function ReadingFields({
  exercise,
  language,
  checked,
  submit,
}: ExerciseFieldsProps<'reading'>) {
  const ui = useContext(LearnPlayerUi)
  const [answer, setAnswer] = useState(() => exercise.questions.map(() => -1))
  return (
    <AnswerForm
      answer={answer}
      ready={answer.every((index) => index >= 0)}
      checked={checked}
      submit={submit}
    >
      <div className={styles.passage} lang={language}>
        {exercise.title && <h3>{exercise.title}</h3>}
        <RichText text={exercise.passage} heading="h4" />
      </div>
      {exercise.questions.map((question, row) => (
        <ExerciseChoices
          key={row}
          prompt={question.prompt}
          options={question.options}
          value={answer[row] ?? -1}
          onPick={(value) =>
            setAnswer((current) => current.map((entry, index) => (index === row ? value : entry)))
          }
          language={language}
          result={
            ui && checked ? (answer[row] === question.answer ? 'correct' : 'incorrect') : undefined
          }
        />
      ))}
    </AnswerForm>
  )
}
