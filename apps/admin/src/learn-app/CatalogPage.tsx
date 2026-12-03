import { countRu, formatLearnPrice, pluralRu } from '@averra/schema'
import { useQueries, useQuery } from '@tanstack/react-query'
import { useId } from 'react'
import { Icon } from '../ui/Icon'
import { AchievementIconSvg } from './achievement-icons'
import { type CatalogCourse, type CourseOutline, LearnRequestError, learnQueries } from './api'
import { dayKey } from './dates'
import { CatalogSkeleton } from './LearnSkeleton'
import styles from './learn.module.scss'
import { LearnLink, tutorFormUrl } from './navigation'
import { offersForUnit } from './PurchasePanel'
import {
  courseHasVocabulary,
  courseProgress,
  courseStudy,
  isLevel,
  lessonAttempt,
  lessonIsOpen,
  lessonsProgress,
  liveStreak,
  passScore,
} from './progress'
import { dueQueue } from './srs'
import type { CourseProgress } from './state-schema'
import page from './student.module.scss'
import { useStudent } from './student-store'
import { LoadFailure, LockIcon, Meter, usePageTitle } from './View'

const lessonForms = ['урок', 'урока', 'уроков'] as const
const meterForms = ['урока', 'уроков', 'уроков'] as const
const courseStates = { started: 'Идёт', completed: 'Пройден', new: 'Не начат' } as const

export function CatalogPage() {
  usePageTitle('Курсы')
  const courses = useQuery(learnQueries.courses)
  const { data: site } = useQuery(learnQueries.theme)
  const { state, studentId } = useStudent()
  const catalog = courses.error ? [] : (courses.data ?? [])
  const personal = useQueries({
    queries: catalog.map(({ slug }) => learnQueries.studentCourse(slug, studentId)),
  })
  // Старый офлайн-кеш списка содержит только названия. Оглавление могло сохраниться отдельно.
  const publicOutlines = useQueries({
    queries: catalog.map(({ slug, units }) => ({
      ...learnQueries.course(slug),
      enabled: !Array.isArray(units),
    })),
  })
  const view = catalog.map((course, index) => {
    const publicOutline = course.units
      ? { ...course, units: course.units }
      : publicOutlines[index]?.data
    const ownOutline = personal[index]
    const outline = ownOutline?.isSuccess ? ownOutline.data : publicOutline
    const progress = courseProgress(state, course.slug)
    return {
      course,
      outline,
      progress,
      study: outline && courseStudy(outline, progress),
    }
  })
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
            <AchievementIconSvg name="target" />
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

function ResumeCard({
  course,
  next,
  progress,
  started,
}: {
  course: CourseOutline
  next: NonNullable<ReturnType<typeof courseStudy>['next']>
  progress: CourseProgress
  started: boolean
}) {
  const lessons = course.units.flatMap((unit) => unit.lessons)
  const current = lessons.indexOf(next.lesson)
  const start = Math.max(0, Math.min(current - 1, lessons.length - 4))

  return (
    <section className={styles.resume} aria-labelledby="learn-resume-title">
      <div className={styles.resumeMain}>
        <p className={styles.eyebrow}>{started ? 'Продолжить' : 'Начать курс'}</p>
        <div>
          <h2 id="learn-resume-title">{next.lesson.title}</h2>
          <p className={styles.resumeContext}>
            {course.title} · Юнит {next.unitNumber} «{next.unit.title}»
          </p>
        </div>
        {started && course.cabinetResume && (
          <p className={styles.resumeContext}>{course.cabinetResume}</p>
        )}
        <Meter
          {...lessonsProgress(lessons, progress)}
          label="Пройдено уроков курса"
          suffix={pluralRu(lessons.length, meterForms)}
        />
        <LearnLink
          to="/courses/$slug/lessons/$id"
          params={{ slug: course.slug, id: next.lesson.id }}
          className={styles.inverseButton}
        >
          {started ? 'Продолжить урок' : 'Начать первый урок'} <Icon name="arrow-right" />
        </LearnLink>
      </div>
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
              <span className={styles.resumeMark} data-done={done || undefined} aria-hidden="true">
                {done && <Icon name="check" size={20} />}
              </span>
              <span className={styles.resumeLessonTitle}>
                <span aria-hidden="true">{start + index + 1}. </span>
                {lesson.title}
                {done && <span className={page.hidden}> — пройден</span>}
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
    </section>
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
  const initial = Array.from(course.title.trim())[0]?.toLocaleUpperCase()
  const action = open ? 'Открыть курс' : 'Посмотреть программу'

  return (
    <article
      className={styles.courseCard}
      aria-labelledby={titleId}
      data-study-state={locked ? undefined : studyState}
    >
      <div className={styles.courseCover}>
        {completion && (
          <span className={styles.courseStatus}>
            {locked && <LockIcon />}
            {locked ? access : courseStates[studyState]}
          </span>
        )}
        <span className={styles.courseLevel} aria-hidden={levels.length === 0 || undefined}>
          {levels.length ? levelLabel(levels) : initial}
        </span>
      </div>
      <div className={styles.courseBody}>
        <div>
          <h3 id={titleId}>{course.title}</h3>
          {lessons && <p className={styles.courseMeta}>{countRu(lessons.length, lessonForms)}</p>}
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
