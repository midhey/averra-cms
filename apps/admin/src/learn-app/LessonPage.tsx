import {
  type ExerciseResult,
  type LessonNavigation,
  LessonPlayer,
} from '@averra/blocks/learn-player'
import { learnReferenceArticlePath } from '@averra/schema'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { AchievementIcon } from '../ui/AchievementIcon'
import { Breadcrumbs } from '../ui/Breadcrumbs'
import { Icon } from '../ui/Icon'
import {
  type CourseOutline,
  LearnRequestError,
  LearnVersionError,
  learnQueries,
  type PublishedLesson,
  useCabinetAchievements,
} from './api'
import { useCourse } from './CoursePage'
import { dayKey } from './dates'
import { LearnSkeleton } from './LearnSkeleton'
import { LessonFrame } from './LessonFrame'
import styles from './learn.module.scss'
import { LearnLink, tutorFormUrl } from './navigation'
import { offersForUnit, PurchasePanel } from './PurchasePanel'
import { completeLesson, courseHasVocabulary, lessonIsOpen } from './progress'
import { SiteScale } from './SiteScale'
import page from './student.module.scss'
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
  const lesson = useQuery({
    ...learnQueries.lesson(course.slug, id, entry?.access === 'locked' ? studentId : undefined),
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
  if (locked) {
    const module = course.modules.find(({ id }) => id === unit.moduleId)
    return (
      <LessonFrame slug={course.slug} title={entry.title}>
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
      </LessonFrame>
    )
  }
  const incompatible = lesson.error instanceof LearnVersionError
  if (lesson.error && (!incompatible || !lesson.data))
    return (
      <LessonFrame slug={course.slug} title={entry.title}>
        <LoadFailure error={lesson.error} retry={() => void lesson.refetch()} />
      </LessonFrame>
    )
  if (!lesson.data || (lesson.isFetching && !lesson.isFetchedAfterMount))
    return (
      <LessonFrame slug={course.slug} title={entry.title}>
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
      />
    </>
  )
}

function LessonAttempt({ course, lesson }: { course: CourseOutline; lesson: PublishedLesson }) {
  const achievements = useCabinetAchievements()
  const [results, setResults] = useState<Record<string, ExerciseResult>>({})
  const [outcome, setOutcome] = useState<{
    score: number
    xp: number
    steps: LessonNavigation['steps']
  }>()
  const summaryHeading = useRef<HTMLHeadingElement>(null)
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
    if (outcome) summaryHeading.current?.focus()
  }, [outcome])
  useEffect(() => {
    if (lesson.access === 'free') rememberLessonWordAudio(lesson)
  }, [lesson])

  function finish(steps: LessonNavigation['steps']) {
    if (outcome || answeredIds.length !== exercises.length) return
    const score = checked ? correct / checked : exercises.length ? 0 : 1
    let xp = 0
    studentStore.update((state) => {
      const completed = completeLesson(
        state,
        course,
        lesson,
        { correct, score },
        dayKey(),
        achievements,
      )
      xp = completed.xp - state.xp
      return completed
    })
    if (lesson.access === 'locked') rememberLessonWordAudio(lesson)
    setOutcome({ score, xp, steps: steps.map(({ id }) => ({ id, done: true })) })
  }

  if (outcome) {
    return (
      <LessonFrame
        slug={course.slug}
        title={lesson.title}
        xp={outcome.xp}
        completedSteps={outcome.steps}
      >
        <div className={page.head}>
          <h1 ref={summaryHeading} tabIndex={-1}>
            Урок завершён
          </h1>
          <p className={page.note}>{lesson.title}</p>
        </div>
        <div className={styles.lessonSummary}>
          <div className={page.card}>
            <p className={page.label}>Результат</p>
            <p className={page.big}>{Math.round(outcome.score * 100)}%</p>
            <p className={page.note}>
              {exercises.length
                ? `Верно: ${correct} из ${checked} проверенных ответов.`
                : 'Материал изучен.'}
            </p>
          </div>
          <div className={page.card}>
            <p className={page.label}>Опыт за урок</p>
            <p className={`${page.big} ${styles.lessonXp}`}>
              <AchievementIcon name="star" size={28} /> +{outcome.xp} XP
            </p>
          </div>
          {next && (
            <section className={`${page.goal} ${styles.lessonNext}`} aria-labelledby="learn-next">
              <div>
                <p className={styles.eyebrow}>Следующий урок</p>
                <h2 id="learn-next">{next.title}</h2>
              </div>
              <LearnLink
                to="/courses/$slug/lessons/$id"
                params={{ slug: course.slug, id: next.id }}
                className={styles.inverseButton}
              >
                Следующий открытый урок <Icon name="arrow-right" />
              </LearnLink>
            </section>
          )}
        </div>
        <LessonNeighbors slug={course.slug} previous={previous} />
        <div className={styles.row}>
          <LearnLink to="/courses/$slug" params={{ slug: course.slug }} className={styles.button}>
            К оглавлению
          </LearnLink>
          <button
            className={styles.button}
            type="button"
            onClick={() => {
              setOutcome(undefined)
              setResults({})
            }}
          >
            Повторить урок
          </button>
        </div>
      </LessonFrame>
    )
  }

  return (
    <LessonPlayer
      lesson={lesson}
      language={
        course.exerciseSets.includes('language') || courseHasVocabulary(course) ? undefined : 'ru'
      }
      study={{
        context: lesson.title,
        answered: answeredIds,
        frame: (player, navigation) => (
          <LessonFrame
            slug={course.slug}
            title={lesson.title}
            controls={{
              navigation,
              remaining: exercises.length - answeredIds.length,
              finish: () => finish(navigation.steps),
            }}
            deferReload={exercises.length > 0}
          >
            <SiteScale>{player}</SiteScale>
            {lesson.referenceSlug && (
              <div className={styles.row}>
                <a
                  className={styles.textAction}
                  href={learnReferenceArticlePath(lesson.referenceSlug)}
                >
                  Подробнее о теме — в справочнике
                </a>
              </div>
            )}
            <LessonNeighbors slug={course.slug} previous={previous} next={next} />
          </LessonFrame>
        ),
      }}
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
        <LearnLink to="/courses/$slug/lessons/$id" params={{ slug, id: previous.id }} rel="prev">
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
