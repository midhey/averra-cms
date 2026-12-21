import { pluralRu } from '@averra/schema'
import { Breadcrumbs } from '../ui/Breadcrumbs'
import { buttonClassName } from '../ui/Button'
import { HandNote } from '../ui/HandNote'
import { Icon } from '../ui/Icon'
import { PaperSheet } from '../ui/PaperSheet'
import { ProgressBar } from '../ui/ProgressBar'
import { SegmentedProgress } from '../ui/SegmentedProgress'
import { Tape } from '../ui/Tape'
import { TextLink } from '../ui/TextLink'
import type { CourseOutline } from './api'
import { CabinetHeading } from './CabinetHeading'
import styles from './CourseHeading.module.scss'
import { courseSegments } from './cabinet-courses'
import { LearnLink } from './navigation'
import {
  type courseStudy,
  lessonAttempt,
  lessonIsOpen,
  lessonsProgress,
  moduleResults,
  passScore,
} from './progress'
import type { CourseProgress } from './state-schema'

const meterForms = ['урока', 'уроков', 'уроков'] as const
type NextLesson = NonNullable<ReturnType<typeof courseStudy>['next']>

/**
 * Шапка программы курса — та же полоса в клетку, что у «Курсов» и «Прогресса», а не тёмная
 * карточка: страница курса не должна выпадать из тетради кабинета. Справа — лист с ближайшими
 * уроками
 */
export function CourseHeading({
  course,
  next,
  progress,
  started,
  reference,
}: {
  course: CourseOutline
  next: NextLesson | undefined
  progress: CourseProgress
  started: boolean
  /** Адрес справочника курса, если он есть */
  reference?: string | undefined
}) {
  const lessons = course.units.flatMap((unit) => unit.lessons)
  const current = next ? lessons.indexOf(next.lesson) : -1
  const start = Math.max(0, Math.min(current - 1, lessons.length - 4))
  const { done, total } = lessonsProgress(lessons, progress)
  const segments = courseSegments(moduleResults(course, progress))
  const nextLevel = course.modules.find(({ id }) => id === next?.unit.moduleId)?.level
  // Номер урока — сквозной по курсу, как в списке листа: lessonNumber считается внутри юнита
  const position = current + 1
  const action = started && next ? `Продолжить урок ${position}` : 'Начать курс'

  return (
    <CabinetHeading
      className={styles.heading}
      aside={
        next && (
          <PaperSheet
            className={styles.sheet}
            rule="plain"
            tilt="right"
            title={started ? 'Вы здесь' : 'С чего начать'}
            titleAside={
              <span className={styles.sheetCount}>
                урок {position} из {lessons.length}
              </span>
            }
          >
            <Tape position="top-right" />
            <ol
              // biome-ignore lint/a11y/noRedundantRoles: Safari без маркеров теряет семантику списка
              role="list"
              aria-label="Соседние уроки"
              start={start + 1}
              className={styles.lessons}
            >
              {lessons.slice(start, start + 4).map((lesson, index) => {
                const attempt = lessonAttempt(progress.lessons, lesson.id)
                const done = (attempt?.score ?? 0) >= passScore
                const active = lesson.id === next.lesson.id
                const locked = !done && !lessonIsOpen(lesson)
                return (
                  <li key={lesson.id} aria-current={active ? 'step' : undefined}>
                    <span className={styles.mark} data-done={done || undefined} aria-hidden="true">
                      {done && <Icon name="check" size={16} />}
                    </span>
                    <span className={styles.lessonTitle}>
                      <span aria-hidden="true">{start + index + 1}. </span>
                      {lesson.title}
                      {done && <span className="visually-hidden"> — пройден</span>}
                    </span>
                    {active && (
                      <HandNote as="span" size="small" className={styles.now}>
                        сейчас
                      </HandNote>
                    )}
                    {locked && <span className={styles.status}>Закрыт</span>}
                  </li>
                )
              })}
            </ol>
          </PaperSheet>
        )
      }
    >
      <Breadcrumbs
        className={styles.crumbs}
        items={[
          { label: 'Курсы', link: (props) => <LearnLink to="/courses" {...props} /> },
          { label: course.title },
        ]}
      />
      <HandNote>
        программа курса <span aria-hidden="true">✎</span>
      </HandNote>
      <h1>{course.title}</h1>
      {course.description && <p className={styles.lead}>{course.description}</p>}
      <div className={styles.meter}>
        {segments.length > 1 ? (
          <SegmentedProgress label="Пройдено по уровням курса" progress={segments} />
        ) : (
          <ProgressBar aria-label="Пройдено уроков курса" value={done} max={Math.max(1, total)} />
        )}
        <p>
          Пройдено {done} из {total} {pluralRu(total, meterForms)}
          {nextLevel && ` · уровень ${nextLevel}`}
        </p>
      </div>
      {(next || course.hasPlacement || reference) && (
        <div className={styles.actions}>
          {next && (
            <LearnLink
              to="/courses/$slug/lessons/$id"
              params={{ slug: course.slug, id: next.lesson.id }}
              className={buttonClassName({ variant: 'primary' })}
            >
              {action} <Icon name="arrow-right" />
            </LearnLink>
          )}
          {course.hasPlacement && (
            <LearnLink
              className={buttonClassName({ variant: next ? 'secondary' : 'primary' })}
              to="/courses/$slug/test"
              params={{ slug: course.slug }}
            >
              Тест уровня
            </LearnLink>
          )}
          {reference && (
            <TextLink variant="action" href={reference} className={styles.reference}>
              Справочник курса
            </TextLink>
          )}
        </div>
      )}
    </CabinetHeading>
  )
}
