import { type LearnCabinetAchievement, learnAchievementImagePath, pluralRu } from '@averra/schema'
import { useQuery } from '@tanstack/react-query'
import { type ChangeEvent, type CSSProperties, useState } from 'react'
import { AchievementIcon } from '../ui/AchievementIcon'
import { Disclosure } from '../ui/Disclosure'
import { Skeleton, SkeletonBar } from '../ui/Skeleton'
import { LearnVersionError, learnQueries, useCabinetAchievements } from './api'
import { addDays, dayKey, displayDate } from './dates'
import { downloadFile } from './download'
import { GoalRing } from './GoalRing'
import { StudentDataSkeleton } from './LearnSkeleton'
import styles from './learn.module.scss'
import { LearnLink } from './navigation'
import {
  courseFeatures,
  courseProgress,
  isLevel,
  liveStreak,
  passScore,
  visibleAchievements,
  xp,
} from './progress'
import { DailyGoal, exportState, importState, type StudentState } from './state-schema'
import page from './student.module.scss'
import { studentStore, useStudent } from './student-store'
import { useProfileLoading } from './sync'
import { CabinetUpdate, usePageTitle } from './View'

const days = ['день', 'дня', 'дней'] as const
const daysText = (count: number) => `${count} ${pluralRu(count, days)}`

export function ProgressPage() {
  usePageTitle('Мой прогресс')
  const { state, hasSnapshot } = useStudent()
  const { data: courses } = useQuery(learnQueries.courses)
  const definitions = useCabinetAchievements()
  const features = courseFeatures(courses)
  const profileLoading = useProfileLoading()
  const today = dayKey()
  const todayXp = state.activity[today] ?? 0
  const passed = Object.values(state.courses)
    .flatMap((course) => Object.values(course.lessons))
    .filter(({ score }) => score >= passScore).length
  if (profileLoading && !hasSnapshot) return <StudentDataSkeleton view="progress" />
  const achievements = visibleAchievements(state, features, definitions, courses)
  return (
    <>
      <header className={page.head}>
        <p className={page.eyebrow}>
          {displayDate(today, { weekday: 'long', day: 'numeric', month: 'long' })}
        </p>
        <h1>Мой прогресс</h1>
      </header>
      <section className={page.today} aria-label="Сегодня">
        <GoalCard done={todayXp} goal={state.dailyGoal} />
        <StreakCard state={state} today={today} />
        <dl className={page.totals}>
          <div>
            <dt>Всего опыта</dt>
            <dd>{state.xp} XP</dd>
          </div>
          <div>
            <dt>Пройдено уроков</dt>
            <dd>{passed}</dd>
          </div>
          {features.vocabulary && (
            <div>
              <dt>Слов в словаре</dt>
              <dd>{Object.keys(state.vocab).length}</dd>
            </div>
          )}
        </dl>
      </section>
      <section className={page.card} aria-labelledby="learn-week">
        <ActivityWeek today={today} activity={state.activity} goal={state.dailyGoal} />
        <p className={page.note}>
          XP — очки за занятия. За первое завершение урока — {xp.lesson}, за повторное — {xp.replay}
          , за каждый верный ответ — {xp.exercise}, за результат 100% — ещё {xp.perfect}.
          {features.placement && ` За тест уровня — ${xp.test}.`}
          {features.vocabulary && ` За повтор карточки — ${xp.review}.`}
        </p>
      </section>
      <CourseResults />
      {achievements.length > 0 && (
        <section className={page.section} aria-labelledby="learn-achievements">
          <Achievements achievements={achievements} state={state} />
        </section>
      )}
      <Backup />
    </>
  )
}

function GoalCard({ done, goal }: { done: number; goal: number }) {
  return (
    <div className={page.goal}>
      <GoalRing done={done} goal={goal} />
      <div className={page.goalText}>
        <h2 id="learn-daily-goal">Дневная цель</h2>
        <p>{done >= goal ? 'Цель на сегодня выполнена.' : `Ещё ${goal - done} XP до цели.`}</p>
        <Disclosure className={page.goalEdit} summary="Изменить цель">
          <GoalForm key={goal} goal={goal} />
        </Disclosure>
      </div>
    </div>
  )
}

function StreakCard({ state, today }: { state: StudentState; today: string }) {
  const current = liveStreak(state, today)
  const start = addDays(today, -6)
  const week = Array.from({ length: 7 }, (_, index) => addDays(start, index))
  return (
    <div className={page.card}>
      <div className={page.streakHead}>
        <div>
          <p className={page.label}>Серия занятий</p>
          <p className={page.big}>{daysText(current)}</p>
        </div>
        <AchievementIcon name="flame" size={36} />
      </div>
      <ol className={page.streakDays} aria-label="Занятия за неделю">
        {week.map((date) => {
          const studied = (state.activity[date] ?? 0) > 0
          return (
            <li
              key={date}
              data-studied={studied || undefined}
              aria-current={date === today ? 'date' : undefined}
            >
              <span aria-hidden="true" />
              {displayDate(date, { weekday: 'short' })}
              <span className={page.hidden}>{studied ? ' — занимались' : ' — без занятий'}</span>
            </li>
          )
        })}
      </ol>
      <p className={page.note}>Лучшая серия — {daysText(state.streak.best)}.</p>
    </div>
  )
}

function ActivityWeek({
  today,
  activity,
  goal,
}: {
  today: string
  activity: StudentState['activity']
  goal: number
}) {
  const start = addDays(today, -6)
  const week = Array.from({ length: 7 }, (_, index) => {
    const date = addDays(start, index)
    return { date, amount: activity[date] ?? 0 }
  })
  // Шкала не ниже цели, чтобы пунктир цели всегда был внутри графика.
  const maximum = Math.max(1, goal, ...week.map(({ amount }) => amount))
  const total = week.reduce((sum, { amount }) => sum + amount, 0)
  const short = { day: 'numeric', month: 'short' } as const
  return (
    <>
      <div className={page.sectionHead}>
        <h2 id="learn-week">Последние 7 дней</h2>
        <p className={page.note}>
          {total} XP · {displayDate(start, short)} – {displayDate(today, short)} · пунктир — дневная
          цель
        </p>
      </div>
      <ul
        className={page.week}
        aria-label="Опыт по дням, XP"
        style={{ '--goal': `${(goal / maximum) * 100}%` } as CSSProperties}
      >
        {week.map(({ date, amount }, index) => (
          <li
            key={date}
            aria-current={date === today ? 'date' : undefined}
            aria-label={`${displayDate(date, { weekday: 'long' })}, ${displayDate(date)}, ${amount} XP`}
            data-month-start={(index > 0 && date.endsWith('-01')) || undefined}
          >
            <span className={page.bar} aria-hidden="true">
              <span style={{ blockSize: `${(amount / maximum) * 100}%` }}>
                <strong>{amount}</strong>
              </span>
            </span>
            <span aria-hidden="true">
              {displayDate(date, { weekday: 'short' })}{' '}
              <time dateTime={date}>{Number(date.slice(-2))}</time>
            </span>
          </li>
        ))}
      </ul>
    </>
  )
}

function Achievements({
  state,
  achievements: shown,
}: {
  state: StudentState
  achievements: ReturnType<typeof visibleAchievements>
}) {
  const open = shown.filter(({ id }) => state.achievements[id]).length
  return (
    <>
      <div className={page.sectionHead}>
        <h2 id="learn-achievements">Достижения</h2>
        <p className={page.note}>
          Открыто {open} из {shown.length}
        </p>
      </div>
      <ul className={page.badges}>
        {shown.map((achievement) => {
          const { id, title, description, progress, mediaId } = achievement
          const earned = state.achievements[id]
          const step = earned ? undefined : progress
          const done = step && Math.min(step.done, step.total)
          return (
            <li key={id} data-earned={earned ? true : undefined}>
              <div className={page.badgeHead}>
                <span className={page.badgeIcon}>
                  <BadgeImage key={mediaId} achievement={achievement} />
                </span>
                <span className={page.badgeState}>
                  {earned
                    ? `Получено ${displayDate(earned, { day: 'numeric', month: 'long' })}`
                    : 'Впереди'}
                </span>
              </div>
              <h3>{title}</h3>
              <p>{description}</p>
              {step && (
                <div className={page.badgeMeter}>
                  <progress value={done} max={step.total} aria-label={`${title}: выполнено`} />
                  <span>
                    {done} / {step.total}
                  </span>
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </>
  )
}

function BadgeImage({ achievement }: { achievement: LearnCabinetAchievement }) {
  const [failed, setFailed] = useState(false)
  return achievement.mediaId && !failed ? (
    <img
      src={learnAchievementImagePath(achievement.mediaId)}
      alt={achievement.title}
      onError={() => setFailed(true)}
    />
  ) : (
    <AchievementIcon name={achievement.icon} />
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
    <section className={page.backup} aria-labelledby="learn-backup">
      <div>
        <h2 id="learn-backup">Резервная копия</h2>
        <p className={page.note}>
          {studentId
            ? 'Копия содержит учебные данные из этого браузера. Полный экспорт доступен в аккаунте.'
            : 'Учебные данные хранятся в этом браузере. Скачай копию, чтобы перенести их на другое устройство.'}
        </p>
      </div>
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
          // Поле файла спрятано в подписи-кнопке: системная «Выберите файл» выбивалась из дизайна.
          <label className={page.fileButton}>
            Загрузить из файла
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
      <p role="status" className={page.status}>
        {status}
      </p>
    </section>
  )
}
