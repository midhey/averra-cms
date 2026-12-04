import { checkLearnAnswer, type LearnExercise, type LearnExerciseType } from '@averra/schema'
import { useEffect, useId, useRef, useState } from 'react'
import {
  ChoiceFields,
  type ExerciseAnswer,
  MatchFields,
  OrderFields,
  ReadingFields,
  TextFields,
} from './answer-fields'
import { ExerciseCard } from './ExerciseCard'
import styles from './player.module.css'
import { SpeakFields } from './SpeakFields'

const exerciseTitles: Record<LearnExerciseType, string> = {
  choice: 'Выбор ответа',
  gap: 'Пропуск',
  order: 'Порядок слов',
  match: 'Соответствие',
  listen: 'Аудирование',
  dictation: 'Диктант',
  speak: 'Произношение',
  reading: 'Чтение',
}

export type ExerciseResult = { exerciseId: string } & (
  | { status: 'correct' | 'incorrect'; answer: ExerciseAnswer }
  | { status: 'skipped' }
)

export type ExercisePlayerProps = {
  exercise: LearnExercise
  language?: string
  onChecked?: (result: ExerciseResult) => void
  id?: string
  number?: number
  current?: boolean
  onContinue?: () => void
  stamp?: boolean
}

export function ExercisePlayer(props: ExercisePlayerProps) {
  return <ExerciseInstance key={`${props.exercise.id}-${props.exercise.type}`} {...props} />
}

function ExerciseInstance({
  exercise,
  language = 'en-US',
  onChecked,
  id,
  number,
  onContinue,
  current = Boolean(onContinue),
  stamp,
}: ExercisePlayerProps) {
  const titleId = useId()
  const answerId = `${titleId}-answer`
  const feedback = useRef<HTMLDivElement>(null)
  const reported = useRef(false)
  const [result, setResult] = useState<ExerciseResult>()
  const [showAnswer, setShowAnswer] = useState(false)
  const checked = result !== undefined

  useEffect(() => {
    if (result) feedback.current?.focus()
  }, [result])

  function report(submission: ExerciseResult) {
    if (reported.current) return
    reported.current = true
    setResult(submission)
    onChecked?.(submission)
  }

  function submit(answer: ExerciseAnswer) {
    report({
      exerciseId: exercise.id,
      status: checkLearnAnswer(exercise, answer) ? 'correct' : 'incorrect',
      answer,
    })
  }

  const fields = { language, checked, submit }
  const Heading = number === undefined ? 'h2' : 'h3'
  return (
    <ExerciseCard
      aria-labelledby={titleId}
      id={id}
      tabIndex={id ? -1 : undefined}
      data-current={current || undefined}
      data-result={result?.status}
    >
      <Heading className={styles.exerciseKind} id={titleId}>
        {number !== undefined && `${number} · `}
        {exerciseTitles[exercise.type]}
      </Heading>
      {(exercise.type === 'choice' || exercise.type === 'listen') && (
        <ChoiceFields exercise={exercise} {...fields} result={result?.status} />
      )}
      {(exercise.type === 'gap' || exercise.type === 'dictation') && (
        <TextFields exercise={exercise} {...fields} />
      )}
      {exercise.type === 'order' && <OrderFields exercise={exercise} {...fields} />}
      {exercise.type === 'match' && <MatchFields exercise={exercise} {...fields} />}
      {exercise.type === 'reading' && <ReadingFields exercise={exercise} {...fields} />}
      {exercise.type === 'speak' && (
        <SpeakFields
          exercise={exercise}
          {...fields}
          skip={() => report({ exerciseId: exercise.id, status: 'skipped' })}
        />
      )}
      <div className={styles.resultArea} data-result={result?.status}>
        <div className={styles.feedback} ref={feedback} role="status" tabIndex={-1}>
          {result && (
            <Feedback exercise={exercise} result={result} language={language} stamp={stamp} />
          )}
        </div>
        {result?.status === 'incorrect' && (
          <>
            <button
              type="button"
              aria-expanded={showAnswer}
              aria-controls={answerId}
              onClick={() => setShowAnswer((shown) => !shown)}
            >
              {showAnswer ? 'Скрыть ответ' : 'Показать ответ'}
            </button>
            <div id={answerId} hidden={!showAnswer} className={styles.feedback}>
              {showAnswer && <ExpectedAnswer exercise={exercise} language={language} />}
            </div>
          </>
        )}
        {result && onContinue && (
          <button
            className={`${styles.check} ${styles.practiceNext}`}
            type="button"
            onClick={onContinue}
          >
            Дальше
          </button>
        )}
      </div>
    </ExerciseCard>
  )
}

function Feedback({
  exercise,
  result,
  language,
  stamp,
}: {
  exercise: LearnExercise
  result: ExerciseResult
  language: string
  stamp?: boolean | undefined
}) {
  if (result.status === 'skipped') return <p>Проверка пропущена.</p>
  const correct = result.status === 'correct'
  const { explanation, translation } = exercise
  const hint = 'hint' in exercise ? exercise.hint : undefined
  return (
    <>
      {correct && stamp ? (
        <strong className={styles.stamp}>Верно</strong>
      ) : (
        <p className={styles.feedbackTitle}>
          <span className={styles.feedbackMark} aria-hidden="true">
            {correct ? '✓' : '×'}
          </span>
          <strong>{correct ? 'Верно.' : 'Неверно.'}</strong>
        </p>
      )}
      {correct ? (
        explanation && <p>{explanation}</p>
      ) : (
        <p>{explanation || hint || 'Сравни свой вариант с правильным ответом.'}</p>
      )}
      {translation && exercise.type !== 'speak' && <p>{translation}</p>}
      {correct && exercise.type === 'listen' && (
        <p>
          Текст аудирования. <q lang={language}>{exercise.audio}</q>
        </p>
      )}
    </>
  )
}

function ExpectedAnswer({ exercise, language }: { exercise: LearnExercise; language: string }) {
  switch (exercise.type) {
    case 'match':
      return (
        <ul>
          {exercise.pairs.map(([left, right]) => (
            <li key={left}>
              <span lang={language}>{left}</span> — {right}
            </li>
          ))}
        </ul>
      )
    case 'reading':
      return (
        <ol lang={language}>
          {exercise.questions.map((question, index) => (
            <li key={index}>{question.options[question.answer]}</li>
          ))}
        </ol>
      )
    case 'choice':
      return (
        <p>
          Правильный вариант. <span lang={language}>{exercise.options[exercise.answer]}</span>
        </p>
      )
    case 'listen':
      return (
        <>
          <p>
            Правильный вариант. <span lang={language}>{exercise.options[exercise.answer]}</span>
          </p>
          <p>
            Текст аудирования. <q lang={language}>{exercise.audio}</q>
          </p>
        </>
      )
    case 'gap':
      return (
        <p>
          Подходит. <span lang={language}>{exercise.answers[0]}</span>
        </p>
      )
    case 'order':
      return (
        <p>
          Правильный порядок. <span lang={language}>{exercise.answer}</span>
        </p>
      )
    case 'dictation':
      return (
        <p>
          Текст диктанта. <q lang={language}>{exercise.audio}</q>
        </p>
      )
    case 'speak':
      return <p>Прослушайте образец и сравните с распознанной фразой.</p>
  }
}
