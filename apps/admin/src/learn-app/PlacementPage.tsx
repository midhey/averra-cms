import { ListenButton } from '@averra/blocks/learn-player'
import { type LearnPlacementBank, LearnPlacementSkill } from '@averra/schema'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { learnQueries } from './api'
import { useCourse } from './CoursePage'
import { dayKey, displayDate } from './dates'
import styles from './learn.module.scss'
import { LearnLink } from './navigation'
import {
  nextQuestion,
  placementResult,
  skillLabels,
  type TestAnswer,
  testLength,
} from './placement'
import { courseProgress, isLevel, savePlacement } from './progress'
import type { PlacementResult } from './state-schema'
import { studentStore, useStudent } from './student-store'
import { LoadFailure, Meter, NotFound, Pending, usePageTitle } from './View'

type Question = LearnPlacementBank[number]
type Session = { question: Question; answers: TestAnswer[] }

export function PlacementPage() {
  const course = useCourse()
  usePageTitle('Тест уровня')
  const bank = useQuery({ ...learnQueries.placement(course.slug), enabled: course.hasPlacement })
  if (!course.hasPlacement) return <NotFound />
  if (bank.error) return <LoadFailure error={bank.error} retry={() => void bank.refetch()} />
  if (!bank.data) return <Pending />
  return <PlacementTest key={course.slug} bank={bank.data.questions} />
}

function PlacementTest({ bank }: { bank: LearnPlacementBank }) {
  const course = useCourse()
  const { state } = useStudent()
  const previous = courseProgress(state, course.slug).placement
  const [session, setSession] = useState<Session>()
  const [finished, setFinished] = useState<{ result: PlacementResult; answers: TestAnswer[] }>()

  function start() {
    const question = nextQuestion(bank, [])
    if (!question) return
    setFinished(undefined)
    setSession({ question, answers: [] })
  }

  function respond(chosen: number | null) {
    if (!session) return
    const answers = [...session.answers, { question: session.question, chosen }]
    const question = nextQuestion(bank, answers)
    if (question) {
      setSession({ question, answers })
      return
    }
    const result = placementResult(answers, dayKey())
    studentStore.update((state) => savePlacement(state, course.slug, result))
    setSession(undefined)
    setFinished({ result, answers })
  }

  if (finished)
    return <Result result={finished.result} answers={finished.answers} restart={start} />
  if (session)
    return (
      <QuestionView
        key={session.question.id}
        question={session.question}
        index={session.answers.length}
        target={Math.min(bank.length, testLength.min)}
        onAnswer={respond}
      />
    )

  const number =
    bank.length <= testLength.min
      ? String(bank.length)
      : `${testLength.min}–${Math.min(bank.length, testLength.max)}`
  return (
    <section className={styles.hero}>
      <h1>Тест уровня</h1>
      <p>
        {course.title}. Вопросов: {number}. Сложность подстраивается под ответы. В конце ты увидишь
        уровень и разбивку по навыкам.
      </p>
      <div className={styles.row}>
        <button className={styles.primary} type="button" onClick={start}>
          Начать тест
        </button>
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

function QuestionView({
  question,
  index,
  target,
  onAnswer,
}: {
  question: Question
  index: number
  target: number
  onAnswer: (chosen: number | null) => void
}) {
  const [choice, setChoice] = useState<number | null>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => heading.current?.focus(), [])
  return (
    <form
      className={styles.panel}
      onSubmit={(event) => {
        event.preventDefault()
        if (choice !== null) onAnswer(choice)
      }}
    >
      <p className={styles.muted}>
        Вопрос {index + 1} · {skillLabels[question.skill]}
      </p>
      {index < target && (
        <Meter done={index} total={target} label="Ответы до первой оценки уровня" />
      )}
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
      <fieldset className={styles.options}>
        <legend lang="en">{question.prompt}</legend>
        {question.options.map((option, index) => (
          <label className={styles.option} key={option}>
            <input
              type="radio"
              name="placement-answer"
              checked={choice === index}
              onChange={() => setChoice(index)}
            />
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
  return <Result result={result} />
}

function Result({
  result,
  answers,
  restart,
}: {
  result: PlacementResult
  answers?: TestAnswer[]
  restart?: () => void
}) {
  const course = useCourse()
  const recommended = course.modules.find(
    (module) => isLevel(module) && module.level === result.level,
  )
  const lessons = course.units.flatMap((unit) => unit.lessons)
  const recommendedLesson =
    recommended &&
    course.units
      .filter(({ moduleId }) => moduleId === recommended.id)
      .flatMap(({ lessons }) => lessons)
      .find(({ access }) => access === 'free')
  const first = recommendedLesson ?? lessons.find(({ access }) => access === 'free')
  const siteUrl = useQuery(learnQueries.theme).data?.siteUrl
  const tutorHref =
    siteUrl && course.tutorFormPath ? new URL(course.tutorFormPath, siteUrl).href : undefined
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => heading.current?.focus(), [])
  return (
    <div className={styles.stack}>
      <section className={styles.hero}>
        <h1 tabIndex={-1} ref={heading}>
          Твой уровень — {result.level}
        </h1>
        {result.total !== undefined && (
          <p>
            Верных ответов: {result.correct} из {result.total}.
          </p>
        )}
        <p>Тест пройден {displayDate(result.takenAt)}.</p>
        <dl className={styles.stats}>
          {LearnPlacementSkill.options.map(
            (skill) =>
              result.skills[skill] && (
                <div key={skill}>
                  <dt>{skillLabels[skill]}</dt>
                  <dd>{result.skills[skill]}</dd>
                </div>
              ),
          )}
        </dl>
        <div className={styles.row}>
          {first ? (
            <LearnLink
              className={styles.primary}
              to="/courses/$slug/lessons/$id"
              params={{ slug: course.slug, id: first.id }}
            >
              {recommendedLesson ? `Начать с уровня ${result.level}` : 'Начать бесплатный урок'}
            </LearnLink>
          ) : (
            <LearnLink
              className={styles.primary}
              to="/courses/$slug"
              params={{ slug: course.slug }}
              hash={recommended?.id}
            >
              К программе курса
            </LearnLink>
          )}
          {tutorHref && (
            <a className={styles.button} href={tutorHref} referrerPolicy="no-referrer">
              Заниматься с преподавателем
            </a>
          )}
          {restart ? (
            <button type="button" className={styles.button} onClick={restart}>
              Пройти тест ещё раз
            </button>
          ) : (
            course.hasPlacement && (
              <LearnLink
                className={styles.button}
                to="/courses/$slug/test"
                params={{ slug: course.slug }}
              >
                Пройти тест ещё раз
              </LearnLink>
            )
          )}
        </div>
      </section>
      {answers && (
        <details className={styles.module}>
          <summary>Разбор ответов</summary>
          <ol className={styles.review}>
            {answers.map(({ question, chosen }) => (
              <li key={question.id}>
                <strong lang="en">{question.prompt}</strong>
                {question.audio && <p lang="en">{question.audio}</p>}
                <p>
                  {chosen === question.answer
                    ? 'Верно'
                    : chosen === null
                      ? 'Пропущено'
                      : `Твой ответ — ${question.options[chosen]}`}
                </p>
                <p>
                  Правильный ответ — <span lang="en">{question.options[question.answer]}</span>
                </p>
                {question.explanation && <p>{question.explanation}</p>}
              </li>
            ))}
          </ol>
        </details>
      )}
    </div>
  )
}
