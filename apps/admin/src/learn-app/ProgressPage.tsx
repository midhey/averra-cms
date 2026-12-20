import {
  countRu,
  type LearnCabinetAchievement,
  learnAchievementImagePath,
  pluralRu,
} from '@averra/schema'
import { useQuery } from '@tanstack/react-query'
import { type ChangeEvent, type CSSProperties, useEffect, useRef, useState } from 'react'
import { AchievementIcon } from '../ui/AchievementIcon'
import { Button, buttonClassName } from '../ui/Button'
import { Card } from '../ui/Card'
import { cx } from '../ui/cx'
import { Disclosure } from '../ui/Disclosure'
import { TextInput } from '../ui/Field'
import { FolderCard } from '../ui/FolderCard'
import { focusAfterRemoval } from '../ui/focus-after-removal'
import { HandNote } from '../ui/HandNote'
import { Icon } from '../ui/Icon'
import { PaperSheet } from '../ui/PaperSheet'
import { ProgressBar } from '../ui/ProgressBar'
import { Skeleton, SkeletonBar } from '../ui/Skeleton'
import { Stamp } from '../ui/Stamp'
import { Sticker } from '../ui/Sticker'
import { Tape } from '../ui/Tape'
import { textLinkClassName } from '../ui/TextLink'
import { LearnVersionError, learnQueries, useCabinetAchievements } from './api'
import { CabinetHeading } from './CabinetHeading'
import cabinet from './cabinet.module.scss'
import { useCabinetCourses } from './cabinet-courses'
import { activityWeek, dayKey, displayDate } from './dates'
import { downloadFile } from './download'
import { GoalRing } from './GoalRing'
import { StudentDataSkeleton } from './LearnSkeleton'
import { LearnLink } from './navigation'
import { ProgressCourses } from './ProgressCourses'
import styles from './ProgressPage.module.scss'
import {
  achievementProgress,
  closestAchievement,
  courseFeatures,
  liveStreak,
  passScore,
  visibleAchievements,
  xp,
} from './progress'
import { dueQueue } from './srs'
import { DailyGoal, exportState, importState, type StudentState } from './state-schema'
import { studentStore, useStudent } from './student-store'
import { useProfileLoading } from './sync'
import { CabinetUpdate, usePageTitle } from './View'

const actionLink = textLinkClassName({ variant: 'action' })
const days = ['день', 'дня', 'дней'] as const
const daysText = (count: number) => countRu(count, days)
const monthDay = { day: 'numeric', month: 'short' } as const
const number = new Intl.NumberFormat('ru-RU')

export function ProgressPage() {
  usePageTitle('Мой прогресс')
  const { state, hasSnapshot, studentId } = useStudent()
  const { courses, catalog, view, loadingOutlines } = useCabinetCourses(state, studentId)
  const definitions = useCabinetAchievements()
  const profileLoading = useProfileLoading()
  if (profileLoading && !hasSnapshot) return <StudentDataSkeleton view="progress" />

  const features = courseFeatures(catalog)
  const today = dayKey()
  const week = activityWeek(state.activity, today)
  const weekXp = week.reduce((sum, { amount }) => sum + amount, 0)
  const todayXp = week.at(-1)?.amount ?? 0
  const passed = Object.values(state.courses)
    .flatMap((course) => Object.values(course.lessons))
    .filter(({ score }) => score >= passScore).length
  const coursesWithPassed = Object.values(state.courses).filter((course) =>
    Object.values(course.lessons).some(({ score }) => score >= passScore),
  ).length
  const words = Object.keys(state.vocab).length
  const due = features.vocabulary || words > 0 ? dueQueue(state.vocab, today).length : undefined
  const achievements = visibleAchievements(state, features, definitions, catalog)
  const upcoming = view
    .flatMap(({ course, study }) =>
      study?.next
        ? [{ slug: course.slug, since: study.lastStudiedAt, lesson: study.next.lesson }]
        : [],
    )
    .sort((a, b) => b.since.localeCompare(a.since))[0]
  const nearest = closestAchievement(state, achievements)

  return (
    <>
      <CabinetHeading
        className={styles.heading}
        aside={<GoalCard done={todayXp} goal={state.dailyGoal} />}
      >
        <HandNote>
          каждый день понемногу <span aria-hidden="true">✎</span>
        </HandNote>
        <h1>Мой прогресс</h1>
        <p className={styles.lead}>
          Опыт, серия и словарь считаются по всем курсам. Ниже — что уже пройдено и какие награды на
          подходе.
        </p>
      </CabinetHeading>
      <div className={cabinet.sections}>
        <section className={styles.totals} aria-label="Итоги">
          <FolderCard
            label="Серия занятий"
            value={daysText(liveStreak(state, today))}
            note={`Рекорд — ${daysText(state.streak.best)}`}
            tone={2}
            tilt="left"
          />
          <FolderCard
            label="Всего опыта"
            value={`${number.format(state.xp)} XP`}
            note={`+${number.format(weekXp)} за неделю`}
            tone={3}
            tilt="right"
          />
          <FolderCard
            label="Пройдено уроков"
            value={number.format(passed)}
            note={
              coursesWithPassed > 0
                ? `в ${countRu(coursesWithPassed, ['курсе', 'курсах', 'курсах'])}`
                : undefined
            }
            tone={1}
            tilt="left"
          />
          {due !== undefined && (
            <FolderCard
              label="Слов в словаре"
              value={number.format(words)}
              note={`${due} ${pluralRu(due, ['ждёт', 'ждут', 'ждут'])} повтора`}
              tone={4}
              tilt="right"
            />
          )}
        </section>

        <div className={styles.weekLayout}>
          <section className={styles.activity} aria-labelledby="learn-week">
            <ActivityWeek week={week} today={today} goal={state.dailyGoal} />
            <Disclosure summary="Как считается XP" className={styles.rules}>
              <p>
                XP — очки за занятия. За первое завершение урока — {xp.lesson}, за повторное —{' '}
                {xp.replay}, за каждый верный ответ — {xp.exercise}, за результат 100% — ещё{' '}
                {xp.perfect}.{features.placement && ` За тест уровня — ${xp.test}.`}
                {due !== undefined && ` За повтор карточки — ${xp.review}.`}
              </p>
            </Disclosure>
          </section>
          {(upcoming || due !== undefined || nearest) && (
            <aside className={cabinet.section} aria-labelledby="learn-ahead">
              <div className={styles.sectionHead}>
                <HandNote>что дальше</HandNote>
                <h2 id="learn-ahead">Впереди</h2>
              </div>
              {upcoming && (
                <Card className={styles.upcoming}>
                  <p className={styles.label}>Следующий урок</p>
                  <strong>{upcoming.lesson.title}</strong>
                  <LearnLink
                    className={actionLink}
                    to="/courses/$slug/lessons/$id"
                    params={{ slug: upcoming.slug, id: upcoming.lesson.id }}
                  >
                    {upcoming.since ? 'Продолжить' : 'Начать'} <Icon name="arrow-right" size={16} />
                  </LearnLink>
                </Card>
              )}
              {due !== undefined && (
                <Card className={styles.aheadWords}>
                  <p className={styles.label}>Словарь</p>
                  <strong>
                    {due > 0
                      ? `${countRu(due, ['слово', 'слова', 'слов'])} к повтору`
                      : 'На сегодня всё повторено'}
                  </strong>
                  <LearnLink
                    className={actionLink}
                    to="/vocab"
                    search={due > 0 ? { review: true } : {}}
                  >
                    {due > 0 ? 'Повторить' : 'Открыть словарь'}{' '}
                    <Icon name="arrow-right" size={16} />
                  </LearnLink>
                </Card>
              )}
              {nearest && (
                <Sticker tone={1} font="body" tilt="none" className={styles.aheadReward}>
                  <p className={styles.label}>Ближайшая награда</p>
                  <strong>{nearest.title}</strong>
                  <p>{nearest.description}</p>
                  <AchievementMeter achievement={nearest} />
                </Sticker>
              )}
            </aside>
          )}
        </div>

        {courses.error instanceof LearnVersionError ? (
          <CabinetUpdate />
        ) : courses.isLoading || loadingOutlines ? (
          <Skeleton className={styles.activity} label="Загружаем результаты курсов">
            <SkeletonBar shape="heading" width="medium" />
            <SkeletonBar width="medium" />
          </Skeleton>
        ) : (
          <ProgressCourses view={view} />
        )}
        {achievements.length > 0 && <Achievements achievements={achievements} state={state} />}
        <Backup studentId={studentId} />
      </div>
    </>
  )
}

function GoalCard({ done, goal }: { done: number; goal: number }) {
  return (
    <PaperSheet rule="plain" className={styles.goal}>
      <Tape position="top-right" />
      <GoalRing done={done} goal={goal} />
      <div className={styles.goalText}>
        <h2 className={styles.label}>Дневная цель</h2>
        <strong>
          {done >= goal ? 'Цель на сегодня выполнена' : `Ещё ${goal - done} XP до цели`}
        </strong>
        <HandNote size="small">{goalHint(goal - done)}</HandNote>
        <Disclosure summary="Изменить цель" variant="action">
          {/* Без key: форма, пересозданная после сохранения, унесла бы фокус с кнопки на body */}
          <GoalForm goal={goal} />
        </Disclosure>
      </div>
    </PaperSheet>
  )
}

// Сколько это занятий: урок с упражнениями приносит около 20 XP
function goalHint(left: number) {
  if (left <= 0) return 'так держать!'
  const lessons = Math.ceil(left / 20)
  return lessons === 1
    ? '≈ один короткий урок'
    : `≈ ${countRu(lessons, ['урок', 'урока', 'уроков'])}`
}

function GoalForm({ goal }: { goal: number }) {
  const [value, setValue] = useState(String(goal))
  const [saved, setSaved] = useState<number>()
  const unchanged = Number(value) === goal
  // Цель сменили на другом устройстве: поле показывает новую
  useEffect(() => setValue(String(goal)), [goal])
  return (
    <form
      className={styles.goalForm}
      onSubmit={(event) => {
        event.preventDefault()
        if (unchanged) return
        const parsed = DailyGoal.safeParse(Number(value))
        if (!parsed.success) return
        studentStore.update((state) => ({ ...state, dailyGoal: parsed.data }))
        setSaved(parsed.data)
      }}
    >
      <TextInput
        type="number"
        label="Цель в XP"
        min="1"
        max="300"
        step="1"
        required
        value={value}
        onChange={(event) => setValue(event.target.value)}
      />
      {/* aria-disabled, а не disabled: после сохранения кнопка остаётся в фокусе */}
      <Button type="submit" aria-disabled={unchanged || undefined}>
        Сохранить цель
      </Button>
      {/* Область есть на странице заранее: диктор прочтёт текст, когда он в ней появится */}
      <p role="status" className="visually-hidden">
        {saved !== undefined && saved === goal ? `Цель сохранена: ${saved} XP в день` : ''}
      </p>
    </form>
  )
}

function ActivityWeek({
  week,
  today,
  goal,
}: {
  week: ReturnType<typeof activityWeek>
  today: string
  goal: number
}) {
  // Воздух над шкалой оставляет место для подписи самого высокого столбика и линии цели.
  const maximum = Math.max(goal, ...week.map(({ amount }) => amount)) * 1.15
  return (
    <>
      <div className={styles.weekHead}>
        <div className={styles.sectionHead}>
          <HandNote>как шла неделя</HandNote>
          <h2 id="learn-week">Последние 7 дней</h2>
        </div>
        <ul className={styles.legend} aria-label="Легенда графика">
          <li data-kind="met">цель выполнена</li>
          <li data-kind="below">меньше цели</li>
          <li data-kind="goal">цель {goal} XP</li>
        </ul>
      </div>
      <figure className={styles.chartCard}>
        <figcaption className="visually-hidden">
          Опыт по дням за неделю, {displayDate(week[0]?.date ?? today, monthDay)} –{' '}
          {displayDate(today, monthDay)}
        </figcaption>
        <ul
          className={styles.chart}
          aria-label="Опыт по дням, XP"
          style={{ '--goal-position': `${(goal / maximum) * 100}%` } as CSSProperties}
        >
          {week.map(({ date, amount }, index) => {
            const current = date === today
            const met = amount >= goal
            return (
              <li
                key={date}
                aria-current={current ? 'date' : undefined}
                aria-label={`${displayDate(date, { weekday: 'long' })}, ${displayDate(date)}, ${amount} XP · ${current ? 'сегодня, ' : ''}${met ? 'цель выполнена' : 'меньше цели'}`}
                data-kind={current ? 'today' : met ? 'met' : 'below'}
                data-month-start={(index > 0 && date.endsWith('-01')) || undefined}
              >
                <span className={styles.barTrack} aria-hidden="true">
                  <span
                    className={styles.bar}
                    style={{ blockSize: `${(amount / maximum) * 100}%` }}
                  >
                    <span>{amount > 0 ? `${amount} XP` : '–'}</span>
                  </span>
                </span>
                <span className={styles.day} aria-hidden="true">
                  {current ? 'сегодня' : displayDate(date, { weekday: 'short' })}
                </span>
              </li>
            )
          })}
        </ul>
      </figure>
    </>
  )
}

type EvaluatedAchievement = ReturnType<typeof visibleAchievements>[number]

function AchievementMeter({ achievement }: { achievement: EvaluatedAchievement }) {
  const { done, total } = achievementProgress(achievement)
  return (
    <div className={styles.meter}>
      <ProgressBar
        className={styles.meterBar}
        value={done}
        max={total}
        aria-label={`Выполнено: ${achievement.title}`}
      />
      <span>
        {done} / {total}
      </span>
    </div>
  )
}

function Achievements({
  achievements,
  state,
}: {
  achievements: EvaluatedAchievement[]
  state: StudentState
}) {
  const earnedCount = achievements.filter(({ id }) => state.achievements[id]).length
  const ordered = [...achievements].sort(
    (a, b) => Number(Boolean(state.achievements[b.id])) - Number(Boolean(state.achievements[a.id])),
  )
  return (
    <section className={cabinet.section} aria-labelledby="learn-achievements">
      <div className={styles.sectionHead}>
        <HandNote>штампы в тетради</HandNote>
        <div className={styles.titleRow}>
          <h2 id="learn-achievements">Достижения</h2>
          <p className={styles.count}>
            {earnedCount} из {achievements.length}
          </p>
        </div>
      </div>
      <ul className={styles.badges}>
        {ordered.map((achievement) => {
          const { id, title, description, mediaId } = achievement
          const earned = state.achievements[id]
          const icon = <BadgeImage key={mediaId} achievement={achievement} />
          return (
            <li key={id} className={styles.badge} data-earned={Boolean(earned) || undefined}>
              {earned ? (
                <Stamp size="small" className={styles.badgeIcon}>
                  {icon}
                </Stamp>
              ) : (
                <span className={styles.badgePlaceholder}>{icon}</span>
              )}
              <div className={styles.badgeText}>
                <h3>{title}</h3>
                <p>{description}</p>
                {earned ? (
                  <time dateTime={earned}>
                    Получено {displayDate(earned, { day: 'numeric', month: 'long' })}
                  </time>
                ) : (
                  <>
                    <p className="visually-hidden">Впереди</p>
                    <AchievementMeter achievement={achievement} />
                  </>
                )}
              </div>
            </li>
          )
        })}
      </ul>
    </section>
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

function Backup({ studentId }: { studentId?: string | undefined }) {
  const { data: site } = useQuery(learnQueries.theme)
  const [incoming, setIncoming] = useState<StudentState>()
  const fileInput = useRef<HTMLInputElement>(null)
  const [status, setStatus] = useState('')

  async function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget
    const file = input.files?.[0]
    input.value = ''
    if (!file) return
    setIncoming(undefined)
    setStatus('Читаем файл…')
    try {
      const parsed = importState(await file.text(), site?.progressImport)
      setIncoming(parsed)
      setStatus(parsed ? 'Файл готов к загрузке.' : 'Выбери корректный файл экспорта прогресса.')
    } catch {
      setStatus('Не удалось прочитать файл.')
    }
  }

  return (
    <section className={styles.backup} aria-labelledby="learn-backup">
      <div className={styles.backupText}>
        <h2 id="learn-backup">Резервная копия</h2>
        <p className={cabinet.muted}>
          {studentId
            ? 'Прогресс хранится в аккаунте. Можно скачать копию.'
            : 'Прогресс хранится в браузере. Скачай копию, чтобы перенести его на другое устройство.'}
        </p>
      </div>
      <div className={styles.backupActions}>
        <Button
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
        </Button>
        {!studentId && (
          <label className={cx(buttonClassName(), styles.fileButton)}>
            Загрузить из файла
            <input
              ref={fileInput}
              className="visually-hidden"
              type="file"
              accept="application/json,.json"
              onChange={(event) => void chooseFile(event)}
            />
          </label>
        )}
      </div>
      {!studentId && incoming && (
        <div className={styles.backupActions}>
          <Button
            variant="primary"
            onClick={() => {
              studentStore.update(() => incoming)
              setIncoming(undefined)
              setStatus('Прогресс загружен.')
              // Строка с нажатой кнопкой уходит: фокус — туда, откуда начинали, к выбору файла
              focusAfterRemoval([fileInput.current])
            }}
          >
            Заменить текущий прогресс
          </Button>
          <Button
            onClick={() => {
              setIncoming(undefined)
              setStatus('')
              focusAfterRemoval([fileInput.current])
            }}
          >
            Отмена
          </Button>
        </div>
      )}
      <p role="status" className={styles.status}>
        {status}
      </p>
    </section>
  )
}
