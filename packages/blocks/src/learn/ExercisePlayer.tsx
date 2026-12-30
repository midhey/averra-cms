import { checkLearnAnswer, type LearnExercise, type LearnExerciseType } from '@averra/schema'
import { type ReactNode, useContext, useEffect, useId, useRef, useState } from 'react'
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
import { LearnPlayerUi, PlayerButton } from './player-ui'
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
  | {
      status: 'correct' | 'incorrect'
      answer: ExerciseAnswer
      /**
       * «Порядок слов»: номера выбранных слов. По тексту их не узнать: лишнее слово бывает
       * с пробелом, и «I go home» — это и «I» + «go home», и «I go» + «home»
       */
      picked?: number[]
    }
  | { status: 'skipped' }
)

export type ExercisePlayerProps = {
  exercise: LearnExercise
  language?: string
  onChecked?: (result: ExerciseResult) => void
  /** Уже проверенный ответ: упражнение открывается вместе с ним и второй раз не проверяется */
  saved?: ExerciseResult | undefined
  id?: string
  number?: number
  current?: boolean
  onContinue?: () => void
  stamp?: boolean
}

/**
 * Редакция упражнения. Ответ относится к тому заданию, которое видел ученик: задание поправили —
 * ответ уже не к нему, хотя id прежний. Этим ключом пользуются и плеер, и подсчёт итога урока
 */
export const exerciseRevision = (exercise: LearnExercise) => JSON.stringify(exercise)

export function ExercisePlayer(props: ExercisePlayerProps) {
  return <ExerciseInstance key={exerciseRevision(props.exercise)} {...props} />
}

function ExerciseInstance({
  exercise,
  language = 'en-US',
  onChecked,
  saved,
  id,
  number,
  onContinue,
  current = Boolean(onContinue),
  stamp,
}: ExercisePlayerProps) {
  const titleId = useId()
  const notebook = Boolean(useContext(LearnPlayerUi))
  const answerId = `${titleId}-answer`
  const feedback = useRef<HTMLDivElement>(null)
  const reported = useRef(saved !== undefined)
  const announced = useRef(saved)
  const [result, setResult] = useState(saved)
  const [showAnswer, setShowAnswer] = useState(false)
  const checked = result !== undefined

  useEffect(() => {
    // Сохранённый результат ученик уже видел: фокус ставит тот, кто открыл шаг
    if (result && result !== announced.current) feedback.current?.focus()
    announced.current = result
  }, [result])

  function report(submission: ExerciseResult) {
    if (reported.current) return
    reported.current = true
    setResult(submission)
    onChecked?.(submission)
  }

  function submit(answer: ExerciseAnswer, picked?: number[]) {
    report({
      exerciseId: exercise.id,
      status: checkLearnAnswer(exercise, answer) ? 'correct' : 'incorrect',
      answer,
      ...(picked && { picked }),
    })
  }

  const fields = {
    language,
    checked,
    submit,
    saved: saved && 'answer' in saved ? (saved.picked ?? saved.answer) : undefined,
  }
  const Heading = number === undefined ? 'h2' : 'h3'
  return (
    <ExerciseCard
      aria-labelledby={titleId}
      id={id}
      tabIndex={id ? -1 : undefined}
      data-current={current || undefined}
      data-result={result?.status}
      data-notebook={notebook ? '' : undefined}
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
            <Feedback
              exercise={exercise}
              result={result}
              language={language}
              stamp={stamp}
              notebook={notebook}
            />
          )}
        </div>
        {result?.status === 'incorrect' && !notebook && (
          <>
            <PlayerButton
              type="button"
              aria-expanded={showAnswer}
              aria-controls={answerId}
              onClick={() => setShowAnswer((shown) => !shown)}
            >
              {showAnswer ? 'Скрыть ответ' : 'Показать ответ'}
            </PlayerButton>
            <div id={answerId} hidden={!showAnswer} className={styles.feedback}>
              {showAnswer && <ExpectedAnswer exercise={exercise} language={language} />}
            </div>
          </>
        )}
        {result && onContinue && (
          <PlayerButton
            className={`${styles.check} ${styles.practiceNext}`}
            type="button"
            look="primary"
            onClick={onContinue}
          >
            Дальше
          </PlayerButton>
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
  notebook,
}: {
  exercise: LearnExercise
  result: ExerciseResult
  language: string
  stamp?: boolean | undefined
  notebook: boolean
}) {
  if (result.status === 'skipped') return <p>Проверка пропущена.</p>
  const correct = result.status === 'correct'
  const { explanation, translation } = exercise
  const hint = 'hint' in exercise ? exercise.hint : undefined
  const note = correct ? explanation : explanation || hint
  return (
    <>
      {!correct && notebook ? (
        <ExpectedAnswer exercise={exercise} language={language} notebook />
      ) : correct && stamp ? (
        <strong className={styles.stamp}>Верно</strong>
      ) : (
        <p className={styles.feedbackTitle}>
          <span className={styles.feedbackMark} aria-hidden="true">
            {correct ? '✓' : '×'}
          </span>{' '}
          <strong>{correct ? (notebook ? 'верно' : 'Верно.') : 'Неверно.'}</strong>
        </p>
      )}
      {note && <p>{note}</p>}
      {!notebook && !correct && !note && <p>Сравни свой вариант с правильным ответом.</p>}
      {translation && exercise.type !== 'speak' && <p>{translation}</p>}
      {correct && exercise.type === 'listen' && (
        <p>
          Текст аудирования. <q lang={language}>{exercise.audio}</q>
        </p>
      )}
    </>
  )
}

function ExpectedAnswer({
  exercise,
  language,
  notebook = false,
}: {
  exercise: LearnExercise
  language: string
  notebook?: boolean
}) {
  function solution(label: string, answer: ReactNode) {
    return (
      <p className={notebook ? styles.correction : undefined}>
        {notebook ? (
          <strong>
            {/* Знак ✕ диктор не читает: без слова «Неверно» он услышал бы только «правильно: …»
                и принял бы ошибку за верный ответ */}
            <span aria-hidden="true">✕ </span>
            <span className="visually-hidden">Неверно. </span>правильно:
          </strong>
        ) : (
          label
        )}{' '}
        <span data-solution="" lang={language}>
          {answer}
        </span>
      </p>
    )
  }

  switch (exercise.type) {
    case 'match':
      return (
        <>
          {notebook && solution('', null)}
          <ul>
            {exercise.pairs.map(([left, right]) => (
              <li key={left}>
                <span lang={language}>{left}</span> — <span data-solution="">{right}</span>
              </li>
            ))}
          </ul>
        </>
      )
    case 'reading':
      return (
        <>
          {notebook && solution('', null)}
          <ol lang={language}>
            {exercise.questions.map((question, index) => (
              <li key={index} data-solution="">
                {question.options[question.answer]}
              </li>
            ))}
          </ol>
        </>
      )
    case 'choice':
      return solution('Правильный вариант.', exercise.options[exercise.answer])
    case 'listen':
      return (
        <>
          {solution('Правильный вариант.', exercise.options[exercise.answer])}
          <p>
            Текст аудирования. <q lang={language}>{exercise.audio}</q>
          </p>
        </>
      )
    case 'gap':
      return solution('Подходит.', exercise.answers[0])
    case 'order':
      return solution('Правильный порядок.', exercise.answer)
    case 'dictation':
      return solution('Текст диктанта.', <q>{exercise.audio}</q>)
    case 'speak':
      return notebook ? (
        solution('', exercise.phrase)
      ) : (
        <p>Прослушайте образец и сравните с распознанной фразой.</p>
      )
  }
}
