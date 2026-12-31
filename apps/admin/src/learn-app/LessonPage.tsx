import {
  type ExerciseResult,
  exerciseRevision,
  LearnPlayerUi,
  type LessonNavigation,
  LessonPlayer,
} from '@averra/blocks/learn-player'
import { type LearnLevel, learnAudioLanguage } from '@averra/schema'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { Breadcrumbs } from '../ui/Breadcrumbs'
import { buttonClassName } from '../ui/Button'
import { Card } from '../ui/Card'
import { Icon } from '../ui/Icon'
import { focusScreenHeading } from '../ui/route-focus'
import {
  type CourseOutline,
  LearnRequestError,
  LearnVersionError,
  learnQueries,
  type PublishedLesson,
  readLesson,
  useCabinetAchievements,
} from './api'
import { useCourse } from './CoursePage'
import { dayKey } from './dates'
import { LearnSkeleton } from './LearnSkeleton'
import { LessonFrame } from './LessonFrame'
import { LessonHelp, lessonNotebook, PracticeSummary } from './LessonNotebook'
import { type LessonOutcome, LessonSummary } from './LessonSummary'
import styles from './learn.module.scss'
import notebook from './lesson.module.scss'
import { LearnLink, tutorFormUrl } from './navigation'
import { offersForUnit, PurchasePanel } from './PurchasePanel'
import { completeLesson, courseHasVocabulary, isLevel, lessonIsOpen, xp } from './progress'
import { dueQueue } from './srs'
import { studentStore, useStudent } from './student-store'
import { CabinetUpdate, LoadFailure, LockIcon, NotFound, usePageTitle } from './View'
import { rememberLessonWordAudio } from './vocab-audio'

export function LessonPage({ id }: { id: string }) {
  const course = useCourse()
  const { studentId } = useStudent()
  const { data: site } = useQuery(learnQueries.theme)
  const sales = useQuery(learnQueries.products(course.slug, Boolean(site?.salesEnabled)))
  const products = site?.salesEnabled ? sales.data : undefined
  const unitIndex = course.units.findIndex((unit) => unit.lessons.some((entry) => entry.id === id))
  const unit = course.units[unitIndex]
  const lessonIndex = unit?.lessons.findIndex((entry) => entry.id === id) ?? -1
  const entry = unit?.lessons[lessonIndex]
  const viewer = entry?.access === 'locked' ? studentId : undefined
  const lesson = useQuery({
    ...learnQueries.lesson(course.slug, id, viewer),
    enabled: Boolean(entry && (entry.access === 'free' || studentId)),
  })
  usePageTitle(entry?.title ?? 'Урок')
  if (!unit || !entry)
    return (
      <LessonFrame slug={course.slug} title="Урок">
        <NotFound />
      </LessonFrame>
    )

  const locked =
    (entry.access === 'locked' && !studentId) ||
    (lesson.error instanceof LearnRequestError && lesson.error.status === 403)
  const tutor = tutorFormUrl(course.tutorFormPath, site?.siteUrl)
  const module = course.modules.find(({ id }) => id === unit.moduleId)
  const level = module && isLevel(module) ? module.level : undefined
  if (locked) {
    return (
      <LessonFrame slug={course.slug} title={entry.title} level={level}>
        <header className={styles.lockedIntro}>
          <Breadcrumbs
            current={false}
            items={[
              {
                label: course.title,
                link: (props) => (
                  <LearnLink to="/courses/$slug" params={{ slug: course.slug }} {...props} />
                ),
              },
              ...(module ? [{ label: module.title }] : []),
            ]}
          />
          <p className={styles.muted}>
            <LockIcon /> Урок закрыт
          </p>
          <h1>{entry.title}</h1>
          <p className={styles.muted}>
            Юнит {unitIndex + 1} · {unit.title}
          </p>
        </header>
        {site?.salesEnabled && sales.isPending ? (
          <p role="status">Загружаем варианты доступа…</p>
        ) : sales.error instanceof LearnVersionError ? (
          <CabinetUpdate />
        ) : products && offersForUnit(products, unit).length > 0 ? (
          <PurchasePanel
            key={id}
            course={course}
            products={products}
            unit={unit}
            lessonId={id}
            tutor={tutor}
          />
        ) : (
          <Card as="section">
            <p>Урок откроется, когда преподаватель даст доступ.</p>
            <div className={styles.row}>
              {!studentId && (
                <LearnLink
                  to="/login"
                  className={buttonClassName()}
                  search={{ next: `/courses/${course.slug}/lessons/${id}` }}
                >
                  Войти в кабинет
                </LearnLink>
              )}
              {tutor && (
                <a className={buttonClassName({ variant: 'primary' })} href={tutor}>
                  Попросить доступ у преподавателя <Icon name="external" />
                </a>
              )}
            </div>
          </Card>
        )}
      </LessonFrame>
    )
  }
  const incompatible = lesson.error instanceof LearnVersionError
  // Урок уже на экране: неудачная фоновая перезагрузка (раз в 5 минут) его не убирает — иначе
  // пропали бы ответы начатой попытки. Ошибку показываем, только когда показывать нечего
  if (lesson.error && !lesson.data)
    return (
      <LessonFrame slug={course.slug} title={entry.title} level={level}>
        <LoadFailure error={lesson.error} retry={() => void lesson.refetch()} />
      </LessonFrame>
    )
  if (!lesson.data || (lesson.isFetching && !lesson.isFetchedAfterMount))
    return (
      <LessonFrame slug={course.slug} title={entry.title} level={level}>
        <LearnSkeleton view="lesson" />
      </LessonFrame>
    )
  return (
    <>
      {incompatible && <CabinetUpdate />}
      <LessonAttempt
        key={`${studentId ?? 'guest'}/${course.slug}/${id}`}
        course={course}
        lesson={lesson.data}
        viewer={viewer}
        level={level}
      />
    </>
  )
}

// На плохой связи запрос может висеть минуту, а ученик уже нажал «Завершить»: дольше не ждём
// и засчитываем загруженную редакцию, как без сети
const freshLessonWaitMs = 3_000

function settledWithin<T>(request: Promise<T>, ms: number) {
  let timer: number | undefined
  const late = new Promise<undefined>((resolve) => {
    timer = window.setTimeout(resolve, ms)
  })
  return Promise.race([request, late]).finally(() => window.clearTimeout(timer))
}

function LessonAttempt({
  course,
  lesson,
  viewer,
  level,
}: {
  course: CourseOutline
  lesson: PublishedLesson
  viewer: string | undefined
  level?: (typeof LearnLevel.options)[number] | undefined
}) {
  const achievements = useCabinetAchievements()
  const [checks, setChecks] = useState<Record<string, ExerciseResult>>({})
  const [outcome, setOutcome] = useState<LessonOutcome>()
  const exercises = lesson.blocks.filter((block) => block.type === 'exercise')
  // Урок могли опубликовать заново посреди попытки: засчитываем ответы только на нынешние задания
  const results = Object.fromEntries(
    exercises.flatMap(({ props }) => {
      const result = checks[exerciseRevision(props)]
      return result ? [[props.id, result]] : []
    }),
  )
  const answeredIds = exercises
    .map(({ props }) => props.id)
    .filter((id) => Object.hasOwn(results, id))
  const statuses = answeredIds.map((id) => results[id]?.status)
  const correct = statuses.filter((status) => status === 'correct').length
  const checked = statuses.filter((status) => status === 'correct' || status === 'incorrect').length
  const entries = course.units.flatMap((unit) =>
    unit.lessons.map((entry) => ({ ...entry, unit: unit.title })),
  )
  const index = entries.findIndex((entry) => entry.id === lesson.id)
  const previous = entries.slice(0, index).findLast(lessonIsOpen)
  const next = entries.slice(index + 1).find(lessonIsOpen)
  const language =
    course.exerciseSets.includes('language') || courseHasVocabulary(course)
      ? learnAudioLanguage
      : 'ru'

  useEffect(() => {
    if (lesson.access === 'free') rememberLessonWordAudio(lesson)
  }, [lesson])

  const client = useQueryClient()
  const finishing = useRef(false)
  // Пока урок перечитывается, кнопка показывает ожидание: на плохой связи это до трёх секунд
  const [rereading, setRereading] = useState(false)
  useEffect(
    () => () => {
      finishing.current = false
    },
    [],
  )

  async function finish(steps: LessonNavigation['steps']) {
    if (outcome || finishing.current || answeredIds.length !== exercises.length) return
    finishing.current = true
    if (navigator.onLine) {
      setRereading(true)
      // При обрыве связи ученик должен по-прежнему закончить загруженный урок офлайн.
      const fresh = await settledWithin(
        readLesson(course.slug, lesson.id, viewer).catch(() => undefined),
        freshLessonWaitMs,
      )
      if (!finishing.current) return
      setRereading(false)
      if (fresh) {
        const current = fresh.blocks.filter((block) => block.type === 'exercise')
        const answered = new Set(exercises.map(({ props }) => exerciseRevision(props)))
        if (
          current.length !== exercises.length ||
          current.some(({ props }) => !answered.has(exerciseRevision(props)))
        ) {
          // Фоновый запрос мог начаться до перепубликации и вернуть старый урок позже.
          const { queryKey } = learnQueries.lesson(course.slug, lesson.id, viewer)
          void client.cancelQueries({ queryKey })
          client.setQueryData(queryKey, fresh)
          finishing.current = false
          return
        }
      }
    }
    const score = checked ? correct / checked : exercises.length ? 0 : 1
    const today = dayKey()
    let summary: LessonOutcome | undefined
    studentStore.update((state) => {
      const completed = completeLesson(
        state,
        course,
        lesson,
        { correct, score },
        today,
        achievements,
      )
      summary = {
        score,
        correct,
        checked,
        exerciseCount: exercises.length,
        xp: completed.xp - state.xp,
        dailyXp: completed.activity[today] ?? 0,
        dailyGoal: completed.dailyGoal,
        wordsAdded: Object.keys(completed.vocab).length - Object.keys(state.vocab).length,
        reviewCount: dueQueue(completed.vocab, today).length,
        awards: achievements.filter(
          ({ id }) => !state.achievements[id] && completed.achievements[id],
        ),
        steps: steps.map(({ id }) => ({ id, done: true })),
      }
      return completed
    })
    if (lesson.access === 'locked') rememberLessonWordAudio(lesson)
    setOutcome(summary)
  }

  if (outcome) {
    return (
      <LessonSummary
        slug={course.slug}
        title={lesson.title}
        level={level}
        outcome={outcome}
        next={next}
        neighbors={<LessonNeighbors slug={course.slug} previous={previous} />}
        repeat={() => {
          finishing.current = false
          setOutcome(undefined)
          setChecks({})
          // Итог урока с нажатой кнопкой исчезает: фокус — на заголовок урока, а не на body
          window.setTimeout(() => focusScreenHeading(document.getElementById('learn-content')), 0)
        }}
      />
    )
  }

  return (
    <LearnPlayerUi value={lessonNotebook}>
      <LessonPlayer
        lesson={lesson}
        language={language}
        study={{
          context: lesson.title,
          answered: answeredIds,
          practiceSummary: (ids) => <PracticeSummary ids={ids} results={results} />,
          frame: (player, navigation) => (
            <LessonFrame
              slug={course.slug}
              title={lesson.title}
              level={level}
              xp={correct * xp.exercise}
              controls={{
                navigation,
                remaining: exercises.length - answeredIds.length,
                finish: () => finish(navigation.steps),
                finishing: rereading,
              }}
              deferReload={exercises.length > 0}
            >
              <div className={notebook.step}>
                {player}
                <LessonHelp
                  blocks={lesson.blocks}
                  referenceSlug={lesson.referenceSlug}
                  language={language}
                />
              </div>
              <LessonNeighbors slug={course.slug} previous={previous} next={next} />
            </LessonFrame>
          ),
        }}
        onChecked={(result, exercise) => {
          setChecks((previous) => ({ ...previous, [exerciseRevision(exercise)]: result }))
          if (result.status !== 'skipped')
            studentStore.update(
              (state) => state,
              [
                {
                  id: crypto.randomUUID(),
                  course: course.slug,
                  lesson: lesson.id,
                  exercise: result.exerciseId,
                  answer: result.answer,
                  correct: result.status === 'correct',
                  answeredAt: new Date().toISOString(),
                },
              ],
            )
        }}
      />
    </LearnPlayerUi>
  )
}

type LessonLink = { id: string; title: string }

/**
 * Соседние открытые уроки: перейти к другому уроку можно, не закрывая этот. Ссылки тихие, чтобы
 * не спорить с кнопкой «Дальше» внизу урока
 */
function LessonNeighbors({
  slug,
  previous,
  next,
}: {
  slug: string
  previous?: LessonLink | undefined
  next?: LessonLink | undefined
}) {
  if (!previous && !next) return null
  return (
    <nav className={styles.lessonNeighbors} aria-label="Соседние уроки">
      {previous && (
        <LearnLink
          to="/courses/$slug/lessons/$id"
          params={{ slug, id: previous.id }}
          rel="prev"
          className={styles.neighbor}
        >
          <span>
            <Icon name="chevron-left" size={16} /> Предыдущий урок
          </span>
          <span>{previous.title}</span>
        </LearnLink>
      )}
      {next && (
        <LearnLink
          to="/courses/$slug/lessons/$id"
          params={{ slug, id: next.id }}
          rel="next"
          data-next=""
          className={styles.neighbor}
        >
          <span>
            Следующий урок <Icon name="chevron-right" size={16} />
          </span>
          <span>{next.title}</span>
        </LearnLink>
      )}
    </nav>
  )
}
