import { countRu, pluralRu } from '@averra/schema'
import { useQueries, useQuery } from '@tanstack/react-query'
import { Icon } from '../ui/Icon'
import { type CatalogCourse, type CourseOutline, LearnRequestError, learnQueries } from './api'
import { dayKey } from './dates'
import { CatalogSkeleton, SampleSkeleton } from './LearnSkeleton'
import styles from './learn.module.scss'
import { LearnLink, tutorFormUrl } from './navigation'
import { courseProgress, courseStudy, lessonsProgress, liveStreak } from './progress'
import { dueQueue } from './srs'
import type { CourseProgress } from './state-schema'
import { useStudent } from './student-store'
import { LoadFailure, LockIcon, Meter, usePageTitle } from './View'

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
      free: publicOutline?.units
        .flatMap(({ lessons }) => lessons)
        .find(({ access }) => access === 'free'),
    }
  })
  const test = view.find(({ course }) => course.hasPlacement)?.course
  const start = view.find(({ study }) => study?.next)
  const sample = view.find(({ free }) => free)
  const resume = view
    .filter(({ study }) => study?.lastStudiedAt && study.next)
    .sort((a, b) => (b.study?.lastStudiedAt ?? '').localeCompare(a.study?.lastStudiedAt ?? ''))[0]
  const next = resume?.study?.next
  const tutor = catalog.find(({ tutorFormPath }) => tutorFormPath)
  const tutorUrl = tutorFormUrl(tutor?.tutorFormPath, site?.siteUrl)
  const today = dayKey()
  const due = dueQueue(state.vocab, today).length

  if (courses.isPending) return <CatalogSkeleton />

  return (
    <div className={styles.home}>
      <section className={styles.homeHero} aria-labelledby="learn-home-title">
        <div className={styles.heroCopy}>
          <p className={styles.handwritten}>{catalog[0]?.cabinetIntro ?? 'Учись в своём темпе'}</p>
          <h1 id="learn-home-title">
            Мои <span className={styles.marker}>курсы</span>
          </h1>
          <p className={styles.lead}>Открывай уроки, повторяй слова и следи за своим прогрессом.</p>
          <div className={styles.row}>
            {test && (
              <LearnLink
                to="/courses/$slug/test"
                params={{ slug: test.slug }}
                className={styles.primary}
              >
                Узнать свой уровень <Icon name="arrow-right" />
              </LearnLink>
            )}
            {start?.study?.next ? (
              <LearnLink
                to="/courses/$slug/lessons/$id"
                params={{ slug: start.course.slug, id: start.study.next.lesson.id }}
                className={test ? styles.button : styles.primary}
              >
                {start.study.lastStudiedAt ? 'Открыть урок' : 'Начать с первого урока'}
              </LearnLink>
            ) : (
              catalog.length > 0 && (
                <a href="#learn-courses" className={test ? styles.button : styles.primary}>
                  Посмотреть курсы
                </a>
              )
            )}
          </div>
        </div>
        <ExerciseSample slug={sample?.course.slug} id={sample?.free?.id} />
      </section>

      {resume && next && (
        <section className={styles.resume} aria-labelledby="learn-resume-title">
          <div>
            {resume.course.cabinetResume && (
              <p className={styles.handwritten}>{resume.course.cabinetResume}</p>
            )}
            <h2 id="learn-resume-title">Продолжим: {next.lesson.title}</h2>
            <p>
              {resume.course.title} · Юнит {next.unitNumber} «{next.unit.title}» · урок{' '}
              <span className={styles.shortLabel}>
                {next.lessonNumber} из {next.unit.lessons.length}
              </span>
            </p>
            <Meter
              {...lessonsProgress(next.unit.lessons, resume.progress)}
              label="Пройдено в юните"
            />
          </div>
          <LearnLink
            to="/courses/$slug/lessons/$id"
            params={{ slug: resume.course.slug, id: next.lesson.id }}
            className={styles.inverseButton}
          >
            Продолжить урок <Icon name="arrow-right" />
          </LearnLink>
        </section>
      )}

      <section className={styles.courseCards} aria-labelledby="learn-courses">
        <h2 id="learn-courses" className={styles.sectionTitle} tabIndex={-1}>
          Курсы
        </h2>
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
            {view.map(({ course, outline, progress }) => (
              <CourseCard key={course.slug} course={course} outline={outline} progress={progress} />
            ))}
          </div>
        )}
      </section>

      <section className={styles.quickLinks} aria-label="Словарь и занятия">
        <LearnLink to="/vocab" className={styles.quickTile}>
          <span className={styles.eyebrow}>Словарь</span>
          <span>{due} на повторение</span>
          <span className={styles.tileAction}>
            Открыть словарь <Icon name="arrow-right" />
          </span>
        </LearnLink>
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

function CourseCard({
  course,
  outline,
  progress,
}: {
  course: CatalogCourse
  outline?: CourseOutline
  progress: CourseProgress
}) {
  const units = outline?.units
  const lessons = units?.flatMap((unit) => unit.lessons)
  const hasFree = lessons?.some(({ access }) => access === 'free')
  const action = hasFree ? 'Открыть курс' : 'Посмотреть программу'
  return (
    <article className={styles.courseCard}>
      <div className={styles.cardHeading}>
        <div>
          <h3>{course.title}</h3>
          {course.description && <p>{course.description}</p>}
        </div>
        {lessons && lessons.length > 0 && (
          <span className={hasFree ? styles.freeChip : styles.chip}>
            {hasFree ? (
              'Есть бесплатные уроки'
            ) : (
              <>
                <LockIcon /> По доступу
              </>
            )}
          </span>
        )}
      </div>
      {course.modules.length > 0 && (
        <ul className={styles.chips} aria-label="Уровни и модули курса">
          {course.modules.map((module) => (
            <li key={module.id} className={styles.moduleChip}>
              {module.id === module.level?.toLowerCase() ? module.level : module.title}
            </li>
          ))}
        </ul>
      )}
      {units && lessons && (
        <div className={styles.cardProgress}>
          <Meter
            {...lessonsProgress(lessons, progress)}
            label={`Пройдено в курсе «${course.title}»`}
            suffix={pluralRu(lessons.length, ['урока', 'уроков', 'уроков'])}
          />
          <p className={styles.muted}>
            {countRu(units.length, ['юнит', 'юнита', 'юнитов'])} ·{' '}
            {countRu(lessons.length, ['урок', 'урока', 'уроков'])}
            {course.hasPlacement && ' · тест уровня'}
          </p>
        </div>
      )}
      <LearnLink
        to="/courses/$slug"
        params={{ slug: course.slug }}
        className={hasFree ? styles.primary : styles.button}
        aria-label={`${action}: ${course.title}`}
      >
        {action}
      </LearnLink>
    </article>
  )
}

function ExerciseSample({ slug, id }: { slug?: string; id?: string }) {
  const { data, isPending } = useQuery({
    ...learnQueries.lesson(slug ?? '', id ?? ''),
    enabled: Boolean(id),
  })
  const exercise = data?.blocks
    .flatMap((block) => (block.type === 'exercise' ? [block.props] : []))
    .find(
      (exercise) =>
        (exercise.type === 'choice' || exercise.type === 'gap') && exercise.prompt.length <= 140,
    )
  const sample = exercise?.type === 'choice' || exercise?.type === 'gap' ? exercise : undefined
  const answer = sample?.type === 'choice' ? sample.options[sample.answer] : sample?.answers[0]
  const [first, ...rest] = sample?.prompt.split('___') ?? ['2 + 3 = ', '']
  if (id && isPending) return <SampleSkeleton />
  return (
    <figure className={styles.sample} aria-label="Пример упражнения">
      <figcaption className={styles.eyebrow}>
        {sample ? data?.title : 'Пример упражнения'}
      </figcaption>
      <p className={styles.samplePrompt}>
        {first}
        {rest.length > 0 && (
          <>
            <strong>{answer ?? '5'}</strong>
            {rest.join('___')}
          </>
        )}
      </p>
      {rest.length === 0 && answer && (
        <p className={styles.samplePrompt}>
          <strong>{answer}</strong>
        </p>
      )}
      <div className={styles.sampleFooter}>
        {sample?.explanation && sample.explanation.length <= 100 && (
          <p className={styles.handwritten}>{sample.explanation}</p>
        )}
        <span className={styles.sampleStamp}>Верно</span>
      </div>
    </figure>
  )
}
