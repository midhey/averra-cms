import {
  ExerciseChoices,
  LearnAudioContext,
  LearnPlayerUi,
  ListenButton,
} from '@averra/blocks/learn-player'
import {
  countRu,
  LearnLevel,
  type LearnPlacementBank,
  learnAudioLanguage,
  learnPlacementSkillLabels,
  pluralRu,
} from '@averra/schema'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useId, useRef, useState } from 'react'
import { Button, IconButton } from '../ui/Button'
import { Card } from '../ui/Card'
import { HandNote } from '../ui/HandNote'
import { Icon } from '../ui/Icon'
import { PaperSheet } from '../ui/PaperSheet'
import { SegmentedProgress } from '../ui/SegmentedProgress'
import { Sticker } from '../ui/Sticker'
import { Tape } from '../ui/Tape'
import { textLinkClassName } from '../ui/TextLink'
import { LearnVersionError, learnQueries, useCabinetAchievements } from './api'
import { useCourse } from './CoursePage'
import { dayKey, displayDate } from './dates'
import { LearnSkeleton } from './LearnSkeleton'
import { lessonNotebook } from './LessonNotebook'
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
  // Вопросы уже загружены: неудачный фоновый запрос их не убирает, иначе пропали бы ответы
  // начатого теста. Ошибку показываем, только когда показывать нечего
  if (bank.error && !bank.data)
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
                часть {partIndex + 1} из {parts.length} · {learnPlacementSkillLabels[part.skill]}
                {question && ` · вопрос ${index + 1} из ${partLength(part).max}`}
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
  const examples = parts.map(({ skill, questions }) => {
    const available = levels.filter((level) =>
      questions.some((question) => question.level === level),
    )
    const options = available.length ? available : levels
    return { skill, level: options[Math.floor(options.length / 2)] ?? lowest }
  })
  const exampleLevel =
    levels.find((level) => examples.some((part) => part.level === level)) ?? lowest
  const lengths = parts.map(partLength)
  const perPart = lengths.every(
    ({ min, max }) => min === lengths[0]?.min && max === lengths[0]?.max,
  )
    ? lengths[0]
    : undefined
  return (
    <section className={page.intro} aria-labelledby="learn-test-title">
      <div className={page.introLead}>
        <header className={page.introHeading}>
          <HandNote>
            узнайте, с какого урока начать <span aria-hidden="true">✎</span>
          </HandNote>
          <h1 id="learn-test-title" ref={heading} tabIndex={-1}>
            Тест <span>уровня</span>
          </h1>
          <p className={page.description}>
            {partsWord(parts.length, true)}{' '}
            {pluralRu(parts.length, ['короткая часть', 'коротких части', 'коротких частей'])}.
            Вопросы подстраиваются под ваши ответы, а в конце будет уровень по каждой части и урок,
            с которого стоит начать.
          </p>
        </header>
        <section className={page.introParts} aria-labelledby="learn-test-parts">
          <h2 id="learn-test-parts" className={page.partsTitle}>
            {partsWord(parts.length)} {pluralRu(parts.length, ['часть', 'части', 'частей'])}
            {perPart && ` · по ${questionCount(perPart)}`}
          </h2>
          <ol className={page.folders}>
            {parts.map((part, index) => (
              <li key={part.skill} data-tone={partTones[index % partTones.length]}>
                <span className={page.partNumber} aria-hidden="true">
                  {index + 1}
                </span>
                <strong>{learnPlacementSkillLabels[part.skill]}</strong>
                <span>
                  {skillHints[part.skill]}
                  {part.skill === 'listening' && (
                    <>
                      {' '}
                      <PlacementSkillIcon skill={part.skill} />
                    </>
                  )}
                </span>
              </li>
            ))}
          </ol>
        </section>
        <PaperSheet
          as="section"
          rule="lined"
          numbered
          className={page.instructions}
          aria-labelledby="learn-test-steps"
          title={<span id="learn-test-steps">Как проходит тест</span>}
        >
          <ol>
            <li>
              <strong>Ответьте или пропустите.</strong> Не знаете — нажмите «Не знаю»: пропуск
              считается неверным ответом.
            </li>
            <li>
              <strong>Сложность подстроится.</strong> Следующий вопрос выбирается по вашим ответам.
            </li>
            <li>
              <strong>Пройдите до конца.</strong> Если обновить страницу, ответы текущей попытки
              сбросятся.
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
            <dd id="learn-test-duration">около {duration(total.min, total.max)}</dd>
            <dt>Нужно</dt>
            <dd>{bank.some(({ audio }) => audio) ? 'наушники или колонки' : 'только браузер'}</dd>
          </dl>
          <p className={page.noAccount}>
            <span aria-hidden="true">✓</span> Можно без регистрации
          </p>
          <Button
            variant="primary"
            size="xl"
            aria-describedby="learn-test-duration"
            onClick={start}
          >
            Начать тест <Icon name="chevron-right" />
          </Button>
          {previous && (
            <p className={page.previous}>
              Тест пройден {displayDate(previous.takenAt)} — уровень <b>{previous.level}</b>.{' '}
              <LearnLink
                className={textLinkClassName()}
                to="/courses/$slug/test/result"
                params={{ slug: course.slug }}
              >
                Посмотреть результат
              </LearnLink>
            </p>
          )}
        </PaperSheet>
        <figure className={page.example} aria-label="Пример результата">
          <figcaption className={page.exampleTitle}>Пример результата</figcaption>
          <PlacementLevelScale levels={levels} level={exampleLevel} />
          <HandNote size="small">«Ваш уровень — {exampleLevel}» + уровень каждой части</HandNote>
        </figure>
      </aside>
    </section>
  )
}

// Числа частей словами — как на макете: «Четыре части · по 8–12 вопросов»
function partsWord(count: number, capital = false) {
  const word = ['одна', 'две', 'три', 'четыре', 'пять', 'шесть'][count - 1] ?? String(count)
  return capital ? word.charAt(0).toLocaleUpperCase('ru') + word.slice(1) : word
}

// Что проверяет часть — подпись папки на макете
const skillHints: Record<keyof typeof learnPlacementSkillLabels, string> = {
  grammar: 'времена, артикли, порядок слов',
  vocabulary: 'слова и устойчивые фразы',
  reading: 'короткие тексты и вопросы к ним',
  listening: 'послушайте и ответьте',
}

// Цвета папок частей (макет): зелёная, жёлтая, розовая, четвёртая
const partTones = [3, 1, 2, 4] as const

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
  const section = useRef<HTMLElement>(null)
  useEffect(() => {
    heading.current?.focus()
    // Цифры слушает вопрос, а не окно: ответ выбирается, только когда фокус внутри вопроса
    const area = section.current
    if (!area) return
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
    area.addEventListener('keydown', chooseWithKey)
    return () => area.removeEventListener('keydown', chooseWithKey)
  }, [question.options.length])

  return (
    <section ref={section} className={page.question} aria-labelledby={titleId}>
      <header className={page.questionHead}>
        <h1 ref={heading} id={titleId} tabIndex={-1}>
          {question.audio
            ? 'прослушайте и ответьте'
            : question.passage
              ? 'прочитайте и ответьте'
              : 'выберите ответ'}
        </h1>
      </header>
      <Sticker tone={1} font="hand" tilt="left" className={page.questionHint} aria-hidden="true">
        не уверены — «Не знаю» честнее угадывания
      </Sticker>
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
        {/* Вариант-карточка — мастер ChoiceOption через слот плеера, а не переоформление снаружи */}
        <LearnPlayerUi value={lessonNotebook}>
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
            appearance="card"
          />
        </LearnPlayerUi>
        <div className={page.questionActions}>
          <Button size="large" onClick={() => onAnswer(null)}>
            Не знаю
          </Button>
          <Button type="submit" variant="primary" size="large" disabled={choice === null}>
            Ответить <Icon name="chevron-right" />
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
            <IconButton
              variant="primary"
              icon={playing ? 'stop' : 'play'}
              size="large"
              className={page.audioButton}
              label={label}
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
      <Card as="section">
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
      </Card>
    )
  return <PlacementResultView result={result} />
}
