import { type ExerciseResult, LessonPlayer } from '@averra/blocks/learn-player'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { type CourseOutline, LearnRequestError, learnQueries, type PublishedLesson } from './api'
import { useCourse } from './CoursePage'
import { dayKey } from './dates'
import styles from './learn.module.scss'
import { LearnLink } from './navigation'
import { completeLesson, lessonIsOpen } from './progress'
import { studentStore, useStudent } from './student-store'
import { LoadFailure, LockIcon, Meter, NotFound, Pending, usePageTitle } from './View'

export function LessonPage({ id }: { id: string }) {
  const course = useCourse()
  const { studentId } = useStudent()
  const unit = course.units.find((unit) => unit.lessons.some((entry) => entry.id === id))
  const entry = unit?.lessons.find((entry) => entry.id === id)
  const lesson = useQuery({
    ...learnQueries.lesson(course.slug, id, entry?.access === 'locked' ? studentId : undefined),
    enabled: Boolean(entry && (entry.access === 'free' || studentId)),
  })
  usePageTitle(entry?.title ?? 'Урок')
  if (!entry) return <NotFound />

  const locked =
    (entry.access === 'locked' && !studentId) ||
    (lesson.error instanceof LearnRequestError && lesson.error.status === 403)
  return (
    <div className={styles.stack}>
      <p className={styles.crumb}>
        <LearnLink to="/courses/$slug" params={{ slug: course.slug }}>
          {course.title}
        </LearnLink>
        {unit && ` / ${unit.title}`}
      </p>
      {locked ? (
        <section className={styles.panel}>
          <span className={styles.chip}>
            <LockIcon /> Закрытый урок
          </span>
          <h1>{entry.title}</h1>
          <p>Урок откроется, когда преподаватель даст доступ.</p>
          {!studentId && (
            <LearnLink to="/login" className={styles.button}>
              Войти в кабинет
            </LearnLink>
          )}
        </section>
      ) : lesson.error ? (
        <LoadFailure error={lesson.error} retry={() => void lesson.refetch()} />
      ) : !lesson.data || (lesson.isFetching && !lesson.isFetchedAfterMount) ? (
        <Pending />
      ) : (
        <LessonAttempt
          key={`${studentId ?? 'guest'}/${course.slug}/${id}`}
          course={course}
          lesson={lesson.data}
        />
      )}
    </div>
  )
}

function LessonAttempt({ course, lesson }: { course: CourseOutline; lesson: PublishedLesson }) {
  const [attempt, setAttempt] = useState(0)
  const [results, setResults] = useState<Record<string, ExerciseResult>>({})
  const [score, setScore] = useState<number>()
  const summary = useRef<HTMLHeadingElement>(null)
  const exercises = lesson.blocks.filter((block) => block.type === 'exercise')
  const statuses = exercises.map(({ props }) => results[props.id]?.status)
  const answered = statuses.filter((status) => status !== undefined).length
  const correct = statuses.filter((status) => status === 'correct').length
  const checked = statuses.filter((status) => status === 'correct' || status === 'incorrect').length

  useEffect(() => {
    if (score !== undefined) summary.current?.focus()
  }, [score])

  function finish() {
    if (score !== undefined || answered !== exercises.length) return
    const result = checked ? correct / checked : exercises.length ? 0 : 1
    studentStore.update((state) =>
      completeLesson(state, course, lesson, { correct, score: result }, dayKey()),
    )
    setScore(result)
  }

  if (score !== undefined) {
    const entries = course.units.flatMap((unit) => unit.lessons)
    const index = entries.findIndex((entry) => entry.id === lesson.id)
    const next = entries.slice(index + 1).find(lessonIsOpen)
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

  return (
    <div className={styles.lesson}>
      {exercises.length > 0 && (
        <Meter done={answered} total={exercises.length} label="Выполнено упражнений" />
      )}
      <LessonPlayer
        key={attempt}
        lesson={lesson}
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
      <div className={styles.row}>
        <button
          className={styles.primary}
          type="button"
          onClick={finish}
          disabled={answered !== exercises.length}
        >
          Завершить урок
        </button>
        {answered < exercises.length && (
          <span className={styles.muted}>Осталось упражнений: {exercises.length - answered}</span>
        )}
      </div>
    </div>
  )
}
