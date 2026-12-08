import { ExerciseChoices, LearnAudioContext, ListenButton } from '@averra/blocks/learn-player'
import {
  countRu,
  LearnLevel,
  type LearnPlacementBank,
  learnAudioLanguage,
  learnPlacementSkillLabels,
} from '@averra/schema'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useId, useRef, useState } from 'react'
import { Button, IconButton } from '../ui/Button'
import { Card, cardClassName } from '../ui/Card'
import { FolderCard } from '../ui/FolderCard'
import { Icon } from '../ui/Icon'
import { PaperSheet } from '../ui/PaperSheet'
import { SegmentedProgress } from '../ui/SegmentedProgress'
import { Tape } from '../ui/Tape'
import { textLinkClassName } from '../ui/TextLink'
import { LearnVersionError, learnQueries, useCabinetAchievements } from './api'
import { useCourse } from './CoursePage'
import { dayKey, displayDate } from './dates'
import { LearnSkeleton } from './LearnSkeleton'
import styles from './learn.module.scss'
import { LearnLink } from './navigation'
import { PlacementResultView } from './PlacementResultView'
import { PlacementLevelScale, PlacementSkillIcon, placementCourseLevels } from './PlacementScale'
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
    const index = answers.filter(({ question }) => question.skill === part.skill).length
    return (
      <div data-placement-session="" data-learn-reload-deferred="">
        <header className={page.sessionHeader}>
          <div className={page.sessionInner}>
            <IconButton
              icon="close"
              label="Прервать тест"
              variant="secondary"
              onClick={() => setSession(undefined)}
            />
            <div className={page.sessionTitle}>
              <strong>Тест уровня</strong>
              <p>
                Часть {partIndex + 1} из {parts.length} · {learnPlacementSkillLabels[part.skill]}
                {question && ` · Вопрос ${index + 1} из ${partLength(part).max}`}
              </p>
            </div>
            <SegmentedProgress
              className={page.sessionProgress}
              label="Части теста"
              segments={parts.map(({ skill }) => learnPlacementSkillLabels[skill])}
              current={question ? partIndex : -1}
              completed={parts.map(
                (_, index) => index < partIndex || (index === partIndex && !question),
              )}
              showLabels
            />
          </div>
        </header>
        <div className={page.sessionBody}>
          {question ? (
            <QuestionView key={question.id} question={question} onAnswer={respond} />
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
    <section className={page.intro} aria-labelledby="learn-test-title">
      <div className={page.introLead}>
        <header className={page.introHeading}>
          <p className={student.eyebrow}>
            {course.title} · {lowest === highest ? lowest : `${lowest}–${highest}`}
          </p>
          <h1 id="learn-test-title" ref={heading} tabIndex={-1}>
            Тест <span>уровня</span>
          </h1>
          <p className={page.description}>
            Ответь на вопросы, чтобы узнать свой уровень и увидеть результат по каждой части.
          </p>
        </header>
        <section className={page.introParts} aria-labelledby="learn-test-parts">
          <h2 id="learn-test-parts" className={student.eyebrow}>
            {countRu(parts.length, ['часть', 'части', 'частей'])} теста
          </h2>
          <div className={page.folders}>
            {parts.map((part, index) => (
              <FolderCard
                key={part.skill}
                label={learnPlacementSkillLabels[part.skill]}
                value={<PlacementSkillIcon skill={part.skill} />}
                note={questionCount(partLength(part))}
                tone={partTones[index]}
                tilt={index % 2 ? 'right' : 'left'}
              />
            ))}
          </div>
        </section>
        <PaperSheet
          as="section"
          numbered
          className={page.instructions}
          aria-labelledby="learn-test-steps"
        >
          <Tape position="top-right" />
          <h2 id="learn-test-steps" className={student.eyebrow}>
            Как проходит тест
          </h2>
          <ol>
            <li>
              <strong>Ответь или пропусти.</strong> Если не знаешь ответ, нажми «Не знаю». Пропуск
              учитывается как неверный ответ.
            </li>
            <li>
              <strong>Сложность подстроится.</strong> По твоим ответам кабинет выбирает следующий
              вопрос из банка этой части.
            </li>
            <li>
              <strong>Пройди тест до конца.</strong> При обновлении страницы ответы текущей попытки
              сбрасываются.
            </li>
          </ol>
        </PaperSheet>
      </div>
      <aside className={page.introAside} aria-label="Начало теста">
        <PaperSheet rule="plain" className={page.startCard}>
          <Tape />
          <dl className={page.facts}>
            <dt>Вопросов</dt>
            <dd>{total.min === total.max ? total.min : `${total.min}–${total.max}`}</dd>
            <dt>Время</dt>
            <dd id="learn-test-duration">Около {duration(total.min, total.max)}</dd>
            <dt>Нужно</dt>
            <dd>{bank.some(({ audio }) => audio) ? 'Наушники или колонки' : 'Браузер'}</dd>
          </dl>
          <p className={page.noAccount}>
            <Icon name="check" /> Можно без регистрации
          </p>
          <Button
            variant="primary"
            size="large"
            aria-describedby="learn-test-duration"
            onClick={start}
          >
            Начать тест <Icon name="arrow-right" />
          </Button>
          {previous && (
            <div className={page.previous}>
              <p className={student.note}>Тест пройден {displayDate(previous.takenAt)}</p>
              <LearnLink
                className={textLinkClassName({ variant: 'action' })}
                to="/courses/$slug/test/result"
                params={{ slug: course.slug }}
              >
                Последний результат · {previous.level} <Icon name="arrow-right" />
              </LearnLink>
            </div>
          )}
        </PaperSheet>
        <figure className={cardClassName()} aria-label="Пример результата">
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
                <PlacementLevelScale levels={levels} level={level} compact />
                <strong className={page.skillLevel}>{level}</strong>
              </li>
            ))}
          </ul>
        </figure>
      </aside>
    </section>
  )
}

const partTones = [1, 2, 3, 4] as const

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
    <Card as="section">
      <h1 ref={heading} tabIndex={-1}>
        Часть «{learnPlacementSkillLabels[completed.skill]}» завершена
      </h1>
      <p>
        Дальше — {learnPlacementSkillLabels[next.skill].toLowerCase()}. {questionCount(length)},
        {' около '}
        {duration(length.max)}.
      </p>
      <p className={styles.muted}>Уровень по каждой части появится в конце теста.</p>
      <Button variant="primary" className={page.continue} onClick={onContinue}>
        Начать часть {number}
      </Button>
    </Card>
  )
}

function QuestionView({
  question,
  onAnswer,
}: {
  question: Question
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
    <section className={page.question} aria-labelledby={titleId}>
      <header className={page.questionHead}>
        <h1 ref={heading} id={titleId} tabIndex={-1}>
          {question.audio
            ? 'Прослушай и ответь'
            : question.passage
              ? 'Прочитай и ответь'
              : 'Выбери ответ'}
        </h1>
      </header>
      {(question.passage || question.audio) && (
        <div className={page.questionMaterial}>
          {question.passage && (
            <PaperSheet margin className={page.passage} lang="en">
              {question.passage}
            </PaperSheet>
          )}
          {question.audio && <PlacementAudio text={question.audio} />}
        </div>
      )}
      <form
        className={page.questionForm}
        onSubmit={(event) => {
          event.preventDefault()
          if (choice !== null) onAnswer(choice)
        }}
      >
        <ExerciseChoices
          ref={options}
          className={page.questionChoices}
          prompt={question.prompt}
          options={question.options}
          value={choice}
          onPick={setChoice}
          language="en"
          shortcuts
          letters
        />
        <div className={page.questionActions}>
          <Button size="large" onClick={() => onAnswer(null)}>
            Не знаю
          </Button>
          <Button type="submit" variant="primary" size="large" disabled={choice === null}>
            Ответить <Icon name="arrow-right" />
          </Button>
        </div>
        <span className={student.note}>
          Можно выбрать ответ цифрами 1–{question.options.length}
        </span>
      </form>
    </section>
  )
}

const wave = [10, 18, 31, 22, 15, 27, 39, 27, 33, 18, 23, 34, 40, 24, 18, 28, 36, 23, 15, 9]

function PlacementAudio({ text }: { text: string }) {
  return (
    <PaperSheet className={page.audio} margin>
      <Tape />
      <h2>
        <Icon name="headphones" /> Запись
      </h2>
      <ListenButton
        text={text}
        language={learnAudioLanguage}
        renderPlayer={({ label, playing, duration, toggle }) => (
          <div className={page.audioPlayer}>
            <Button
              variant="primary"
              icon={playing ? 'stop' : 'play'}
              size="large"
              className={page.audioButton}
              aria-label={label}
              onClick={toggle}
            />
            <svg
              width="200"
              height="44"
              viewBox="0 0 200 44"
              preserveAspectRatio="none"
              fill="none"
              stroke="currentColor"
              strokeWidth="4"
              strokeLinecap="round"
              aria-hidden="true"
            >
              {wave.map((height, index) => {
                const x = index * 10 + 5
                return <path key={x} d={`M${x} ${22 - height / 2}v${height}`} />
              })}
            </svg>
            {duration !== undefined && (
              <span>
                <span className="visually-hidden">Длительность записи </span>
                {Math.floor(duration / 60)}:{String(Math.floor(duration % 60)).padStart(2, '0')}
              </span>
            )}
          </div>
        )}
      />
      <p className={student.note}>
        Можно слушать сколько угодно раз. Текст записи покажем в разборе после теста.
      </p>
    </PaperSheet>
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
          <LearnLink
            to="/courses/$slug/test"
            params={{ slug: course.slug }}
            className={textLinkClassName({ variant: 'action' })}
          >
            Пройти тест уровня
          </LearnLink>
        )}
      </section>
    )
  return <PlacementResultView result={result} />
}
