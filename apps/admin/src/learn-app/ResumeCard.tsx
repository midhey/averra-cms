import { pluralRu } from '@averra/schema'
import { useId } from 'react'
import { buttonClassName } from '../ui/Button'
import { Icon } from '../ui/Icon'
import type { CourseOutline } from './api'
import styles from './learn.module.scss'
import { LearnLink } from './navigation'
import {
  type courseStudy,
  lessonAttempt,
  lessonIsOpen,
  lessonsProgress,
  passScore,
} from './progress'
import type { CourseProgress } from './state-schema'
import page from './student.module.scss'
import { Meter } from './View'

const meterForms = ['урока', 'уроков', 'уроков'] as const
type NextLesson = NonNullable<ReturnType<typeof courseStudy>['next']>
type ResumeCardProps = {
  course: CourseOutline
  progress: CourseProgress
  started: boolean
  next?: NextLesson
  overview?: boolean
}

export function ResumeCard({ course, next, progress, started, overview }: ResumeCardProps) {
  const titleId = useId()
  const lessons = course.units.flatMap((unit) => unit.lessons)
  const current = next ? lessons.indexOf(next.lesson) : -1
  const start = Math.max(0, Math.min(current - 1, lessons.length - 4))
  const action = started
    ? `Продолжить урок${overview && next ? ` ${next.lessonNumber}` : ''}`
    : overview
      ? 'Начать курс'
      : 'Начать первый урок'

  return (
    <section className={styles.resume} aria-labelledby={titleId}>
      <div className={styles.resumeMain}>
        {overview ? (
          <div className={page.head}>
            <p className={styles.eyebrow}>Программа курса</p>
            <h1 id={titleId}>{course.title}</h1>
            {course.description && <p className={styles.resumeDescription}>{course.description}</p>}
          </div>
        ) : (
          <>
            {next && <p className={styles.eyebrow}>{started ? 'Продолжить' : 'Начать курс'}</p>}
            <div>
              <h2 id={titleId}>{next?.lesson.title ?? course.title}</h2>
              {next && (
                <p className={styles.resumeContext}>
                  {course.title} · Юнит {next.unitNumber} «{next.unit.title}»
                </p>
              )}
            </div>
            {started && course.cabinetResume && (
              <p className={styles.resumeContext}>{course.cabinetResume}</p>
            )}
          </>
        )}
        <Meter
          {...lessonsProgress(lessons, progress)}
          label="Пройдено уроков курса"
          suffix={pluralRu(lessons.length, meterForms)}
          tone="inverse"
          size="thin"
        />
        {(next || !overview || course.hasPlacement) && (
          <div className={styles.row}>
            {next && (
              <LearnLink
                to="/courses/$slug/lessons/$id"
                params={{ slug: course.slug, id: next.lesson.id }}
                className={buttonClassName({ variant: 'inverse' })}
              >
                {action} <Icon name="arrow-right" />
              </LearnLink>
            )}
            {!next && !overview && (
              <LearnLink
                to="/courses/$slug"
                params={{ slug: course.slug }}
                className={buttonClassName({ variant: 'inverse' })}
              >
                К программе курса <Icon name="arrow-right" />
              </LearnLink>
            )}
            {overview && course.hasPlacement && (
              <LearnLink
                className={buttonClassName({ variant: next ? 'outline' : 'inverse' })}
                to="/courses/$slug/test"
                params={{ slug: course.slug }}
              >
                Тест уровня
              </LearnLink>
            )}
          </div>
        )}
      </div>
      {next && (
        <ol
          // biome-ignore lint/a11y/noRedundantRoles: Safari без маркеров теряет семантику списка
          role="list"
          aria-label="Соседние уроки"
          start={start + 1}
          className={styles.resumeLessons}
        >
          {lessons.slice(start, start + 4).map((lesson, index) => {
            const attempt = lessonAttempt(progress.lessons, lesson.id)
            const done = (attempt?.score ?? 0) >= passScore
            const active = lesson.id === next.lesson.id
            const locked = !done && !lessonIsOpen(lesson)
            return (
              <li key={lesson.id} aria-current={active ? 'step' : undefined}>
                <span
                  className={styles.resumeMark}
                  data-done={done || undefined}
                  aria-hidden="true"
                >
                  {done && <Icon name="check" size={20} />}
                </span>
                <span className={styles.resumeLessonTitle}>
                  <span aria-hidden="true">{start + index + 1}. </span>
                  {lesson.title}
                  {done && <span className="visually-hidden"> — пройден</span>}
                </span>
                {active && (
                  <span className={styles.resumeStatus} aria-hidden="true">
                    Сейчас
                  </span>
                )}
                {locked && <span className={styles.resumeStatus}>Закрыт</span>}
              </li>
            )
          })}
        </ol>
      )}
    </section>
  )
}
