import { useQuery } from '@tanstack/react-query'
import { Outlet } from '@tanstack/react-router'
import { createContext, useContext } from 'react'
import { type CourseOutline, LearnRequestError, learnQueries } from './api'
import { dayKey } from './dates'
import styles from './learn.module.scss'
import { LearnLink } from './navigation'
import {
  courseProgress,
  isLevel,
  lessonAttempt,
  lessonIsOpen,
  lessonsProgress,
  liveStreak,
  passScore,
} from './progress'
import { useStudent } from './student-store'
import { LoadFailure, LockIcon, Meter, Pending, usePageTitle } from './View'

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
  if (course.error) return <LoadFailure error={course.error} retry={() => void course.refetch()} />
  if (!course.data) return <Pending />
  return (
    <Course.Provider value={personalized.isSuccess ? personalized.data : course.data}>
      <Outlet />
    </Course.Provider>
  )
}

export function CatalogPage() {
  usePageTitle('Курсы')
  const courses = useQuery(learnQueries.courses)
  const { state } = useStudent()
  const test = courses.data?.find((course) => course.hasPlacement)
  const today = dayKey()
  return (
    <>
      <header className={styles.hero}>
        <h1>Мои курсы</h1>
        <p>Проходи открытые уроки, повторяй слова и следи за своим прогрессом.</p>
        {test && (
          <LearnLink
            to="/courses/$slug/test"
            params={{ slug: test.slug }}
            className={styles.primary}
          >
            Узнать свой уровень
          </LearnLink>
        )}
      </header>
      {state.xp > 0 && (
        <section className={styles.panel} aria-label="Сегодня">
          <div className={styles.row}>
            <h2>Сегодня</h2>
            <LearnLink to="/progress">Мой прогресс</LearnLink>
          </div>
          <Meter
            done={state.activity[today] ?? 0}
            total={state.dailyGoal}
            label="Опыт за сегодня"
          />
          <p>Серия занятий: {liveStreak(state, today)} дн.</p>
        </section>
      )}
      {courses.error ? (
        courses.error instanceof LearnRequestError && courses.error.status === 404 ? (
          <p role="status">Курсы пока недоступны.</p>
        ) : (
          <LoadFailure error={courses.error} retry={() => void courses.refetch()} />
        )
      ) : courses.data ? (
        <section aria-labelledby="learn-courses">
          <h2 id="learn-courses">Содержание</h2>
          {courses.data.length === 0 ? (
            <p>Курсы пока не опубликованы.</p>
          ) : (
            <ul className={styles.contents}>
              {courses.data.map((course) => (
                <li key={course.slug}>
                  <h3>
                    <LearnLink to="/courses/$slug" params={{ slug: course.slug }}>
                      {course.title}
                    </LearnLink>
                  </h3>
                  {course.description && <p>{course.description}</p>}
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : (
        <Pending />
      )}
    </>
  )
}

type Unit = CourseOutline['units'][number]
type Module = CourseOutline['modules'][number]

export function CoursePage() {
  const course = useCourse()
  usePageTitle(course.title)
  const { state } = useStudent()
  const progress = courseProgress(state, course.slug)
  const overall = lessonsProgress(
    course.units.flatMap((unit) => unit.lessons),
    progress,
  )
  const ungrouped = course.units.filter(
    (unit) => !course.modules.some((module) => module.id === unit.moduleId),
  )
  const recommended = course.modules.find(
    (module) => isLevel(module) && module.level === progress.placement?.level,
  )
  const opened =
    recommended ??
    course.modules.find((module) =>
      course.units.some((unit) => unit.moduleId === module.id && unit.lessons.some(lessonIsOpen)),
    ) ??
    course.modules[0]

  return (
    <>
      <header className={styles.hero}>
        <h1>{course.title}</h1>
        {course.description && <p>{course.description}</p>}
        <Meter done={overall.done} total={overall.total} label="Пройдено уроков курса" />
        <div className={styles.row}>
          {overall.next && (
            <LearnLink
              className={styles.primary}
              to="/courses/$slug/lessons/$id"
              params={{ slug: course.slug, id: overall.next.id }}
            >
              {overall.done ? 'Продолжить курс' : 'Начать курс'}
            </LearnLink>
          )}
          {course.hasPlacement && (
            <LearnLink
              className={styles.button}
              to="/courses/$slug/test"
              params={{ slug: course.slug }}
            >
              Тест уровня
            </LearnLink>
          )}
        </div>
      </header>
      <section className={styles.stack} aria-labelledby="learn-outline">
        <h2 id="learn-outline">Оглавление</h2>
        {course.units.length === 0 && <p>Уроки пока не опубликованы.</p>}
        {course.modules.map((module) => (
          <ModuleOutline
            key={module.id}
            module={module}
            open={module.id === opened?.id}
            recommended={module.id === recommended?.id}
          />
        ))}
        {ungrouped.map((unit) => (
          <UnitOutline key={unit.id} unit={unit} />
        ))}
      </section>
    </>
  )
}

function ModuleOutline({
  module,
  open,
  recommended,
}: {
  module: Module
  open: boolean
  recommended: boolean
}) {
  const course = useCourse()
  const { state } = useStudent()
  const progress = courseProgress(state, course.slug)
  const units = course.units.filter((unit) => unit.moduleId === module.id)
  const lessons = lessonsProgress(
    units.flatMap((unit) => unit.lessons),
    progress,
  )
  const level = module.levelLabel ?? module.level
  return (
    <details className={styles.module} id={module.id} open={open}>
      <summary>
        {level && <span className={styles.chip}>{level}</span>}
        {module.title}
        <span className={styles.muted}>
          {' '}
          · {lessons.done} из {lessons.total}
        </span>
      </summary>
      <div className={styles.stack}>
        {module.description && <p>{module.description}</p>}
        {recommended && (
          <p className={styles.notice}>Рекомендованный уровень по результатам теста</p>
        )}
        <Meter
          done={lessons.done}
          total={lessons.total}
          label={`Пройдено уроков: ${module.title}`}
        />
        {isLevel(module) && progress.certificates[module.id] && (
          <LearnLink
            to="/courses/$slug/certificate/$moduleId"
            params={{ slug: course.slug, moduleId: module.id }}
          >
            Сертификат {module.level}
          </LearnLink>
        )}
        {units.map((unit) => (
          <UnitOutline key={unit.id} unit={unit} />
        ))}
      </div>
    </details>
  )
}

function UnitOutline({ unit }: { unit: Unit }) {
  const course = useCourse()
  const { state } = useStudent()
  const { lessons } = courseProgress(state, course.slug)
  const locked = unit.lessons.length > 0 && unit.lessons.every((entry) => !lessonIsOpen(entry))
  return (
    <section className={styles.unit}>
      <div className={styles.row}>
        <h3>{unit.title}</h3>
        {locked && (
          <span className={styles.chip}>
            <LockIcon /> Юнит закрыт
          </span>
        )}
      </div>
      {unit.description && <p>{unit.description}</p>}
      <ol className={styles.lessonList}>
        {unit.lessons.map((entry) => {
          const attempt = lessonAttempt(lessons, entry.id)
          const locked = !lessonIsOpen(entry)
          return (
            <li key={entry.id}>
              <LearnLink
                to="/courses/$slug/lessons/$id"
                params={{ slug: course.slug, id: entry.id }}
                className={styles.lessonLink}
              >
                <span>{entry.title}</span>
                {locked && (
                  <span className={styles.chip}>
                    <LockIcon /> Закрыт
                  </span>
                )}
                {attempt && (
                  <span className={styles.chip}>
                    {attempt.score >= passScore ? 'Пройден' : 'Повтори'} ·{' '}
                    {Math.round(attempt.score * 100)}%
                  </span>
                )}
              </LearnLink>
            </li>
          )
        })}
      </ol>
    </section>
  )
}
