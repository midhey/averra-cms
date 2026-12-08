import { countRu, formatLearnPrice } from '@averra/schema'
import { useQuery } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { Button, buttonClassName } from '../ui/Button'
import { Card } from '../ui/Card'
import { TextInput } from '../ui/Field'
import { FolderCard } from '../ui/FolderCard'
import { HandNote } from '../ui/HandNote'
import { Icon } from '../ui/Icon'
import { SegmentedProgress } from '../ui/SegmentedProgress'
import { StatusPill, type StatusTone } from '../ui/StatusPill'
import { Sticker } from '../ui/Sticker'
import { Tape } from '../ui/Tape'
import { TextLink, textLinkClassName } from '../ui/TextLink'
import { LearnRequestError, learnQueries } from './api'
import { CabinetHeading } from './CabinetHeading'
import styles from './CatalogPage.module.scss'
import { CourseCover } from './CourseCover'
import cabinet from './cabinet.module.scss'
import { type CabinetCourse, courseSegments, useCabinetCourses } from './cabinet-courses'
import { activityWeek, dayKey, displayDate } from './dates'
import { lessonForms } from './HomeCourses'
import { CatalogSkeleton } from './LearnSkeleton'
import { LearnLink, tutorFormUrl } from './navigation'
import { offersForUnit } from './PurchasePanel'
import {
  courseHasVocabulary,
  lessonIsOpen,
  lessonsProgress,
  liveStreak,
  moduleResults,
} from './progress'
import { dueQueue } from './srs'
import type { StudentState } from './state-schema'
import { useStudent } from './student-store'
import { LoadFailure, usePageTitle } from './View'

const PAGE_SIZE = 12
const courseForms = ['курс', 'курса', 'курсов'] as const
const actionLink = textLinkClassName({ variant: 'action' })
const courseStates = {
  started: { label: 'Идёт', tone: 'info' },
  completed: { label: 'Пройден', tone: 'success' },
  new: { label: 'Не начат', tone: 'neutral' },
} as const

export function CatalogPage() {
  usePageTitle('Курсы')
  const { data: site } = useQuery(learnQueries.theme)
  const { state, studentId } = useStudent()
  const { courses, catalog, view } = useCabinetCourses(state, studentId)
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(PAGE_SIZE)
  const needle = query.trim().normalize('NFC').toLocaleLowerCase('ru')
  const shown = view.filter(({ course }) =>
    [course.title, course.description].some((text) =>
      text.normalize('NFC').toLocaleLowerCase('ru').includes(needle),
    ),
  )
  const mine = studentId
    ? shown.filter(
        ({ outline, study }) =>
          study?.lastStudiedAt || outline?.units.some(({ lessons }) => lessons.some(lessonIsOpen)),
      )
    : []
  const placement = catalog.find(({ hasPlacement }) => hasPlacement)
  const tutor = catalog.find(({ tutorFormPath }) => tutorFormPath)
  const tutorUrl = tutorFormUrl(tutor?.tutorFormPath, site?.siteUrl)
  const today = dayKey()

  if (courses.isPending) return <CatalogSkeleton />

  return (
    <>
      <CabinetHeading
        className={styles.heading}
        aside={
          <TextInput
            type="search"
            label="Поиск по курсам"
            placeholder="Найти курс"
            icon="search"
            hideLabel
            value={query}
            onChange={(event) => {
              setQuery(event.target.value)
              setLimit(PAGE_SIZE)
            }}
          />
        }
      >
        <HandNote>{catalog[0]?.cabinetIntro ?? 'Учись в своём темпе'}</HandNote>
        <h1>Курсы</h1>
      </CabinetHeading>
      <div className={cabinet.sections}>
        {mine.length > 0 && (
          <div className={styles.personal}>
            <section className={cabinet.section} aria-labelledby="learn-my-courses">
              <h2 id="learn-my-courses">Мои курсы</h2>
              {mine.map((entry) => (
                <MyCourse key={entry.course.slug} entry={entry} />
              ))}
            </section>
            <CatalogToday
              state={state}
              today={today}
              hasVocabulary={
                catalog.some(courseHasVocabulary) || Object.keys(state.vocab).length > 0
              }
              tutorUrl={tutorUrl}
            />
          </div>
        )}
        <section className={cabinet.section} aria-labelledby="learn-courses">
          <div className={styles.sectionHead}>
            <div className={styles.titleRow}>
              <h2 id="learn-courses">Все курсы</h2>
              {view.length > 0 && (
                <StatusPill tone="neutral" appearance="label">
                  {shown.length}
                </StatusPill>
              )}
            </div>
            {placement && (
              <Sticker tone={1} font="body" tilt="right" className={styles.test}>
                <Tape position="top-left" />
                <section aria-labelledby="learn-placement-title" className={styles.testInner}>
                  <div>
                    <h3 id="learn-placement-title">Не уверены в уровне?</h3>
                    <HandNote size="small" tone="text">
                      Тест подскажет, с чего начать
                    </HandNote>
                  </div>
                  <LearnLink
                    to="/courses/$slug/test"
                    params={{ slug: placement.slug }}
                    className={actionLink}
                  >
                    Пройти тест <Icon name="arrow-right" size={16} />
                  </LearnLink>
                </section>
              </Sticker>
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
          ) : shown.length === 0 ? (
            <p role="status">По этому запросу курсы не найдены.</p>
          ) : (
            <div className={styles.grid}>
              {shown.slice(0, limit).map((entry) => (
                <CourseCard
                  key={entry.course.slug}
                  entry={entry}
                  salesEnabled={site?.salesEnabled === true}
                />
              ))}
            </div>
          )}
          {shown.length > limit && (
            <Button className={styles.more} onClick={() => setLimit(limit + PAGE_SIZE)}>
              Показать ещё {countRu(shown.length - limit, courseForms)}
            </Button>
          )}
        </section>
        {mine.length === 0 && tutorUrl && <Tutor href={tutorUrl} />}
      </div>
    </>
  )
}

function Tutor({ href }: { href: string }) {
  return (
    <Card className={styles.tutor}>
      <p className={styles.asideLabel}>Преподаватель</p>
      <TextLink variant="action" href={href}>
        Занятия с преподавателем <Icon name="external" size={16} />
      </TextLink>
    </Card>
  )
}

function CatalogToday({
  state,
  today,
  hasVocabulary,
  tutorUrl,
}: {
  state: StudentState
  today: string
  hasVocabulary: boolean
  tutorUrl: string | undefined
}) {
  const due = dueQueue(state.vocab, today).length
  return (
    <aside className={styles.today} aria-label="Сегодня">
      <FolderCard
        label="Серия"
        value={countRu(liveStreak(state, today), ['день', 'дня', 'дней'])}
        tone={2}
        action="Посмотреть прогресс"
        link={(props) => <LearnLink to="/progress" {...props} />}
      >
        <ol className={styles.week} aria-label="Занятия за неделю">
          {activityWeek(state.activity, today).map(({ date, amount }) => (
            <li
              key={date}
              data-active={amount > 0 || undefined}
              aria-current={date === today ? 'date' : undefined}
            >
              {displayDate(date, { weekday: 'short' })}
              <span className="visually-hidden">
                {amount > 0 ? ' · были занятия' : ' · без занятий'}
              </span>
            </li>
          ))}
        </ol>
      </FolderCard>
      {hasVocabulary && (
        <FolderCard
          tone={1}
          label="Словарь"
          value={due}
          note="к повтору сегодня"
          action={due > 0 ? 'Повторить' : 'Открыть словарь'}
          link={(props) => (
            <LearnLink to="/vocab" search={due > 0 ? { review: true } : {}} {...props} />
          )}
        />
      )}
      {tutorUrl && <Tutor href={tutorUrl} />}
    </aside>
  )
}

function MyCourse({ entry: { course, outline, progress, study } }: { entry: CabinetCourse }) {
  const titleId = useId()
  if (!outline) return null
  const { done, total } = lessonsProgress(
    outline.units.flatMap(({ lessons }) => lessons),
    progress,
  )
  const completed = total > 0 && done === total
  const started = Boolean(study?.lastStudiedAt)
  const status = courseStates[completed ? 'completed' : started ? 'started' : 'new']
  const next = study?.next
  const segments = courseSegments(moduleResults(outline, progress))
  return (
    <Card as="article" padding="none" className={styles.myCard} aria-labelledby={titleId}>
      <CourseCover
        mediaId={course.coverMediaId === undefined ? outline.coverMediaId : course.coverMediaId}
        className={styles.myCover}
      />
      <div className={styles.myCopy}>
        <div className={styles.titleRow}>
          <h3 id={titleId}>{course.title}</h3>
          <StatusPill tone={status.tone}>{status.label}</StatusPill>
        </div>
        {next && (
          <p>
            {started ? 'Дальше' : 'Первый доступный урок'} · {next.lesson.title}
          </p>
        )}
        {segments.length > 0 && (
          <SegmentedProgress label={`Прогресс в курсе «${course.title}»`} progress={segments} />
        )}
        {total > 0 && (
          <p className={cabinet.muted}>
            Пройдено {done} из {countRu(total, ['урока', 'уроков', 'уроков'])}
          </p>
        )}
      </div>
      {next ? (
        <LearnLink
          to="/courses/$slug/lessons/$id"
          params={{ slug: course.slug, id: next.lesson.id }}
          className={buttonClassName({ variant: started ? 'primary' : 'secondary' })}
        >
          {started ? 'Продолжить' : 'Начать'} <Icon name="arrow-right" size={16} />
        </LearnLink>
      ) : (
        <LearnLink to="/courses/$slug" params={{ slug: course.slug }} className={buttonClassName()}>
          Открыть курс <Icon name="arrow-right" size={16} />
        </LearnLink>
      )}
    </Card>
  )
}

// Диапазон помещается в метку даже у курса из шести уровней.
export function levelLabel(levels: readonly string[]) {
  return levels.length > 2 ? `${levels[0]}–${levels.at(-1)}` : levels.join(' · ')
}

function CourseCard({
  entry: { course, outline, progress, study },
  salesEnabled,
}: {
  entry: CabinetCourse
  salesEnabled: boolean
}) {
  const titleId = useId()
  const units = outline?.units ?? []
  const lessons = units.flatMap(({ lessons }) => lessons)
  const { done, total } = lessonsProgress(lessons, progress)
  const open = lessons.some(lessonIsOpen)
  const free = lessons.filter(({ access }) => access === 'free').length
  const lockedUnits = units.filter(({ lessons }) => lessons.some((lesson) => !lessonIsOpen(lesson)))
  const { data: products } = useQuery(
    learnQueries.products(course.slug, salesEnabled && lockedUnits.length > 0),
  )
  const prices = salesEnabled
    ? lockedUnits.flatMap((unit) =>
        offersForUnit(products, unit).map(({ priceKopecks }) => priceKopecks),
      )
    : []
  const price = prices.length > 0 ? `от ${formatLearnPrice(Math.min(...prices))}` : undefined
  const completed = total > 0 && done === total
  const started = Boolean(study?.lastStudiedAt)
  let status: { label: string; tone: StatusTone } = courseStates.new
  if (completed) status = courseStates.completed
  else if (total > 0 && !open) status = { label: price ?? 'Доступ закрыт', tone: 'warning' }
  else if (started) status = courseStates.started
  else if (total > 0 && free === total) status = { label: 'Бесплатно', tone: 'success' }
  else if (free > 0) status = { label: `${free} бесплатно`, tone: 'success' }

  const levels = levelLabel([
    ...new Set(course.modules.flatMap(({ level }) => (level ? [level] : []))),
  ])
  const action = open || completed ? 'Открыть курс' : 'Посмотреть программу'
  const facts = [
    outline && countRu(total, lessonForms),
    levels,
    price !== status.label && price,
  ].filter(Boolean)
  return (
    <Card
      as="article"
      padding="none"
      className={styles.course}
      interactive
      aria-labelledby={titleId}
    >
      <CourseCover
        mediaId={course.coverMediaId === undefined ? outline?.coverMediaId : course.coverMediaId}
        className={styles.cover}
      />
      <div className={styles.courseBody}>
        {outline && (
          <StatusPill className={styles.status} tone={status.tone}>
            {status.label}
          </StatusPill>
        )}
        <h3 id={titleId}>{course.title}</h3>
        {course.description && <p className={styles.description}>{course.description}</p>}
        {facts.length > 0 && (
          <p className={styles.facts}>
            {facts.map((fact) => (
              <StatusPill key={String(fact)} tone="neutral" appearance="label">
                {fact}
              </StatusPill>
            ))}
          </p>
        )}
        <LearnLink
          to="/courses/$slug"
          params={{ slug: course.slug }}
          className={actionLink}
          aria-label={`${action}: ${course.title}`}
        >
          {action} <Icon name="arrow-right" size={16} />
        </LearnLink>
      </div>
    </Card>
  )
}
