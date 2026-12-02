import { ListenButton } from '@averra/blocks/learn-player'
import { countRu, type LearnPlacementBank, learnPlacementSkillLabels } from '@averra/schema'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { LearnVersionError, learnQueries } from './api'
import { useCourse } from './CoursePage'
import { dayKey } from './dates'
import { LearnSkeleton } from './LearnSkeleton'
import styles from './learn.module.scss'
import { LearnLink } from './navigation'
import { PlacementResultView } from './PlacementResultView'
import {
  nextQuestion,
  type PlacementPart,
  partLength,
  placementParts,
  placementResult,
  type TestAnswer,
} from './placement'
import { courseProgress, savePlacement } from './progress'
import type { PlacementResult } from './state-schema'
import { studentStore, useStudent } from './student-store'
import { CabinetUpdate, LoadFailure, NotFound, usePageTitle } from './View'

type Question = LearnPlacementBank[number]
type Session = {
  parts: PlacementPart[]
  partIndex: number
  question: Question | undefined
  answers: TestAnswer[]
}

function questionCount({ min, max }: { min: number; max: number }) {
  return min === max ? countRu(min, ['вопрос', 'вопроса', 'вопросов']) : `${min}–${max} вопросов`
}

const estimatedMinutes = (questions: number) => Math.max(1, Math.round(questions / 3))

function duration(minQuestions: number, maxQuestions = minQuestions) {
  const from = estimatedMinutes(minQuestions)
  const to = estimatedMinutes(maxQuestions)
  return from === to ? countRu(to, ['минуты', 'минут', 'минут']) : `${from}–${to} минут`
}

export function PlacementPage() {
  const course = useCourse()
  usePageTitle('Тест уровня')
  const bank = useQuery({ ...learnQueries.placement(course.slug), enabled: course.hasPlacement })
  if (!course.hasPlacement) return <NotFound />
  const incompatible = bank.error instanceof LearnVersionError
  if (bank.error && (!incompatible || !bank.data))
    return <LoadFailure error={bank.error} retry={() => void bank.refetch()} />
  if (!bank.data) return <LearnSkeleton view="placement" />
  return (
    <>
      {incompatible && <CabinetUpdate />}
      <PlacementTest key={course.slug} bank={bank.data.questions} />
    </>
  )
}

function PlacementTest({ bank }: { bank: LearnPlacementBank }) {
  const course = useCourse()
  const { state } = useStudent()
  const previous = courseProgress(state, course.slug).placement
  const [session, setSession] = useState<Session>()
  const [finished, setFinished] = useState<{ result: PlacementResult; answers: TestAnswer[] }>()
  const heading = useRef<HTMLHeadingElement>(null)
  const showIntro = !session && !finished
  useEffect(() => {
    if (showIntro) heading.current?.focus()
  }, [showIntro])

  function beginPart(parts: PlacementPart[], partIndex: number, answers: TestAnswer[]) {
    const part = parts[partIndex]
    if (!part) return
    const question = nextQuestion(part, answers)
    if (question) setSession({ parts, partIndex, question, answers })
  }

  function start() {
    setFinished(undefined)
    beginPart(placementParts(bank), 0, [])
  }

  const part = session?.parts[session.partIndex]
  function respond(chosen: number | null) {
    if (!part || !session?.question) return
    const answers = [...session.answers, { question: session.question, chosen }]
    const question = nextQuestion(part, answers)
    if (question || session.partIndex + 1 < session.parts.length) {
      setSession({ ...session, question, answers })
      return
    }
    const result = placementResult(answers, dayKey())
    studentStore.update((state) => savePlacement(state, course.slug, result))
    setSession(undefined)
    setFinished({ result, answers })
  }

  if (finished)
    return (
      <PlacementResultView result={finished.result} answers={finished.answers} restart={start} />
    )
  if (session && part) {
    const { parts, partIndex, question, answers } = session
    const next = parts[partIndex + 1]
    return (
      <div className={`${styles.stack} ${styles.placementFlow}`} data-learn-reload-deferred="">
        <button
          className={styles.placementQuit}
          type="button"
          onClick={() => setSession(undefined)}
        >
          Прервать тест
        </button>
        <PartProgress session={session} />
        {question ? (
          <QuestionView
            key={question.id}
            question={question}
            index={answers.filter(({ question }) => question.skill === part.skill).length}
            onAnswer={respond}
          />
        ) : (
          next && (
            <PartBreak
              completed={part}
              next={next}
              number={partIndex + 2}
              onContinue={() => beginPart(parts, partIndex + 1, answers)}
            />
          )
        )}
      </div>
    )
  }

  const parts = placementParts(bank)
  const total = parts
    .map(partLength)
    .reduce((sum, { min, max }) => ({ min: sum.min + min, max: sum.max + max }), { min: 0, max: 0 })
  return (
    <section className={`${styles.hero} ${styles.placementFlow}`}>
      <h1 ref={heading} tabIndex={-1}>
        Тест уровня
      </h1>
      <p>
        {course.title} · {questionCount(total)}
      </p>
      <p>{parts.map(({ skill }) => learnPlacementSkillLabels[skill]).join(' · ')}</p>
      <p>Сложность подстраивается под ответы. В конце ты увидишь результат по каждой части.</p>
      <div className={styles.row}>
        <button
          className={styles.primary}
          type="button"
          aria-describedby="learn-test-duration"
          onClick={start}
        >
          Начать тест
        </button>
        <span id="learn-test-duration" className={styles.muted}>
          Около {duration(total.min, total.max)}
        </span>
        {previous && (
          <LearnLink
            className={styles.button}
            to="/courses/$slug/test/result"
            params={{ slug: course.slug }}
          >
            Последний результат · {previous.level}
          </LearnLink>
        )}
      </div>
    </section>
  )
}

function PartProgress({ session: { parts, partIndex, question, answers } }: { session: Session }) {
  return (
    <ol className={styles.partProgress} aria-label="Части теста">
      {parts.map((part, index) => {
        const name = learnPlacementSkillLabels[part.skill]
        const count = answers.filter(({ question }) => question.skill === part.skill).length
        const active = index === partIndex && Boolean(question)
        const done = index < partIndex || (index === partIndex && !question)
        const maximum = partLength(part).max
        return (
          <li key={part.skill} aria-current={active ? 'step' : undefined}>
            <div className={styles.partProgressLabel}>
              <strong>{name}</strong>
              <span>{done ? 'Готово' : active ? `${count} из ${maximum}` : 'Дальше'}</span>
            </div>
            <div className={styles.meter}>
              <progress value={count} max={done ? count : maximum} aria-label={name} />
            </div>
          </li>
        )
      })}
    </ol>
  )
}

function PartBreak({
  completed,
  next,
  number,
  onContinue,
}: {
  completed: PlacementPart
  next: PlacementPart
  number: number
  onContinue: () => void
}) {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => heading.current?.focus(), [])
  const length = partLength(next)
  return (
    <section className={`${styles.panel} ${styles.partBreak}`}>
      <h1 ref={heading} tabIndex={-1}>
        Часть «{learnPlacementSkillLabels[completed.skill]}» завершена
      </h1>
      <p>
        Дальше — {learnPlacementSkillLabels[next.skill].toLowerCase()}. {questionCount(length)},
        {' около '}
        {duration(length.max)}.
      </p>
      <p className={styles.muted}>Уровень по каждой части появится в конце теста.</p>
      <button type="button" className={styles.primary} onClick={onContinue}>
        Начать часть {number}
      </button>
    </section>
  )
}

function QuestionView({
  question,
  index,
  onAnswer,
}: {
  question: Question
  index: number
  onAnswer: (chosen: number | null) => void
}) {
  const [choice, setChoice] = useState<number | null>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const options = useRef<HTMLFieldSetElement>(null)
  useEffect(() => {
    heading.current?.focus()
    function chooseWithKey(event: KeyboardEvent) {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return
      if (
        event.target instanceof HTMLElement &&
        event.target.closest('input:not([type="radio"]), textarea, select, [contenteditable]')
      )
        return
      if (!/^[1-4]$/.test(event.key)) return
      const index = Number(event.key) - 1
      if (index >= question.options.length) return
      event.preventDefault()
      setChoice(index)
      options.current?.querySelectorAll('input')[index]?.focus()
    }
    window.addEventListener('keydown', chooseWithKey)
    return () => window.removeEventListener('keydown', chooseWithKey)
  }, [question.options.length])

  return (
    <form
      className={styles.panel}
      onSubmit={(event) => {
        event.preventDefault()
        if (choice !== null) onAnswer(choice)
      }}
    >
      <p className={styles.muted}>Вопрос {index + 1}</p>
      <h1 ref={heading} tabIndex={-1}>
        {question.audio
          ? 'Прослушай и ответь'
          : question.passage
            ? 'Прочитай и ответь'
            : 'Выбери ответ'}
      </h1>
      {question.passage && (
        <div className={styles.passage} lang="en">
          {question.passage}
        </div>
      )}
      {question.audio && <ListenButton text={question.audio} language="en-US" />}
      <fieldset className={styles.options} ref={options}>
        <legend lang="en">{question.prompt}</legend>
        {question.options.map((option, index) => (
          <label className={styles.option} key={option}>
            <input
              type="radio"
              name="placement-answer"
              checked={choice === index}
              aria-keyshortcuts={String(index + 1)}
              onChange={() => setChoice(index)}
            />
            <span className={styles.optionKey} aria-hidden="true">
              {index + 1}
            </span>
            <span lang="en">{option}</span>
          </label>
        ))}
      </fieldset>
      <div className={styles.row}>
        <button type="submit" className={styles.primary} disabled={choice === null}>
          Ответить
        </button>
        <button type="button" className={styles.button} onClick={() => onAnswer(null)}>
          Не знаю
        </button>
        <span className={styles.muted}>
          Можно выбрать ответ цифрами 1–{question.options.length}
        </span>
      </div>
    </form>
  )
}

export function PlacementResultPage() {
  usePageTitle('Результат теста уровня')
  const course = useCourse()
  const { state } = useStudent()
  const result = courseProgress(state, course.slug).placement
  if (!result)
    return (
      <section className={styles.panel}>
        <h1>Результата пока нет</h1>
        {course.hasPlacement && (
          <LearnLink to="/courses/$slug/test" params={{ slug: course.slug }}>
            Пройти тест уровня
          </LearnLink>
        )}
      </section>
    )
  return <PlacementResultView result={result} />
}
