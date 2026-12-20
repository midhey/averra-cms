import { countRu, type LearnCabinetTheme, learnReferencePath, pluralRu } from '@averra/schema'
import { onlineManager, useQuery } from '@tanstack/react-query'
import { useSyncExternalStore } from 'react'
import { AchievementIcon } from '../ui/AchievementIcon'
import { buttonClassName } from '../ui/Button'
import { Card } from '../ui/Card'
import { cx } from '../ui/cx'
import { FolderCard } from '../ui/FolderCard'
import { HandNote } from '../ui/HandNote'
import { Icon } from '../ui/Icon'
import { Skeleton, SkeletonBar } from '../ui/Skeleton'
import { StatusPill } from '../ui/StatusPill'
import { PHONE_SCREEN, useMediaQuery } from '../ui/use-media-query'
import { learnQueries } from './api'
import { type CabinetCourse, useCabinetCourses } from './cabinet-courses'
import { dayKey, displayDate } from './dates'
import { GoalRing } from './GoalRing'
import { HomeCollage } from './HomeCollage'
import { HomeCourses, HomeLevelRoad, lessonForms } from './HomeCourses'
import { HomeHeading, HomeMark } from './HomeHeading'
import heading from './HomeHeading.module.scss'
import styles from './HomePage.module.scss'
import { LearnLink } from './navigation'
import { courseHasVocabulary, isLevel, liveStreak } from './progress'
import { ResumeCard } from './ResumeCard'
import { dueQueue } from './srs'
import type { StudentState } from './state-schema'
import { useStudent } from './student-store'
import { useProfileLoading } from './sync'
import { LoadFailure, usePageTitle } from './View'

const wordForms = ['слово', 'слова', 'слов'] as const

export function HomePage() {
  usePageTitle('Главная')
  const theme = useQuery(learnQueries.theme)
  const { state, studentId, hasSnapshot } = useStudent()
  const { catalog, courses, view, loadingOutlines } = useCabinetCourses(state, studentId)
  const profileLoading = useProfileLoading() && !hasSnapshot
  const online = useSyncExternalStore(
    onlineManager.subscribe,
    () => navigator.onLine && onlineManager.isOnline(),
  )
  const started = view
    .flatMap(({ outline, progress, study }) =>
      outline && study?.lastStudiedAt ? [{ outline, progress, study }] : [],
    )
    .sort((a, b) => b.study.lastStudiedAt.localeCompare(a.study.lastStudiedAt))
  const resume = started.find(({ study }) => study.next) ?? started[0]

  if (
    courses.isPending ||
    (!online && !courses.data) ||
    theme.isPending ||
    profileLoading ||
    loadingOutlines
  )
    return <HomeSkeleton />
  if (courses.error)
    return (
      <div className={styles.container}>
        <LoadFailure error={courses.error} retry={() => void courses.refetch()} />
      </div>
    )

  const site = theme.data
  const style = site?.home?.style ?? 'notebook'
  const notebook = style === 'notebook'
  const today = dayKey()
  const hasVocabulary = catalog.some(courseHasVocabulary)
  const due = hasVocabulary ? dueQueue(state.vocab, today).length : undefined
  const level =
    resume?.progress.placement ??
    view
      .map(({ progress }) => progress.placement)
      .filter((result) => result !== null)
      .sort((a, b) => b.takenAt.localeCompare(a.takenAt))[0]
  const name = state.name.trim()

  return (
    <div className={styles.home} data-home-style={style}>
      {resume ? (
        <section className={heading.paper} data-home-style={style}>
          <div className={cx(styles.container, styles.returning)}>
            <div className={styles.returningHead}>
              <div className={heading.copy}>
                {notebook ? (
                  <HandNote size="large" tilt="left">
                    С возвращением{name && `, ${name}`}!
                  </HandNote>
                ) : (
                  <p>С возвращением{name && `, ${name}`}!</p>
                )}
                <h1 className={heading.title}>
                  {resume.study.next ? (
                    <>
                      Продолжим с{' '}
                      <HomeMark notebook={notebook}>
                        урока {resume.study.next.lessonNumber}
                      </HomeMark>
                    </>
                  ) : (
                    'Ваши занятия'
                  )}
                </h1>
              </div>
              {level && (
                <p className={styles.level}>
                  <strong>{level.level}</strong> Уровень по тесту ·{' '}
                  <time dateTime={level.takenAt}>
                    {displayDate(level.takenAt, { day: 'numeric', month: 'long' })}
                  </time>
                </p>
              )}
            </div>
            <div className={styles.returningCards}>
              <ResumeCard
                course={resume.outline}
                progress={resume.progress}
                next={resume.study.next}
                started
              />
              <TodayCard state={state} today={today} due={due} />
            </div>
          </div>
        </section>
      ) : (
        <WelcomeHero site={site} view={view} notebook={notebook} />
      )}
      {view.length > 0 && (
        <HomeCourses view={view} returning={Boolean(resume)} notebook={notebook} />
      )}
      <HomeLevelRoad view={view} notebook={notebook} />
      <HomeTools
        view={view}
        due={due}
        todayXp={state.activity[today] ?? 0}
        dailyGoal={state.dailyGoal}
        notebook={notebook}
      />
    </div>
  )
}

function WelcomeHero({
  site,
  view,
  notebook,
}: {
  site: LearnCabinetTheme | undefined
  view: CabinetCourse[]
  notebook: boolean
}) {
  const first = view[0]
  const placement = view.find(({ course }) => course.hasPlacement)?.course
  const start = view.find(({ study }) => study?.next)
  const next = start?.study?.next
  const lessons = first?.publicOutline?.units.flatMap(({ lessons }) => lessons) ?? []
  const freeCount = lessons.filter(({ access }) => access === 'free').length
  const collage = notebook && Boolean(first)
  // Макеты: кнопки первого экрана — xl, на телефоне (HomeV3Mobile) — обычного размера во всю
  // ширину. Размер — пропсом мастера, а не правилом страницы поверх xl
  const heroSize = useMediaQuery(PHONE_SCREEN) ? 'medium' : 'xl'
  const actionClass = buttonClassName({
    variant: placement ? 'secondary' : 'primary',
    size: heroSize,
  })
  return (
    <section
      className={cx(heading.paper, styles.welcomeBand)}
      data-home-style={notebook ? 'notebook' : 'plain'}
    >
      <div
        className={cx(styles.container, styles.welcome)}
        data-with-collage={collage || undefined}
      >
        <div className={styles.welcomeCopy}>
          <HomeHeading home={site?.home} course={first?.course} siteName={site?.name} />
          {first && (
            <div className={styles.heroActions}>
              {placement && (
                <LearnLink
                  className={buttonClassName({ variant: 'primary', size: heroSize })}
                  to="/courses/$slug/test"
                  params={{ slug: placement.slug }}
                >
                  Узнать свой уровень <Icon name="arrow-right" />
                </LearnLink>
              )}
              {start && next ? (
                <LearnLink
                  className={actionClass}
                  to="/courses/$slug/lessons/$id"
                  params={{ slug: start.course.slug, id: next.lesson.id }}
                >
                  Сразу к урокам
                </LearnLink>
              ) : (
                <LearnLink
                  className={actionClass}
                  to="/courses/$slug"
                  params={{ slug: first.course.slug }}
                >
                  Сразу к урокам
                </LearnLink>
              )}
            </div>
          )}
          {lessons.length > 0 && (
            // biome-ignore lint/a11y/noRedundantRoles: Safari теряет семантику списка без стандартных маркеров.
            <ul role="list" className={styles.badges} aria-label="Коротко о курсе">
              <li>
                <StatusPill appearance="label" tone="level-1" size="large">
                  {countRu(lessons.length, lessonForms)}
                </StatusPill>
              </li>
              {freeCount > 0 && (
                <>
                  <li>
                    <StatusPill appearance="label" tone="level-2" size="large">
                      {freeCount} бесплатно
                    </StatusPill>
                  </li>
                  <li>
                    <StatusPill appearance="label" tone="level-3" size="large">
                      без регистрации
                    </StatusPill>
                  </li>
                </>
              )}
            </ul>
          )}
        </div>
        {collage && (
          <HomeCollage
            level={first?.course.modules.find(isLevel)?.level}
            sample={site?.home?.sample}
          />
        )}
      </div>
    </section>
  )
}

function TodayCard({
  state,
  today,
  due,
}: {
  state: StudentState
  today: string
  due?: number | undefined
}) {
  const xp = state.activity[today] ?? 0
  const streak = liveStreak(state, today)
  return (
    <Card as="section" className={styles.today} aria-labelledby="learn-home-today">
      <h2 id="learn-home-today">Сегодня</h2>
      <div className={styles.todayGoal}>
        <GoalRing done={xp} goal={state.dailyGoal} className={styles.ring} />
        <p>{xp >= state.dailyGoal ? 'Цель выполнена' : `Ещё ${state.dailyGoal - xp} XP до цели`}</p>
      </div>
      {/* biome-ignore lint/a11y/noRedundantRoles: Safari теряет семантику списка без стандартных маркеров. */}
      <ul role="list" className={styles.facts}>
        <li>
          <AchievementIcon name="flame" size={18} /> {countRu(streak, ['день', 'дня', 'дней'])}{' '}
          подряд
        </li>
        {due !== undefined && (
          <li>
            <Icon name="book" /> {countRu(due, wordForms)} к повтору
          </li>
        )}
      </ul>
      {due !== undefined && due > 0 && (
        <LearnLink to="/vocab" className={buttonClassName()}>
          Повторить слова
        </LearnLink>
      )}
    </Card>
  )
}

const cardForms = ['карточка', 'карточки', 'карточек'] as const

function HomeTools({
  view,
  due,
  todayXp,
  dailyGoal,
  notebook,
}: {
  view: CabinetCourse[]
  due: number | undefined
  todayXp: number
  dailyGoal: number
  notebook: boolean
}) {
  const references = view
    .map(({ course, publicOutline }) => publicOutline ?? course)
    .filter(({ hasReference }) => hasReference)
  const articleCount = references.every(
    ({ referenceArticleCount }) => referenceArticleCount !== undefined,
  )
    ? references.reduce(
        (total, { referenceArticleCount }) => total + (referenceArticleCount ?? 0),
        0,
      )
    : undefined

  return (
    <nav className={cx(styles.contentWidth, styles.tools)} aria-label="Инструменты">
      {due !== undefined && (
        <FolderCard
          label="Словарь"
          value={due}
          note={`${pluralRu(due, wordForms)} к повтору сегодня`}
          action="Открыть словарь"
          tone={3}
          tilt={notebook ? 'left' : 'none'}
          link={(props) => (
            <LearnLink
              to="/vocab"
              aria-label={`Открыть словарь: ${countRu(due, wordForms)} к повтору сегодня`}
              {...props}
            />
          )}
        />
      )}
      <FolderCard
        label="Прогресс"
        value={`${todayXp} XP`}
        note={`цель дня — ${dailyGoal} XP`}
        action="Мой прогресс"
        tone={2}
        tilt={notebook ? 'right' : 'none'}
        link={(props) => (
          <LearnLink to="/progress" aria-label={`Мой прогресс: ${todayXp} XP сегодня`} {...props} />
        )}
      />
      {references.length > 0 && (
        <FolderCard
          label="Справочник"
          value={articleCount}
          note={
            articleCount === undefined
              ? 'карточки по грамматике'
              : `${pluralRu(articleCount, cardForms)} по грамматике`
          }
          action="В картотеку"
          tilt={notebook ? 'left' : 'none'}
          link={(props) => (
            <a
              href={learnReferencePath}
              aria-label={
                articleCount === undefined
                  ? undefined
                  : `В картотеку: ${countRu(articleCount, cardForms)} по грамматике`
              }
              {...props}
            />
          )}
        />
      )}
    </nav>
  )
}

function HomeSkeleton() {
  return (
    <Skeleton className={styles.home} label="Загружаем главную">
      <div className={cx(styles.container, styles.welcome, styles.pending)} aria-hidden="true">
        <div className={styles.welcomeCopy}>
          <SkeletonBar width="short" />
          <SkeletonBar shape="heading" width="medium" />
          <SkeletonBar />
          <SkeletonBar shape="control" width="short" />
        </div>
        <SkeletonBar shape="card" />
      </div>
      <div className={cx(styles.contentWidth, styles.courses)} aria-hidden="true">
        <SkeletonBar shape="heading" width="short" />
        <div className={styles.courseGrid} data-pair>
          <SkeletonBar shape="card" />
          <SkeletonBar shape="card" />
        </div>
      </div>
    </Skeleton>
  )
}
