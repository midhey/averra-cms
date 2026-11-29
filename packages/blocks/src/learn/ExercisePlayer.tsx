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
}

export function ExercisePlayer(props: ExercisePlayerProps) {
  return <ExerciseInstance key={`${props.exercise.id}-${props.exercise.type}`} {...props} />
}

function ExerciseInstance({ exercise, language = 'en-US', onChecked }: ExercisePlayerProps) {
  const titleId = useId()
  const feedback = useRef<HTMLDivElement>(null)
  const reported = useRef(false)
  const [result, setResult] = useState<ExerciseResult>()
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
  return (
    <section className={`${styles.exercise} ${styles.stack}`} aria-labelledby={titleId}>
      <h2 id={titleId}>{exerciseTitles[exercise.type]}</h2>
      {(exercise.type === 'choice' || exercise.type === 'listen') && (
        <ChoiceFields exercise={exercise} {...fields} />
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
      <div className={styles.feedback} ref={feedback} role="status" tabIndex={-1}>
        {result && <Feedback exercise={exercise} result={result} language={language} />}
      </div>
    </section>
  )
}

function Feedback({
  exercise,
  result,
  language,
}: {
  exercise: LearnExercise
  result: ExerciseResult
  language: string
}) {
  if (result.status === 'skipped') return <p>Проверка пропущена.</p>
  const correct = result.status === 'correct'
  return (
    <>
      <p>
        <strong>{correct ? 'Верно.' : 'Ответ не совпал.'}</strong>
      </p>
      {!correct && <ExpectedAnswer exercise={exercise} language={language} />}
      {'explanation' in exercise && exercise.explanation && <p>{exercise.explanation}</p>}
      {exercise.type === 'listen' && (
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
    case 'listen':
      return (
        <p>
          Правильный вариант. <span lang={language}>{exercise.options[exercise.answer]}</span>
        </p>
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
