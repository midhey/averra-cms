import { type ExerciseResult, LessonPlayer } from '@averra/blocks/learn-player'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { Icon } from '../ui/Icon'
import {
  type CourseOutline,
  LearnRequestError,
  LearnVersionError,
  learnQueries,
  type PublishedLesson,
} from './api'
import { useCourse } from './CoursePage'
import { dayKey } from './dates'
import { LearnSkeleton } from './LearnSkeleton'
import styles from './learn.module.scss'
import { LearnLink, tutorFormUrl } from './navigation'
import { offersForUnit, PurchasePanel } from './PurchasePanel'
import { completeLesson, courseHasVocabulary, lessonIsOpen } from './progress'
import { studentStore, useStudent } from './student-store'
import { CabinetUpdate, LoadFailure, LockIcon, Meter, NotFound, usePageTitle } from './View'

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
  const lesson = useQuery({
    ...learnQueries.lesson(course.slug, id, entry?.access === 'locked' ? studentId : undefined),
    enabled: Boolean(entry && (entry.access === 'free' || studentId)),
  })
  usePageTitle(entry?.title ?? 'Урок')
  if (!unit || !entry) return <NotFound />

  const locked =
    (entry.access === 'locked' && !studentId) ||
    (lesson.error instanceof LearnRequestError && lesson.error.status === 403)
  const tutor = tutorFormUrl(course.tutorFormPath, site?.siteUrl)
  if (locked) {
    const module = course.modules.find(({ id }) => id === unit.moduleId)
    return (
      <div className={styles.stack}>
        <header className={styles.lockedIntro}>
          <nav className={styles.crumb} aria-label="Хлебные крошки">
            <LearnLink to="/courses/$slug" params={{ slug: course.slug }}>
              {course.title}
            </LearnLink>
            {module && (
              <>
                <Icon name="chevron-right" size={14} />
                <span>{module.title}</span>
              </>
            )}
          </nav>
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
          <section className={styles.panel}>
            <p>Урок откроется, когда преподаватель даст доступ.</p>
            <div className={styles.row}>
              {!studentId && (
                <LearnLink
                  to="/login"
                  className={styles.button}
                  search={{ next: `/courses/${course.slug}/lessons/${id}` }}
                >
                  Войти в кабинет
                </LearnLink>
              )}
              {tutor && (
                <a className={styles.primary} href={tutor}>
                  Попросить доступ у преподавателя <Icon name="external" />
                </a>
              )}
            </div>
          </section>
        )}
      </div>
    )
  }
  const incompatible = lesson.error instanceof LearnVersionError
  if (lesson.error && (!incompatible || !lesson.data))
    return <LoadFailure error={lesson.error} retry={() => void lesson.refetch()} />
  if (!lesson.data || (lesson.isFetching && !lesson.isFetchedAfterMount))
    return <LearnSkeleton view="lesson" />
  return (
    <>
      {incompatible && <CabinetUpdate />}
      <LessonAttempt
        key={`${studentId ?? 'guest'}/${course.slug}/${id}`}
        course={course}
        lesson={lesson.data}
        context={`Юнит ${unitIndex + 1} · Урок ${lessonIndex + 1}`}
      />
    </>
  )
}

function LessonTop({
  course,
  answered = 0,
  total = 0,
}: {
  course: CourseOutline
  answered?: number
  total?: number
}) {
  return (
    <header className={styles.lessonTop}>
      <LearnLink to="/courses/$slug" params={{ slug: course.slug }} className={styles.lessonBack}>
        <Icon name="chevron-left" />
        {course.title}
      </LearnLink>
      {total > 0 && (
        <Meter done={answered} total={total} label="Выполнено упражнений" suffix="упражнений" />
      )}
    </header>
  )
}

function LessonAttempt({
  course,
  lesson,
  context,
}: {
  course: CourseOutline
  lesson: PublishedLesson
  context: string
}) {
  const [attempt, setAttempt] = useState(0)
  const [results, setResults] = useState<Record<string, ExerciseResult>>({})
  const [score, setScore] = useState<number>()
  const summary = useRef<HTMLHeadingElement>(null)
  const exercises = lesson.blocks.filter((block) => block.type === 'exercise')
  const answeredIds = exercises
    .map(({ props }) => props.id)
    .filter((id) => Object.hasOwn(results, id))
  const statuses = answeredIds.map((id) => results[id]?.status)
  const correct = statuses.filter((status) => status === 'correct').length
  const checked = statuses.filter((status) => status === 'correct' || status === 'incorrect').length
  const entries = course.units.flatMap((unit) => unit.lessons)
  const index = entries.findIndex((entry) => entry.id === lesson.id)
  const previous = entries.slice(0, index).findLast(lessonIsOpen)
  const next = entries.slice(index + 1).find(lessonIsOpen)

  useEffect(() => {
    if (score !== undefined) summary.current?.focus()
  }, [score])

  function finish() {
    if (score !== undefined || answeredIds.length !== exercises.length) return
    const result = checked ? correct / checked : exercises.length ? 0 : 1
    studentStore.update((state) =>
      completeLesson(state, course, lesson, { correct, score: result }, dayKey()),
    )
    setScore(result)
  }

  if (score !== undefined) {
    return (
      <section className={styles.panel}>
        <h1 ref={summary} tabIndex={-1}>
          Урок завершён
        </h1>
        <p className={styles.score}>{Math.round(score * 100)}%</p>
        <p>
          {lesson.title}.{' '}
          {exercises.length
            ? `Верно: ${correct} из ${checked} проверенных ответов.`
            : 'Материал изучен.'}
        </p>
        <div className={styles.row}>
          {next && (
            <LearnLink
              to="/courses/$slug/lessons/$id"
              params={{ slug: course.slug, id: next.id }}
              className={styles.primary}
            >
              Следующий открытый урок
            </LearnLink>
          )}
          <LearnLink to="/courses/$slug" params={{ slug: course.slug }} className={styles.button}>
            К оглавлению
          </LearnLink>
          <button
            className={styles.button}
            type="button"
            onClick={() => {
              setScore(undefined)
              setResults({})
              setAttempt(attempt + 1)
            }}
          >
            Повторить урок
          </button>
        </div>
      </section>
    )
  }

  // На широком экране ответ пишут прямо в конспекте, ещё до перехода в режим тренировки.
  return (
    <div className={styles.lesson} data-learn-reload-deferred={exercises.length > 0 || undefined}>
      <LessonTop course={course} answered={answeredIds.length} total={exercises.length} />
      <LessonPlayer
        key={attempt}
        lesson={lesson}
        language={
          course.exerciseSets.includes('language') || courseHasVocabulary(course) ? undefined : 'ru'
        }
        study={{ context, answered: answeredIds, finishId: 'learn-finish-lesson' }}
        onChecked={(result) => {
          setResults((previous) => ({ ...previous, [result.exerciseId]: result }))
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
      <div className={styles.lessonEnd}>
        <div className={styles.row}>
          <button
            className={styles.primary}
            type="button"
            id="learn-finish-lesson"
            onClick={finish}
            disabled={answeredIds.length !== exercises.length}
          >
            Завершить урок
          </button>
          {answeredIds.length < exercises.length && (
            <span className={styles.muted}>
              Осталось упражнений: {exercises.length - answeredIds.length}
            </span>
          )}
        </div>
        {(previous || next) && (
          <nav className={styles.lessonNeighbors} aria-label="Соседние уроки">
            {previous && (
              <LearnLink
                className={styles.button}
                to="/courses/$slug/lessons/$id"
                params={{ slug: course.slug, id: previous.id }}
              >
                <span>← Предыдущий урок</span>
                <span>{previous.title}</span>
              </LearnLink>
            )}
            {next && (
              <LearnLink
                className={styles.primary}
                to="/courses/$slug/lessons/$id"
                params={{ slug: course.slug, id: next.id }}
              >
                <span>Следующий урок →</span>
                <span>{next.title}</span>
              </LearnLink>
            )}
          </nav>
        )}
      </div>
    </div>
  )
}
