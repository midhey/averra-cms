import { useQuery } from '@tanstack/react-query'
import { type ChangeEvent, useState } from 'react'
import { Skeleton, SkeletonBar } from '../ui/Skeleton'
import { LearnVersionError, learnQueries } from './api'
import { addDays, dayKey, displayDate } from './dates'
import { downloadFile } from './download'
import { StudentDataSkeleton } from './LearnSkeleton'
import styles from './learn.module.scss'
import { LearnLink } from './navigation'
import {
  achievements,
  courseHasVocabulary,
  courseProgress,
  isLevel,
  liveStreak,
  passScore,
  xp,
} from './progress'
import { DailyGoal, exportState, importState, type StudentState } from './state-schema'
import { studentStore, useStudent } from './student-store'
import { useProfileLoading } from './sync'
import { CabinetUpdate, Meter, usePageTitle } from './View'

export function ProgressPage() {
  usePageTitle('Мой прогресс')
  const { state, hasSnapshot } = useStudent()
  const { data: courses } = useQuery(learnQueries.courses)
  const features = {
    vocabulary: courses?.some(courseHasVocabulary),
    placement: courses?.some(({ hasPlacement }) => hasPlacement),
    levels: courses?.some(({ modules }) => modules.some(isLevel)),
  }
  const profileLoading = useProfileLoading()
  const today = dayKey()
  const todayXp = state.activity[today] ?? 0
  const passed = Object.values(state.courses)
    .flatMap((course) => Object.values(course.lessons))
    .filter(({ score }) => score >= passScore).length
  if (profileLoading && !hasSnapshot) return <StudentDataSkeleton view="progress" />
  return (
    <>
      <header className={styles.hero}>
        <h1>Мой прогресс</h1>
        <dl className={styles.stats}>
          <div>
            <dt>Всего опыта</dt>
            <dd>{state.xp} XP</dd>
          </div>
          <div>
            <dt>Пройдено уроков</dt>
            <dd>{passed}</dd>
          </div>
          <div>
            <dt>Серия занятий</dt>
            <dd>{liveStreak(state, today)} дн.</dd>
          </div>
          <div>
            <dt>Лучшая серия</dt>
            <dd>{state.streak.best} дн.</dd>
          </div>
        </dl>
      </header>
      <section className={styles.panel} aria-labelledby="learn-daily-goal">
        <h2 id="learn-daily-goal">Дневная цель</h2>
        <Meter done={todayXp} total={state.dailyGoal} label="Опыт за сегодня" />
        <p className={styles.xpRules}>
          XP — очки за занятия. За первое завершение урока — {xp.lesson}, за повторное — {xp.replay}
          , за каждый верный ответ — {xp.exercise}, за результат 100% — ещё {xp.perfect}.
          {features.placement && ` За тест уровня — ${xp.test}.`}
          {features.vocabulary && ` За повтор карточки — ${xp.review}.`}
        </p>
        {todayXp >= state.dailyGoal && <p>Цель на сегодня выполнена.</p>}
        <GoalForm key={state.dailyGoal} goal={state.dailyGoal} />
        <ActivityWeek today={today} activity={state.activity} />
      </section>
      <CourseResults />
      <section aria-labelledby="learn-achievements">
        <h2 id="learn-achievements">Достижения</h2>
        <ul className={styles.achievements}>
          {achievements
            .filter(({ id, feature }) => !feature || features[feature] || state.achievements[id])
            .map(({ id, title, description }) => {
              const earned = state.achievements[id]
              return (
                <li key={id} className={styles.panel}>
                  <h3>{title}</h3>
                  <p>{description}</p>
                  <p className={styles.muted}>
                    {earned ? `Получено ${displayDate(earned)}` : 'Впереди'}
                  </p>
                </li>
              )
            })}
        </ul>
      </section>
      <Backup />
    </>
  )
}

function ActivityWeek({ today, activity }: { today: string; activity: StudentState['activity'] }) {
  const start = addDays(today, -6)
  const week = Array.from({ length: 7 }, (_, index) => {
    const date = addDays(start, index)
    return { date, amount: activity[date] ?? 0 }
  })
  const maximum = Math.max(1, ...week.map(({ amount }) => amount))
  const short = { day: 'numeric', month: 'short' } as const
  return (
    <div className={styles.weekBlock}>
      <div className={styles.weekHeading}>
        <h3>Последние 7 дней</h3>
        <span className={styles.muted}>
          {displayDate(start, short)} – {displayDate(today, short)}
        </span>
      </div>
      <ul className={styles.week} aria-label="Опыт по дням, XP">
        {week.map(({ date, amount }, index) => (
          <li
            key={date}
            aria-current={date === today ? 'date' : undefined}
            aria-label={`${displayDate(date, { weekday: 'long' })}, ${displayDate(date)}, ${amount} XP`}
            data-month-start={(index > 0 && date.endsWith('-01')) || undefined}
          >
            <span className={styles.weekTrack} aria-hidden="true">
              <span style={{ blockSize: `${(amount / maximum) * 100}%` }} />
            </span>
            <span>{displayDate(date, { weekday: 'short' })}</span>
            <time dateTime={date}>{Number(date.slice(-2))}</time>
            <strong>{amount}</strong>
          </li>
        ))}
      </ul>
    </div>
  )
}

function GoalForm({ goal }: { goal: number }) {
  const [value, setValue] = useState(String(goal))
  return (
    <form
      className={styles.row}
      onSubmit={(event) => {
        event.preventDefault()
        const parsed = DailyGoal.safeParse(Number(value))
        if (parsed.success) studentStore.update((state) => ({ ...state, dailyGoal: parsed.data }))
      }}
    >
      <label className={styles.field}>
        Цель в XP{' '}
        <input
          type="number"
          min="1"
          max="300"
          step="1"
          required
          value={value}
          onChange={(event) => setValue(event.target.value)}
        />
      </label>
      <button className={styles.button} type="submit" disabled={Number(value) === goal}>
        Сохранить цель
      </button>
    </form>
  )
}

function CourseResults() {
  const { data, error, isPending } = useQuery(learnQueries.courses)
  const { state } = useStudent()
  const hasResults = Object.values(state.courses).some(
    ({ placement, certificates }) => placement || Object.keys(certificates).length > 0,
  )
  if (!hasResults) return null
  if (error instanceof LearnVersionError) return <CabinetUpdate />
  if (isPending)
    return (
      <Skeleton className={styles.panel} label="Загружаем результаты курсов">
        <SkeletonBar shape="heading" width="medium" />
        <SkeletonBar width="medium" />
      </Skeleton>
    )
  const results = data?.flatMap((course) => {
    const progress = courseProgress(state, course.slug)
    const certificates = course.modules.filter(
      (module) => isLevel(module) && progress.certificates[module.id],
    )
    const { placement } = progress
    return placement || certificates.length ? [{ course, placement, certificates }] : []
  })
  if (!results?.length) return null
  return (
    <section aria-labelledby="learn-course-results">
      <h2 id="learn-course-results">Результаты курсов</h2>
      <ul className={styles.contents}>
        {results.map(({ course, placement, certificates }) => (
          <li key={course.slug}>
            <h3>
              <LearnLink to="/courses/$slug" params={{ slug: course.slug }}>
                {course.title}
              </LearnLink>
            </h3>
            {placement && (
              <p>
                <LearnLink to="/courses/$slug/test/result" params={{ slug: course.slug }}>
                  Результат теста · {placement.level}
                </LearnLink>
              </p>
            )}
            {certificates.map((module) => (
              <p key={module.id}>
                <LearnLink
                  to="/courses/$slug/certificate/$moduleId"
                  params={{ slug: course.slug, moduleId: module.id }}
                >
                  Сертификат {module.level}
                </LearnLink>
              </p>
            ))}
          </li>
        ))}
      </ul>
    </section>
  )
}

function Backup() {
  const { studentId } = useStudent()
  const [incoming, setIncoming] = useState<StudentState>()
  const [status, setStatus] = useState('')

  async function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget
    const file = input.files?.[0]
    input.value = ''
    if (!file) return
    setIncoming(undefined)
    setStatus('Читаем файл…')
    try {
      const parsed = importState(await file.text())
      setIncoming(parsed)
      setStatus(parsed ? 'Файл готов к загрузке.' : 'Выбери корректный файл экспорта прогресса.')
    } catch {
      setStatus('Не удалось прочитать файл.')
    }
  }

  return (
    <section className={styles.panel} aria-labelledby="learn-backup">
      <h2 id="learn-backup">Резервная копия</h2>
      <p>
        {studentId
          ? 'Копия содержит учебные данные из этого браузера. Полный экспорт доступен в аккаунте.'
          : 'Учебные данные хранятся в этом браузере. Скачай копию, чтобы перенести их на другое устройство.'}
      </p>
      <div className={styles.row}>
        <button
          className={styles.button}
          type="button"
          onClick={() =>
            downloadFile(
              new Blob([exportState(studentStore.getSnapshot().state)], {
                type: 'application/json',
              }),
              `averra-learn-${dayKey()}.json`,
            )
          }
        >
          Скачать прогресс
        </button>
        {!studentId && (
          <label className={styles.field}>
            Выбрать JSON{' '}
            <input
              type="file"
              accept="application/json,.json"
              onChange={(event) => void chooseFile(event)}
            />
          </label>
        )}
      </div>
      {!studentId && incoming && (
        <div className={styles.row}>
          <button
            className={styles.primary}
            type="button"
            onClick={() => {
              studentStore.update(() => incoming)
              setIncoming(undefined)
              setStatus('Прогресс загружен.')
            }}
          >
            Заменить текущий прогресс
          </button>
          <button
            className={styles.button}
            type="button"
            onClick={() => {
              setIncoming(undefined)
              setStatus('')
            }}
          >
            Отмена
          </button>
        </div>
      )}
      <p role="status">{status}</p>
    </section>
  )
}
