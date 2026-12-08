import {
  ExerciseCard,
  ExerciseChoices,
  ExerciseSubmit,
  LearnAudioContext,
  ListenButton,
} from '@averra/blocks/learn-player'
import {
  countRu,
  LearnLevel,
  type LearnPlacementBank,
  learnAudioLanguage,
  learnPlacementSkillLabels,
} from '@averra/schema'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useId, useRef, useState } from 'react'
import { Icon } from '../ui/Icon'
import { LearnVersionError, learnQueries, useCabinetAchievements } from './api'
import { useCourse } from './CoursePage'
import { dayKey, displayDate } from './dates'
import { LearnSkeleton } from './LearnSkeleton'
import styles from './learn.module.scss'
import { LearnLink } from './navigation'
import { PlacementResultView } from './PlacementResultView'
import {
  PlacementLevelBar,
  PlacementLevelScale,
  PlacementSkillIcon,
  placementCourseLevels,
} from './PlacementScale'
import {
  nextQuestion,
  type PlacementPart,
  partLength,
  placementParts,
  placementResult,
  type TestAnswer,
} from './placement'
import page from './placement.module.scss'
import { courseProgress, savePlacement } from './progress'
import { SiteScale } from './SiteScale'
import type { PlacementResult } from './state-schema'
import student from './student.module.scss'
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
      <LearnAudioContext value={bank.data.audio}>
        <PlacementTest key={course.slug} bank={bank.data.questions} />
      </LearnAudioContext>
    </>
  )
}

function PlacementTest({ bank }: { bank: LearnPlacementBank }) {
  const course = useCourse()
  const achievements = useCabinetAchievements()
  const [session, setSession] = useState<Session>()
  const [finished, setFinished] = useState<{ result: PlacementResult; answers: TestAnswer[] }>()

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
    studentStore.update((state) => savePlacement(state, course.slug, result, achievements))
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
      <div className={styles.stack} data-learn-reload-deferred="">
        <button className={page.quit} type="button" onClick={() => setSession(undefined)}>
          <Icon name="close" />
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

  return <PlacementIntro bank={bank} start={start} />
}

function PlacementIntro({ bank, start }: { bank: LearnPlacementBank; start: () => void }) {
  const course = useCourse()
  const { state } = useStudent()
  const previous = courseProgress(state, course.slug).placement
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => heading.current?.focus(), [])

  const parts = placementParts(bank)
  const total = parts
    .map(partLength)
    .reduce((sum, { min, max }) => ({ min: sum.min + min, max: sum.max + max }), { min: 0, max: 0 })
  const courseLevels = placementCourseLevels(course.modules)
  const levels = courseLevels.length
    ? courseLevels
    : LearnLevel.options.filter((level) => bank.some((question) => question.level === level))
  const lowest = levels[0] ?? LearnLevel.enum.A1
  const highest = levels.at(-1) ?? lowest
  const examples = parts.map(({ skill, questions }) => {
    const available = levels.filter((level) =>
      questions.some((question) => question.level === level),
    )
    const options = available.length ? available : levels
    return { skill, level: options[Math.floor(options.length / 2)] ?? lowest }
  })
  const exampleLevel =
    levels.find((level) => examples.some((part) => part.level === level)) ?? lowest
  return (
    <div className={page.screen}>
      <section className={page.intro} aria-labelledby="learn-test-title">
        <div className={page.introLead}>
          <p className={student.eyebrow}>
            {course.title} · {lowest === highest ? lowest : `${lowest}–${highest}`}
          </p>
          <h1 id="learn-test-title" ref={heading} tabIndex={-1}>
            Тест уровня
          </h1>
          <p className={page.description}>
            Ответь на вопросы, чтобы узнать свой уровень и увидеть результат по каждой части.
          </p>
          <dl className={page.facts}>
            <div>
              <dt>Вопросов</dt>
              <dd>{total.min === total.max ? total.min : `${total.min}–${total.max}`}</dd>
            </div>
            <div>
              <dt>Время</dt>
              <dd id="learn-test-duration">Около {duration(total.min, total.max)}</dd>
            </div>
            <div>
              <dt>Нужно</dt>
              <dd>{bank.some(({ audio }) => audio) ? 'Наушники или колонки' : 'Браузер'}</dd>
            </div>
          </dl>
          <div className={styles.row}>
            <button
              className={`${styles.primary} ${page.start}`}
              type="button"
              aria-describedby="learn-test-duration"
              onClick={start}
            >
              Начать тест <Icon name="arrow-right" />
            </button>
            <span className={student.note}>Можно без регистрации</span>
          </div>
        </div>
        <figure className={student.card} aria-label="Пример результата">
          <figcaption className={student.sectionHead}>
            <span className={student.eyebrow}>Пример результата</span>
            <strong className={page.exampleLevel}>{exampleLevel}</strong>
          </figcaption>
          <PlacementLevelScale levels={levels} level={exampleLevel} />
          {/* biome-ignore lint/a11y/noRedundantRoles: Safari без маркеров теряет семантику списка */}
          <ul aria-label="Части в примере" className={page.exampleParts} role="list">
            {examples.map(({ skill, level }) => (
              <li className={page.skillLine} key={skill}>
                <span className={page.skillName}>
                  <PlacementSkillIcon skill={skill} /> {learnPlacementSkillLabels[skill]}
                </span>
                <PlacementLevelBar levels={levels} level={level} />
                <strong className={page.skillLevel}>{level}</strong>
              </li>
            ))}
          </ul>
        </figure>
      </section>

      {previous && (
        <div className={`${student.card} ${page.previous}`}>
          <p className={student.note}>Тест пройден {displayDate(previous.takenAt)}.</p>
          <LearnLink
            className={styles.button}
            to="/courses/$slug/test/result"
            params={{ slug: course.slug }}
          >
            Последний результат · {previous.level} <Icon name="arrow-right" />
          </LearnLink>
        </div>
      )}

      <section className={student.section} aria-labelledby="learn-test-steps">
        <h2 id="learn-test-steps">Как проходит тест</h2>
        {/* biome-ignore lint/a11y/noRedundantRoles: Safari без маркеров теряет семантику списка */}
        <ul className={page.steps} role="list">
          <li>
            <h3>Ответь или пропусти</h3>
            <p>Если не знаешь ответ, нажми «Не знаю». Пропуск учитывается как неверный ответ.</p>
          </li>
          <li>
            <h3>Сложность подстроится</h3>
            <p>По твоим ответам кабинет выбирает следующий вопрос из банка этой части.</p>
          </li>
          <li>
            <h3>Пройди тест до конца</h3>
            <p>При обновлении страницы ответы текущей попытки сбрасываются.</p>
          </li>
        </ul>
      </section>
    </div>
  )
}

function PartProgress({ session: { parts, partIndex, question, answers } }: { session: Session }) {
  return (
    // biome-ignore lint/a11y/noRedundantRoles: Safari без маркеров теряет семантику списка
    <ol className={page.segments} aria-label="Части теста" role="list">
      {parts.map((part, index) => {
        const name = learnPlacementSkillLabels[part.skill]
        const count = answers.filter(({ question }) => question.skill === part.skill).length
        const active = index === partIndex && Boolean(question)
        const done = index < partIndex || (index === partIndex && !question)
        const maximum = partLength(part).max
        return (
          <li key={part.skill} aria-current={active ? 'step' : undefined}>
            <div className={page.segmentLabel}>
              <strong>{name}</strong>
              <span>{done ? 'Готово' : active ? `${count} из ${maximum}` : 'Дальше'}</span>
            </div>
            <div className={`${styles.meter} ${page.segmentMeter}`}>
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
    <section className={student.card}>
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
  const titleId = useId()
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
    <SiteScale>
      <ExerciseCard data-study="" aria-labelledby={titleId}>
        <header className={page.questionHead}>
          <p className={student.label}>Вопрос {index + 1}</p>
          <h1 ref={heading} id={titleId} tabIndex={-1}>
            {question.audio
              ? 'Прослушай и ответь'
              : question.passage
                ? 'Прочитай и ответь'
                : 'Выбери ответ'}
          </h1>
        </header>
        {question.passage && (
          <div className={page.passage} lang="en">
            {question.passage}
          </div>
        )}
        {question.audio && <ListenButton text={question.audio} language={learnAudioLanguage} />}
        <form
          className={page.questionForm}
          onSubmit={(event) => {
            event.preventDefault()
            if (choice !== null) onAnswer(choice)
          }}
        >
          <ExerciseChoices
            ref={options}
            prompt={question.prompt}
            options={question.options}
            value={choice}
            onPick={setChoice}
            language="en"
            shortcuts
          />
          <div className={styles.row}>
            <ExerciseSubmit disabled={choice === null}>Ответить</ExerciseSubmit>
            <button type="button" onClick={() => onAnswer(null)}>
              Не знаю
            </button>
            <span className={student.note}>
              Можно выбрать ответ цифрами 1–{question.options.length}
            </span>
          </div>
        </form>
      </ExerciseCard>
    </SiteScale>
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
