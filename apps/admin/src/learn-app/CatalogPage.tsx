import { countRu, formatLearnPrice } from '@averra/schema'
import { useQuery } from '@tanstack/react-query'
import { useId } from 'react'
import { AchievementIcon } from '../ui/AchievementIcon'
import { Icon } from '../ui/Icon'
import { type CatalogCourse, type CourseOutline, LearnRequestError, learnQueries } from './api'
import { CourseCover } from './CourseCover'
import { useCabinetCourses } from './cabinet-courses'
import { dayKey } from './dates'
import { CatalogSkeleton } from './LearnSkeleton'
import styles from './learn.module.scss'
import { LearnLink, tutorFormUrl } from './navigation'
import { offersForUnit } from './PurchasePanel'
import { courseHasVocabulary, isLevel, lessonIsOpen, lessonsProgress, liveStreak } from './progress'
import { ResumeCard } from './ResumeCard'
import { dueQueue } from './srs'
import type { CourseProgress } from './state-schema'
import page from './student.module.scss'
import { useStudent } from './student-store'
import { LoadFailure, LockIcon, Meter, usePageTitle } from './View'

const lessonForms = ['урок', 'урока', 'уроков'] as const
const courseStates = { started: 'Идёт', completed: 'Пройден', new: 'Не начат' } as const

export function CatalogPage() {
  usePageTitle('Курсы')
  const { data: site } = useQuery(learnQueries.theme)
  const { state, studentId } = useStudent()
  const { courses, catalog, view } = useCabinetCourses(state, studentId)
  const hasVocabulary = catalog.some(courseHasVocabulary)
  const resume = view
    .filter(({ study }) => study?.lastStudiedAt && study.next)
    .sort((a, b) => (b.study?.lastStudiedAt ?? '').localeCompare(a.study?.lastStudiedAt ?? ''))[0]
  const first = view[0]
  const firstLesson = first?.outline?.units.find(({ lessons }) => lessons.length > 0)?.lessons[0]
  const start = firstLesson && first?.study?.next?.lesson === firstLesson ? first : undefined
  const featured = resume ?? start
  const next = featured?.study?.next
  const placement = catalog.find(({ hasPlacement }) => hasPlacement)
  const tutor = catalog.find(({ tutorFormPath }) => tutorFormPath)
  const tutorUrl = tutorFormUrl(tutor?.tutorFormPath, site?.siteUrl)
  const today = dayKey()
  const due = dueQueue(state.vocab, today).length

  if (courses.isPending) return <CatalogSkeleton />

  return (
    <div className={styles.home}>
      <header className={page.head}>
        <p className={page.eyebrow}>{first?.course.cabinetIntro ?? 'Учись в своём темпе'}</p>
        <h1>Мои курсы</h1>
      </header>

      {featured?.outline && next && (
        <ResumeCard
          course={featured.outline}
          next={next}
          progress={featured.progress}
          started={Boolean(resume)}
        />
      )}

      <section className={page.section} aria-labelledby="learn-courses">
        <div className={page.sectionHead}>
          <h2 id="learn-courses">Все курсы</h2>
          {view.length > 0 && (
            <p className={styles.muted}>{countRu(view.length, ['курс', 'курса', 'курсов'])}</p>
          )}
        </div>
        {courses.error ? (
          courses.error instanceof LearnRequestError && courses.error.status === 404 ? (
            <p role="status">Курсы пока недоступны.</p>
          ) : (
            <LoadFailure error={courses.error} retry={() => void courses.refetch()} />
          )
        ) : view.length === 0 ? (
          <p>Курсы пока не опубликованы.</p>
        ) : (
          <div className={styles.courseGrid}>
            {view.map(({ course, outline, progress, study }) => (
              <CourseCard
                key={course.slug}
                course={course}
                outline={outline}
                progress={progress}
                started={Boolean(study?.lastStudiedAt)}
                salesEnabled={site?.salesEnabled === true}
              />
            ))}
          </div>
        )}
      </section>

      {placement && (
        <section className={styles.placementCallout} aria-labelledby="learn-placement-title">
          <span className={styles.placementIcon}>
            <AchievementIcon name="target" />
          </span>
          <div>
            <h2 id="learn-placement-title">Не уверены в уровне?</h2>
            <p className={styles.muted}>Тест подскажет, с какого уровня начать обучение.</p>
          </div>
          <LearnLink
            to="/courses/$slug/test"
            params={{ slug: placement.slug }}
            className={styles.textAction}
          >
            Пройти тест <Icon name="arrow-right" />
          </LearnLink>
        </section>
      )}

      <section className={styles.quickLinks} aria-label="Учебные действия">
        {hasVocabulary && (
          <LearnLink to="/vocab" className={styles.quickTile}>
            <span className={styles.eyebrow}>Словарь</span>
            <span>{due} на повторение</span>
            <span className={styles.tileAction}>
              Открыть словарь <Icon name="arrow-right" />
            </span>
          </LearnLink>
        )}
        <LearnLink to="/progress" className={styles.quickTile}>
          <span className={styles.eyebrow}>Серия</span>
          <span>{countRu(liveStreak(state, today), ['день', 'дня', 'дней'])}</span>
          <span className={styles.tileAction}>
            Посмотреть прогресс <Icon name="arrow-right" />
          </span>
        </LearnLink>
        {tutorUrl && (
          <a href={tutorUrl} className={styles.quickTile}>
            <span className={styles.eyebrow}>Преподаватель</span>
            <span>Занятия с преподавателем</span>
            <span className={styles.tileAction}>
              Записаться <Icon name="external" />
            </span>
          </a>
        )}
      </section>
    </div>
  )
}

// Шесть уровней крупным шрифтом занимают пол-обложки; диапазон читается так же и влезает в строку.
export function levelLabel(levels: readonly (string | undefined)[]) {
  return levels.length > 2 ? `${levels[0]}–${levels.at(-1)}` : levels.join(' · ')
}

function CourseCard({
  course,
  outline,
  progress,
  started,
  salesEnabled,
}: {
  course: CatalogCourse
  outline?: CourseOutline
  progress: CourseProgress
  started: boolean
  salesEnabled: boolean
}) {
  const titleId = useId()
  const units = outline?.units
  const lessons = units?.flatMap((unit) => unit.lessons)
  const completion = lessons && lessonsProgress(lessons, progress)
  const open = lessons?.some(lessonIsOpen)
  const locked = Boolean(lessons?.length && !open)
  const { data: products } = useQuery(learnQueries.products(course.slug, salesEnabled && locked))
  const prices =
    salesEnabled && locked
      ? units
          ?.filter((unit) => unit.lessons.length > 0)
          .flatMap((unit) => offersForUnit(products, unit).map(({ priceKopecks }) => priceKopecks))
      : undefined
  const access = prices?.length ? `от ${formatLearnPrice(Math.min(...prices))}` : 'Доступ закрыт'
  const studyState =
    completion?.total && completion.done === completion.total
      ? 'completed'
      : started
        ? 'started'
        : 'new'
  const levels = [...new Set(course.modules.filter(isLevel).map(({ level }) => level))]
  const action = open ? 'Открыть курс' : 'Посмотреть программу'
  const cover = course.coverMediaId === undefined ? outline?.coverMediaId : course.coverMediaId

  return (
    <article
      className={styles.courseCard}
      aria-labelledby={titleId}
      data-study-state={locked ? undefined : studyState}
    >
      <CourseCover mediaId={cover} className={styles.courseCover}>
        {completion && (
          <span className={styles.courseStatus}>
            {locked && <LockIcon />}
            {locked ? access : courseStates[studyState]}
          </span>
        )}
      </CourseCover>
      <div className={styles.courseBody}>
        <div>
          <h3 id={titleId}>{course.title}</h3>
          {(lessons || levels.length > 0) && (
            <p className={styles.courseMeta}>
              {[lessons && countRu(lessons.length, lessonForms), levelLabel(levels)]
                .filter(Boolean)
                .join(' · ')}
            </p>
          )}
        </div>
        {course.description && <p className={styles.muted}>{course.description}</p>}
        <div className={styles.courseEnd}>
          {completion && <Meter {...completion} label={`Пройдено в курсе «${course.title}»`} />}
          <LearnLink
            to="/courses/$slug"
            params={{ slug: course.slug }}
            className={styles.button}
            aria-label={`${action}: ${course.title}`}
          >
            {action} <Icon name="arrow-right" size={16} />
          </LearnLink>
        </div>
      </div>
    </article>
  )
}
