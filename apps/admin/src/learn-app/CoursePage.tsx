import { useQuery } from '@tanstack/react-query'
import { Outlet, useLocation, useMatchRoute } from '@tanstack/react-router'
import { createContext, useContext, useId, useState } from 'react'
import { Icon } from '../ui/Icon'
import { Tabs } from '../ui/Tabs'
import { type CourseOutline, type CourseProducts, LearnVersionError, learnQueries } from './api'
import { LearnSkeleton } from './LearnSkeleton'
import styles from './learn.module.scss'
import { LearnLink, tutorFormUrl } from './navigation'
import { offersForUnit } from './PurchasePanel'
import {
  courseProgress,
  courseStudy,
  isLevel,
  lessonAttempt,
  lessonIsOpen,
  lessonsProgress,
  passScore,
} from './progress'
import type { LearnRouter } from './router'
import type { CourseProgress } from './state-schema'
import { useStudent } from './student-store'
import { CabinetUpdate, LoadFailure, LockIcon, Meter, usePageTitle } from './View'

const Course = createContext<CourseOutline | null>(null)

export function useCourse() {
  const course = useContext(Course)
  if (!course) throw new Error('Оглавление курса ещё не загружено')
  return course
}

export function CourseOutlet({ slug }: { slug: string }) {
  const { studentId } = useStudent()
  const course = useQuery(learnQueries.course(slug))
  const personalized = useQuery(learnQueries.studentCourse(slug, studentId))
  const match = useMatchRoute<LearnRouter>()
  const incompatible =
    course.error instanceof LearnVersionError || personalized.error instanceof LearnVersionError
  if (course.error && (!(course.error instanceof LearnVersionError) || !course.data))
    return <LoadFailure error={course.error} retry={() => void course.refetch()} />
  if (!course.data) {
    if (match({ to: '/courses/$slug/lessons/$id' })) return <LearnSkeleton view="lesson" />
    if (match({ to: '/courses/$slug/test', fuzzy: true })) return <LearnSkeleton view="placement" />
    if (match({ to: '/courses/$slug/certificate/$moduleId' }))
      return <LearnSkeleton view="certificate" />
    return <LearnSkeleton view="course" />
  }
  return (
    <Course.Provider value={personalized.isSuccess ? personalized.data : course.data}>
      {incompatible && <CabinetUpdate />}
      <Outlet />
    </Course.Provider>
  )
}

type Unit = CourseOutline['units'][number]
type Module = CourseOutline['modules'][number]

export function CoursePage() {
  const course = useCourse()
  usePageTitle(course.title)
  return <CourseOverview key={course.slug} course={course} />
}

function CourseOverview({ course }: { course: CourseOutline }) {
  const { state } = useStudent()
  const { data: site } = useQuery(learnQueries.theme)
  const { data: products, error: productsError } = useQuery(
    learnQueries.products(course.slug, Boolean(site?.salesEnabled)),
  )
  const [selection, setSelection] = useState<string>()
  const hash = useLocation({ select: ({ hash }) => hash })
  const progress = courseProgress(state, course.slug)
  const units = course.units.map((unit, index) => ({ unit, number: index + 1 }))
  const lessons = units.flatMap(({ unit }) => unit.lessons)
  const overall = lessonsProgress(lessons, progress)
  const { lastStudiedAt, next } = courseStudy(course, progress)
  const recommended = course.modules.find(
    (module) => isLevel(module) && module.level === progress.placement?.level,
  )
  const tabs = course.modules.map((module) => {
    const entries = units.filter(({ unit }) => unit.moduleId === module.id)
    const lessons = entries.flatMap(({ unit }) => unit.lessons)
    return {
      module,
      units: entries,
      lessons,
      progress: lessonsProgress(lessons, progress),
    }
  })
  const selected =
    tabs.find(({ module }) => module.id === selection) ??
    tabs.find(({ module }) => module.id === hash) ??
    tabs.find(({ module }) => module.id === (lastStudiedAt && next?.unit.moduleId)) ??
    tabs.find(({ module }) => module.id === recommended?.id) ??
    tabs.find(({ lessons }) => lessons.some(lessonIsOpen)) ??
    tabs[0]
  const ungrouped = units.filter(
    ({ unit }) => !course.modules.some(({ id }) => id === unit.moduleId),
  )
  const tutor = tutorFormUrl(course.tutorFormPath, site?.siteUrl)
  const unitProps = {
    slug: course.slug,
    progress,
    nextId: next?.lesson.id,
    tutor,
    products: site?.salesEnabled ? products : undefined,
  }

  return (
    <>
      <nav className={styles.crumb} aria-label="Хлебные крошки">
        <LearnLink to="/">Курсы</LearnLink>
        <Icon name="chevron-right" size={14} />
        <span aria-current="page">{course.title}</span>
      </nav>
      <header className={styles.courseHero}>
        <div className={styles.heroCopy}>
          <p className={styles.handwritten}>Программа курса</p>
          <h1>{course.title}</h1>
          {course.description && <p className={styles.lead}>{course.description}</p>}
          <Meter {...overall} label="Пройдено уроков курса" />
        </div>
        <div className={styles.row}>
          {next && (
            <LearnLink
              className={styles.primary}
              to="/courses/$slug/lessons/$id"
              params={{ slug: course.slug, id: next.lesson.id }}
            >
              {lastStudiedAt ? `Продолжить урок ${next.lessonNumber}` : 'Начать курс'}
              <Icon name="arrow-right" />
            </LearnLink>
          )}
          {course.hasPlacement && (
            <LearnLink
              className={next ? styles.button : styles.primary}
              to="/courses/$slug/test"
              params={{ slug: course.slug }}
            >
              Тест уровня
            </LearnLink>
          )}
        </div>
      </header>
      {units.length === 0 && <p role="status">Уроки пока не опубликованы.</p>}
      {productsError instanceof LearnVersionError && <CabinetUpdate />}
      {selected && (
        <Tabs
          label={
            course.modules.every(isLevel)
              ? 'Уровни'
              : course.modules.some(isLevel)
                ? 'Уровни и модули'
                : 'Модули'
          }
          items={tabs.map(({ module, progress }) => ({
            id: module.id,
            label: isLevel(module) ? (module.level ?? module.title) : module.title,
            detail: `${progress.done} из ${progress.total}`,
          }))}
          value={selected.module.id}
          onChange={setSelection}
          className={styles.moduleTabs}
        >
          <div className={styles.stack} id={selected.module.id}>
            <ModuleHeading
              module={selected.module}
              slug={course.slug}
              certificate={Boolean(progress.certificates[selected.module.id])}
              recommended={selected.module.id === recommended?.id}
              progress={selected.progress}
              free={selected.lessons.some(({ access }) => access === 'free')}
            />
            {selected.units.length === 0 ? (
              <p>Уроки в этом модуле пока не опубликованы.</p>
            ) : (
              <div className={styles.unitGrid}>
                {selected.units.map(({ unit, number }) => (
                  <UnitCard key={unit.id} unit={unit} number={number} {...unitProps} />
                ))}
              </div>
            )}
          </div>
        </Tabs>
      )}
      {ungrouped.length > 0 && (
        <section className={styles.stack} aria-labelledby="learn-units">
          <h2 id="learn-units" className={styles.sectionTitle}>
            {selected ? 'Другие юниты' : 'Юниты'}
          </h2>
          <div className={styles.unitGrid}>
            {ungrouped.map(({ unit, number }) => (
              <UnitCard key={unit.id} unit={unit} number={number} {...unitProps} />
            ))}
          </div>
        </section>
      )}
      {tutor && lessons.some((lesson) => !lessonIsOpen(lesson)) && (
        <section className={styles.tutorCallout}>
          <div>
            <h2>Остальное открывает преподаватель</h2>
            <p>Запишись на занятие, чтобы обсудить доступ к урокам.</p>
          </div>
          <a href={tutor} className={styles.primary}>
            Записаться на занятие <Icon name="external" />
          </a>
        </section>
      )}
    </>
  )
}

function ModuleHeading({
  module,
  slug,
  certificate,
  recommended,
  progress,
  free,
}: {
  module: Module
  slug: string
  certificate: boolean
  recommended: boolean
  progress: { done: number; total: number }
  free: boolean
}) {
  const level = module.levelLabel ?? module.level
  return (
    <div className={styles.levelCard}>
      <div className={styles.levelInfo}>
        <div className={styles.levelHeading}>
          <h2>
            {level && !module.title.includes(level) && `${level} — `}
            {module.title}
          </h2>
          <span className={`${styles.shortLabel} ${styles.muted}`}>
            {progress.done} из {progress.total}
          </span>
        </div>
        {module.description && <p>{module.description}</p>}
        {recommended && <p>Рекомендованный уровень по результатам теста</p>}
      </div>
      {certificate && isLevel(module) ? (
        <LearnLink
          className={styles.button}
          to="/courses/$slug/certificate/$moduleId"
          params={{ slug, moduleId: module.id }}
        >
          Сертификат {module.level}
        </LearnLink>
      ) : (
        free && <span className={styles.freeChip}>Есть бесплатные уроки</span>
      )}
    </div>
  )
}

function UnitCard({
  unit,
  number,
  slug,
  progress,
  nextId,
  tutor,
  products,
}: {
  unit: Unit
  number: number
  slug: string
  progress: CourseProgress
  nextId?: string
  tutor?: string
  products?: CourseProducts
}) {
  const titleId = useId()
  const locked =
    unit.lessons.length === 0 ? unit.access === 'locked' : !unit.lessons.some(lessonIsOpen)
  const free = unit.lessons.some(({ access }) => access === 'free')
  const offers = offersForUnit(products, unit).length
  const firstLocked = unit.lessons.find((lesson) => !lessonIsOpen(lesson))
  return (
    <article className={styles.unit} aria-labelledby={titleId} data-locked={locked || undefined}>
      <div className={styles.cardHeading}>
        <div>
          <p className={styles.eyebrow}>
            Юнит {number}
            {free && ' · есть бесплатные уроки'}
          </p>
          <h3 id={titleId}>{unit.title}</h3>
        </div>
        {locked && (
          <span className={styles.chip}>
            <LockIcon /> Закрыт
          </span>
        )}
      </div>
      {unit.description && <p className={styles.muted}>{unit.description}</p>}
      <ol className={styles.lessonList}>
        {unit.lessons.map((entry, index) => {
          const attempt = lessonAttempt(progress.lessons, entry.id)
          const status =
            (attempt?.score ?? 0) >= passScore
              ? 'done'
              : entry.id === nextId
                ? 'next'
                : attempt
                  ? 'retry'
                  : 'new'
          return (
            <li key={entry.id}>
              {lessonIsOpen(entry) ? (
                <LearnLink
                  to="/courses/$slug/lessons/$id"
                  params={{ slug, id: entry.id }}
                  className={styles.lessonLink}
                  data-lesson-state={status}
                >
                  <span className={styles.lessonStatusMark} aria-hidden="true">
                    {status === 'done' && <Icon name="check" size={15} />}
                    {status === 'next' && <Icon name="arrow-right" size={15} />}
                    {status === 'retry' && <Icon name="history" size={15} />}
                  </span>
                  <span className={styles.lessonTitle}>{entry.title}</span>
                  <span className={styles.lessonStatus}>
                    {status === 'done' && `Пройден · ${Math.round((attempt?.score ?? 0) * 100)}%`}
                    {status === 'next' && (attempt ? 'Следующий · Повтори' : 'Следующий')}
                    {status === 'retry' && 'Повтори'}
                    {status === 'new' && 'Не начат'}
                  </span>
                </LearnLink>
              ) : offers > 0 ? (
                <LearnLink
                  className={styles.lockedLesson}
                  to="/courses/$slug/lessons/$id"
                  params={{ slug, id: entry.id }}
                >
                  <LockIcon />
                  <span className={styles.lessonTitle}>{entry.title}</span>
                  <span className={styles.lessonStatus}>Урок {index + 1} · закрыт</span>
                </LearnLink>
              ) : (
                <span className={styles.lockedLesson}>
                  {!locked && <LockIcon />}
                  <span className={styles.lessonTitle}>{entry.title}</span>
                  <span className={styles.lessonStatus}>Урок {index + 1} · закрыт</span>
                </span>
              )}
            </li>
          )
        })}
      </ol>
      {locked && offers > 0 && firstLocked ? (
        <div className={styles.unitEnd}>
          <LearnLink
            className={styles.textAction}
            to="/courses/$slug/lessons/$id"
            params={{ slug, id: firstLocked.id }}
          >
            {offers === 1 ? 'Открыть доступ' : 'Выбрать доступ'}
            <Icon name="arrow-right" size={15} />
          </LearnLink>
        </div>
      ) : locked ? (
        <div className={styles.unitEnd}>
          <p>Откроется, когда преподаватель даст доступ</p>
          {tutor && (
            <a className={styles.textAction} href={tutor}>
              Попросить доступ у преподавателя <Icon name="external" size={15} />
            </a>
          )}
        </div>
      ) : (
        <div className={styles.unitEnd}>
          <Meter
            {...lessonsProgress(unit.lessons, progress)}
            label={`Пройдено в юните «${unit.title}»`}
          />
        </div>
      )}
    </article>
  )
}
