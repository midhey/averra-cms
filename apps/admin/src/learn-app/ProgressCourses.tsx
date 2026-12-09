import { useId } from 'react'
import { Card } from '../ui/Card'
import { HandNote } from '../ui/HandNote'
import { SegmentedProgress } from '../ui/SegmentedProgress'
import { Stamp } from '../ui/Stamp'
import { textLinkClassName } from '../ui/TextLink'
import cabinet from './cabinet.module.scss'
import { type CabinetCourse, courseSegments } from './cabinet-courses'
import { displayDate } from './dates'
import { LearnLink } from './navigation'
import styles from './ProgressPage.module.scss'
import { isLevel, lessonsProgress, moduleResults } from './progress'

const actionLink = textLinkClassName({ variant: 'action' })

export function ProgressCourses({ view }: { view: CabinetCourse[] }) {
  if (!view.some(({ outline }) => outline)) return null
  return (
    <section className={cabinet.section} aria-labelledby="learn-course-results">
      <div className={styles.sectionHead}>
        <HandNote>по тетрадям</HandNote>
        <h2 id="learn-course-results">Результаты курсов</h2>
      </div>
      <div className={styles.results}>
        {view.map((entry) => (
          <CourseResult key={entry.course.slug} entry={entry} />
        ))}
      </div>
    </section>
  )
}

function CourseResult({ entry: { course, outline, progress, study } }: { entry: CabinetCourse }) {
  const titleId = useId()
  if (!outline) return null
  const { slug, title } = course
  const { done, total } = lessonsProgress(
    outline.units.flatMap(({ lessons }) => lessons),
    progress,
  )
  const started = Boolean(study?.lastStudiedAt)
  const completed = total > 0 && done === total
  const results = moduleResults(outline, progress)
  const segments = courseSegments(results)
  const next = study?.next
  return (
    <Card
      as="article"
      className={styles.result}
      aria-labelledby={titleId}
      data-new={!started || undefined}
      data-complete={completed || undefined}
    >
      <header className={styles.resultHead}>
        <h3 id={titleId}>{title}</h3>
        {completed && (
          <Stamp size="small" label="Курс пройден на 100%">
            100%
          </Stamp>
        )}
      </header>
      {started ? (
        <p className={cabinet.muted}>
          {completed && study?.lastStudiedAt && (
            <>
              Пройден <time dateTime={study.lastStudiedAt}>{displayDate(study.lastStudiedAt)}</time>{' '}
              ·{' '}
            </>
          )}
          {done} из {total} уроков
        </p>
      ) : (
        <p className={cabinet.muted}>
          {total ? 'Курс ещё не начат.' : 'Уроки пока не опубликованы.'}
        </p>
      )}
      {progress.placement && (
        <LearnLink className={actionLink} to="/courses/$slug/test/result" params={{ slug }}>
          Результат теста · {progress.placement.level}
        </LearnLink>
      )}
      {completed ? (
        <LearnLink className={actionLink} to="/courses/$slug/certificate" params={{ slug }}>
          Сертификат курса
        </LearnLink>
      ) : (
        !started &&
        next && (
          <LearnLink
            className={actionLink}
            to="/courses/$slug/lessons/$id"
            params={{ slug, id: next.lesson.id }}
          >
            Начать первый урок
          </LearnLink>
        )
      )}
      {started && segments.length > 0 && (
        <SegmentedProgress
          className={styles.levels}
          label={`Уровни и модули курса «${title}»`}
          progress={segments}
          showLabels
        />
      )}
      {/* Сертификаты уровня могут быть в старом импорте без попыток отдельных уроков. */}
      {(started || Object.keys(progress.certificates).length > 0) && results.length > 0 && (
        <table className={styles.modules} aria-label={`Модули курса «${title}»`}>
          <thead>
            <tr>
              <th scope="col">Модуль</th>
              <th scope="col">Уроки</th>
              <th scope="col">Лучший результат</th>
              <th scope="col">Сертификат</th>
            </tr>
          </thead>
          <tbody>
            {results.map(({ module, title, done, total, best }) => {
              const level = module && isLevel(module) ? module.level : undefined
              return (
                <tr key={module?.id ?? ''}>
                  <th scope="row">{title}</th>
                  <td>
                    {done} / {total}
                  </td>
                  <td>{best === undefined ? '—' : `${Math.round(best * 100)}%`}</td>
                  <td>
                    {module && level && progress.certificates[module.id] ? (
                      <LearnLink
                        className={actionLink}
                        to="/courses/$slug/certificate/$moduleId"
                        params={{ slug, moduleId: module.id }}
                      >
                        Сертификат {level}
                      </LearnLink>
                    ) : level && total > 0 ? (
                      'После всех уроков'
                    ) : (
                      '—'
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
    </Card>
  )
}
