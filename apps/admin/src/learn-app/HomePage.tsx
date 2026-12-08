import { ExercisePlayer } from '@averra/blocks/learn-player'
import { countRu, type LearnCabinetTheme, learnReferencePath } from '@averra/schema'
import { onlineManager, useQuery } from '@tanstack/react-query'
import { type ReactNode, useSyncExternalStore } from 'react'
import { AchievementIcon } from '../ui/AchievementIcon'
import { cx } from '../ui/cx'
import { Icon, type IconName } from '../ui/Icon'
import { Skeleton, SkeletonBar } from '../ui/Skeleton'
import { learnQueries } from './api'
import { type CabinetCourse, useCabinetCourses } from './cabinet-courses'
import { dayKey, displayDate } from './dates'
import { GoalRing } from './GoalRing'
import { HomeCourses, HomeLevelRoad, lessonForms } from './HomeCourses'
import { HomeHeading, HomeMark } from './HomeHeading'
import heading from './HomeHeading.module.scss'
import styles from './HomePage.module.scss'
import layout from './learn.module.scss'
import { LearnLink } from './navigation'
import { courseHasVocabulary, liveStreak } from './progress'
import { ResumeCard } from './ResumeCard'
import { SiteScale } from './SiteScale'
import { dueQueue } from './srs'
import type { StudentState } from './state-schema'
import page from './student.module.scss'
import { useStudent } from './student-store'
import { useProfileLoading } from './sync'
import { LoadFailure, usePageTitle } from './View'

const wordForms = ['слово', 'слова', 'слов'] as const

function firstFreeLesson(view: CabinetCourse[]) {
  for (const { publicOutline } of view) {
    const lesson = publicOutline?.units
      .flatMap(({ lessons }) => lessons)
      .find(({ access }) => access === 'free')
    if (lesson && publicOutline) return { slug: publicOutline.slug, lesson }
  }
}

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
  const free = resume ? undefined : firstFreeLesson(view)
  const example = useQuery({
    ...learnQueries.lesson(free?.slug ?? '', free?.lesson.id ?? ''),
    enabled: Boolean(free) && !profileLoading && !loadingOutlines,
    refetchOnReconnect: true,
  })
  const exercise = example.error
    ? undefined
    : example.data?.blocks.find(({ type, props }) => type === 'exercise' && props.type === 'choice')

  if (
    courses.isPending ||
    (!online && !courses.data) ||
    theme.isPending ||
    profileLoading ||
    loadingOutlines ||
    (online && example.isLoading)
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
                <p className={heading.note}>С возвращением{name && `, ${name}`}!</p>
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
        <WelcomeHero site={site} view={view}>
          {free && exercise?.type === 'exercise' && example.data?.access === 'free' && (
            <figure className={styles.example}>
              <figcaption>Попробуйте задание из урока «{free.lesson.title}»</figcaption>
              {/* Сам плеер проверяет ответ. Без обработчика попытка остаётся внутри карточки. */}
              <SiteScale>
                <ExercisePlayer
                  key={`${free.slug}/${free.lesson.id}`}
                  exercise={exercise.props}
                  language="und"
                  stamp={notebook}
                />
              </SiteScale>
            </figure>
          )}
        </WelcomeHero>
      )}
      {view.length > 0 && <HomeCourses view={view} returning={Boolean(resume)} />}
      <HomeLevelRoad view={view} notebook={notebook} />
      <HomeTools view={view} due={due} todayXp={state.activity[today] ?? 0} />
    </div>
  )
}

function WelcomeHero({
  site,
  view,
  children,
}: {
  site: LearnCabinetTheme | undefined
  view: CabinetCourse[]
  children?: ReactNode
}) {
  const first = view[0]
  const placement = view.find(({ course }) => course.hasPlacement)?.course
  const start = view.find(({ study }) => study?.next)
  const next = start?.study?.next
  const lessons = first?.publicOutline?.units.flatMap(({ lessons }) => lessons) ?? []
  const freeCount = lessons.filter(({ access }) => access === 'free').length
  return (
    <section className={heading.paper} data-home-style={site?.home?.style ?? 'notebook'}>
      <div className={cx(styles.container, styles.welcome)}>
        <div className={styles.welcomeCopy}>
          <HomeHeading home={site?.home} course={first?.course} siteName={site?.name} />
          {first && (
            <div className={layout.row}>
              {placement && (
                <LearnLink
                  className={layout.primary}
                  to="/courses/$slug/test"
                  params={{ slug: placement.slug }}
                >
                  Узнать свой уровень <Icon name="arrow-right" />
                </LearnLink>
              )}
              {start && next ? (
                <LearnLink
                  className={placement ? layout.button : layout.primary}
                  to="/courses/$slug/lessons/$id"
                  params={{ slug: start.course.slug, id: next.lesson.id }}
                >
                  Сразу к урокам
                </LearnLink>
              ) : (
                <LearnLink
                  className={placement ? layout.button : layout.primary}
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
            <ul role="list" className={styles.facts} aria-label="Коротко о курсе">
              <li>
                <Icon name="book" /> {countRu(lessons.length, lessonForms)}
              </li>
              {freeCount > 0 && (
                <>
                  <li>
                    <Icon name="check" /> {countRu(freeCount, lessonForms)} бесплатно
                  </li>
                  <li>
                    <Icon name="unlock" /> Без регистрации
                  </li>
                </>
              )}
            </ul>
          )}
        </div>
        {children}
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
    <section className={cx(page.card, styles.today)} aria-labelledby="learn-home-today">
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
        <LearnLink to="/vocab" className={layout.button}>
          Повторить слова
        </LearnLink>
      )}
    </section>
  )
}

function HomeTools({
  view,
  due,
  todayXp,
}: {
  view: CabinetCourse[]
  due: number | undefined
  todayXp: number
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
        <LearnLink to="/vocab" className={styles.toolTile}>
          <ToolContent
            icon="book"
            title="Словарь"
            detail={`${countRu(due, wordForms)} к повтору`}
          />
        </LearnLink>
      )}
      <LearnLink to="/progress" className={styles.toolTile}>
        <ToolContent icon="status" title="Прогресс" detail={`${todayXp} XP сегодня`} />
      </LearnLink>
      {references.length > 0 && (
        <a href={learnReferencePath} className={styles.toolTile}>
          <ToolContent
            icon="pages"
            title="Справочник"
            detail={
              articleCount === undefined
                ? undefined
                : countRu(articleCount, ['статья', 'статьи', 'статей'])
            }
          />
        </a>
      )}
    </nav>
  )
}

function ToolContent({
  icon,
  title,
  detail,
}: {
  icon: IconName
  title: string
  detail?: string | undefined
}) {
  return (
    <>
      <span className={styles.toolIcon}>
        <Icon name={icon} size={23} />
      </span>
      <span className={styles.toolCopy}>
        <strong>{title}</strong>
        {detail && <span>{detail}</span>}
      </span>
    </>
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
