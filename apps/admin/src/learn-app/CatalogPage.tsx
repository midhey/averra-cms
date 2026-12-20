import { countRu, formatLearnPrice, pluralRu } from '@averra/schema'
import { useQuery } from '@tanstack/react-query'
import { useId, useRef, useState } from 'react'
import { Button, buttonClassName } from '../ui/Button'
import { Card } from '../ui/Card'
import { cx } from '../ui/cx'
import { EmptyState } from '../ui/EmptyState'
import { TextInput } from '../ui/Field'
import { FilterChips } from '../ui/FilterChips'
import { FolderCard } from '../ui/FolderCard'
import { focusAfterRemoval } from '../ui/focus-after-removal'
import { HandNote } from '../ui/HandNote'
import { Icon } from '../ui/Icon'
import { SegmentedProgress } from '../ui/SegmentedProgress'
import { StatusPill } from '../ui/StatusPill'
import { Sticker } from '../ui/Sticker'
import { Tape } from '../ui/Tape'
import { PHONE_SCREEN, useMediaQuery } from '../ui/use-media-query'
import { LearnRequestError, learnQueries } from './api'
import { CabinetHeading } from './CabinetHeading'
import styles from './CatalogPage.module.scss'
import { CourseCover } from './CourseCover'
import cabinet from './cabinet.module.scss'
import { type CabinetCourse, courseSegments, useCabinetCourses } from './cabinet-courses'
import { dayKey, displayDate } from './dates'
import { lessonForms } from './HomeCourses'
import { CatalogSkeleton } from './LearnSkeleton'
import { LearnLink, tutorFormUrl } from './navigation'
import { offersForUnit } from './PurchasePanel'
import {
  courseHasVocabulary,
  isLevel,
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
const ALL = ''
const courseForms = ['курс', 'курса', 'курсов'] as const
type CourseTone = 'new' | 'started' | 'done' | 'free' | 'paid'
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
  // На телефоне страница короче: шесть курсов, дальше — «Показать ещё» (макет)
  const pageSize = useMediaQuery(PHONE_SCREEN) ? 6 : PAGE_SIZE
  const [limit, setLimit] = useState(PAGE_SIZE)
  const grid = useRef<HTMLDivElement>(null)
  const visible = Math.min(limit, limit === PAGE_SIZE ? pageSize : limit)
  const [category, setCategory] = useState(ALL)
  const needle = query.trim().normalize('NFC').toLocaleLowerCase('ru')
  const found = view.filter(({ course }) =>
    [course.title, course.description].some((text) =>
      text.normalize('NFC').toLocaleLowerCase('ru').includes(needle),
    ),
  )
  // Фильтр по категориям появляется, когда у курсов заполнено поле «Категория» хотя бы в двух
  // группах; число у фильтра — курсы под ним с учётом поиска
  const categories = [
    ...new Set(view.flatMap(({ course }) => (course.category ? [course.category] : []))),
  ]
  const filters =
    categories.length > 1
      ? [
          { value: ALL, label: 'Все', count: found.length },
          ...categories.map((name) => ({
            value: name,
            label: name,
            count: found.filter(({ course }) => course.category === name).length,
          })),
        ]
      : []
  const active = filters.some(({ value }) => value === category) ? category : ALL
  const shown = active === ALL ? found : found.filter(({ course }) => course.category === active)
  // Итог поиска и фильтра — для диктора, в постоянной области статуса (ниже): область, которая
  // появилась вместе с текстом, часть дикторов не читает
  const filtering = needle !== '' || active !== ALL
  const searchStatus = !filtering
    ? ''
    : shown.length === 0
      ? 'Курсов не найдено'
      : `Найдено: ${countRu(shown.length, courseForms)}`
  // «Мои курсы» — начатые или купленные, пока не пройдены (макет): бесплатные курсы без начала
  // и пройденные остаются в общем каталоге со своими метками
  const mine = studentId
    ? found.filter(({ outline, study, progress }) => {
        const lessons = outline?.units.flatMap((unit) => unit.lessons) ?? []
        const { done, total } = lessonsProgress(lessons, progress)
        const owned = lessons.some(({ granted }) => granted === true)
        return (Boolean(study?.lastStudiedAt) || owned) && !(total > 0 && done === total)
      })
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
            size="large"
            hideLabel
            value={query}
            onChange={(event) => {
              setQuery(event.target.value)
              setLimit(PAGE_SIZE)
            }}
          />
        }
      >
        <HandNote>
          {catalog[0]?.cabinetIntro ?? 'Учитесь в своём темпе'} <span aria-hidden="true">✎</span>
        </HandNote>
        <h1>Курсы</h1>
      </CabinetHeading>
      <div className={cabinet.sections}>
        {mine.length > 0 && (
          <div className={styles.personal}>
            <section className={cabinet.section} aria-labelledby="learn-my-courses">
              <div>
                <HandNote>ваши тетради</HandNote>
                <h2 id="learn-my-courses" className={styles.sectionTitle}>
                  Мои курсы
                </h2>
              </div>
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
              tutor={site?.tutor}
            />
          </div>
        )}
        <section className={cx(cabinet.section, styles.all)} aria-labelledby="learn-courses">
          <div className={styles.sectionHead}>
            <div>
              {mine.length > 0 && <HandNote>выберите следующую тетрадь</HandNote>}
              <div className={styles.titleRow}>
                <h2 id="learn-courses" className={styles.sectionTitle}>
                  Все курсы
                </h2>
                {view.length > 0 && <span className={styles.count}>{shown.length}</span>}
              </div>
            </div>
            {placement && (
              // Стикер «Не уверены в уровне?» — жёлтый с лентой, справа от заголовка (макет)
              <Sticker tone={1} font="body" tilt="right" className={styles.test}>
                <Tape position="top-left" />
                <section aria-labelledby="learn-placement-title" className={styles.testInner}>
                  <div>
                    <h3 id="learn-placement-title">Не уверены в уровне?</h3>
                    <HandNote size="small" tone="text">
                      тест подскажет, с чего начать
                    </HandNote>
                  </div>
                  <LearnLink
                    to="/courses/$slug/test"
                    params={{ slug: placement.slug }}
                    className={styles.testLink}
                    aria-label="Пройти тест"
                  >
                    <span className={styles.wideText}>Пройти тест</span>
                    <span className={styles.narrowText}>Тест</span>{' '}
                    <span aria-hidden="true">→</span>
                  </LearnLink>
                </section>
              </Sticker>
            )}
          </div>
          {filters.length > 0 && (
            <FilterChips
              label="Фильтр по направлению"
              options={filters}
              value={active}
              onChange={(value) => {
                setCategory(value)
                setLimit(PAGE_SIZE)
              }}
            />
          )}
          <p role="status" className="visually-hidden">
            {view.length > 0 && !courses.error ? searchStatus : ''}
          </p>
          {courses.error ? (
            courses.error instanceof LearnRequestError && courses.error.status === 404 ? (
              <div role="status">
                <EmptyState icon="book" title="Курсы пока недоступны" />
              </div>
            ) : (
              <LoadFailure error={courses.error} retry={() => void courses.refetch()} />
            )
          ) : view.length === 0 ? (
            <EmptyState icon="book" title="Курсы пока не опубликованы" />
          ) : shown.length === 0 ? (
            <EmptyState icon="search" title="По этому запросу курсы не найдены" />
          ) : (
            <div className={styles.grid} ref={grid}>
              {shown.slice(0, visible).map((entry) => (
                <CourseCard
                  key={entry.course.slug}
                  entry={entry}
                  salesEnabled={site?.salesEnabled === true}
                />
              ))}
            </div>
          )}
          {shown.length > visible && (
            <Button
              className={styles.more}
              onClick={() => {
                // Фокус — на первую новую карточку: на последней порции кнопка исчезнет, а с
                // клавиатуры продолжают с того, что только что появилось
                const first = visible
                setLimit(visible + PAGE_SIZE)
                focusAfterRemoval([
                  () => grid.current?.children[first]?.querySelector<HTMLElement>('a, button'),
                ])
              }}
            >
              Показать ещё {countRu(Math.min(PAGE_SIZE, shown.length - visible), courseForms)}{' '}
              <Icon name="chevron-down" size={16} />
            </Button>
          )}
        </section>
        {tutorUrl && (
          <Tutor
            href={tutorUrl}
            tutor={site?.tutor}
            className={mine.length > 0 ? styles.tutorEnd : undefined}
          />
        )}
      </div>
    </>
  )
}

/** Преподаватель: имя и подпись из настроек кабинета, запись — форма сайта (макет CoursesV3) */
function Tutor({
  href,
  tutor,
  className,
}: {
  href: string
  tutor?: { name?: string; note?: string } | undefined
  className?: string | undefined
}) {
  const name = tutor?.name?.trim()
  return (
    <Card padding="roomy" className={cx(styles.tutor, className)}>
      <p className={styles.asideLabel}>Преподаватель</p>
      {name && (
        <div className={styles.tutorPerson}>
          <span className={styles.tutorAvatar} aria-hidden="true">
            {name.charAt(0)}
          </span>
          <span>
            <strong>{name}</strong>
            {tutor?.note && <span className={styles.tutorNote}>{tutor.note}</span>}
          </span>
        </div>
      )}
      <a className={buttonClassName({ variant: 'secondary' })} href={href}>
        Записаться на занятие
      </a>
    </Card>
  )
}

// Дни календарной недели — с понедельника, как на макете
function calendarWeek(today: string) {
  const date = new Date(`${today}T00:00:00Z`)
  const monday = new Date(date)
  monday.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7))
  return Array.from({ length: 7 }, (_, index) => {
    const day = new Date(monday)
    day.setUTCDate(monday.getUTCDate() + index)
    return day.toISOString().slice(0, 10)
  })
}

function CatalogToday({
  state,
  today,
  hasVocabulary,
  tutorUrl,
  tutor,
}: {
  state: StudentState
  today: string
  hasVocabulary: boolean
  tutorUrl: string | undefined
  tutor?: { name?: string; note?: string } | undefined
}) {
  const due = dueQueue(state.vocab, today).length
  const streak = liveStreak(state, today)
  return (
    <aside className={styles.today} aria-label="Сегодня">
      <FolderCard
        label="Серия"
        value={countRu(streak, ['день', 'дня', 'дней'])}
        note={streak > 0 ? 'не прерывайте!' : 'начните сегодня'}
        layout="inline"
        tab={false}
        tone={2}
        className={styles.streak}
      >
        <ol className={styles.week} aria-label="Занятия на этой неделе">
          {calendarWeek(today).map((date) => {
            const amount = state.activity[date] ?? 0
            return (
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
            )
          })}
        </ol>
      </FolderCard>
      {hasVocabulary && (
        <FolderCard
          tone={3}
          label="Словарь"
          value={due}
          note={
            due > 0
              ? `${pluralRu(due, ['слово ждёт', 'слова ждут', 'слов ждут'])} повтора`
              : 'всё повторено'
          }
          layout="inline"
          tab={false}
          action={due > 0 ? 'Повторить' : 'Открыть словарь'}
          className={styles.vocab}
          link={(props) => (
            <LearnLink to="/vocab" search={due > 0 ? { review: true } : {}} {...props} />
          )}
        />
      )}
      {tutorUrl && <Tutor href={tutorUrl} tutor={tutor} className={styles.tutorAside} />}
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
  const started = Boolean(study?.lastStudiedAt)
  const status = courseStates[started ? 'started' : 'new']
  const next = study?.next
  const segments = courseSegments(moduleResults(outline, progress))
  const levels = outline.modules.flatMap(({ level }) => (level ? [level] : []))
  const nextLevel = outline.modules.find(({ id }) => id === next?.unit.moduleId)?.level
  const groupedByTrack = outline.modules.length > 0 && !outline.modules.some(isLevel)
  const groups = groupedByTrack ? outline.modules.length : outline.units.length
  const meta = started
    ? [
        `Пройдено ${done} из ${countRu(total, ['урока', 'уроков', 'уроков'])}`,
        nextLevel && `уровень ${nextLevel}`,
      ]
    : [
        countRu(total, lessonForms),
        groupedByTrack && countRu(groups, ['трек', 'трека', 'треков']),
        levels[0] && `уровень ${levelLabel([...new Set(levels)])}`,
      ]
  return (
    <Card as="article" padding="none" className={styles.myCard} aria-labelledby={titleId}>
      <CourseCover
        mediaId={course.coverMediaId === undefined ? outline.coverMediaId : course.coverMediaId}
        className={styles.myCover}
      />
      <div className={styles.myCopy}>
        <div className={styles.titleRow}>
          <h3 id={titleId}>{course.title}</h3>
          <StatusPill appearance="tag" tone={status.tone}>
            {status.label}
          </StatusPill>
        </div>
        {next && (
          <p className={styles.myNext}>
            {started
              ? `Дальше: ${[nextLevel, next.unit.title].filter(Boolean).join(' · ')} — урок ${next.lessonNumber}`
              : `Первый урок: «${next.lesson.title}»`}
          </p>
        )}
        {segments.length > 0 && (
          <SegmentedProgress label={`Прогресс в курсе «${course.title}»`} progress={segments} />
        )}
        <p className={styles.myMeta}>{meta.filter(Boolean).join(' · ')}</p>
      </div>
      {next ? (
        <LearnLink
          to="/courses/$slug/lessons/$id"
          params={{ slug: course.slug, id: next.lesson.id }}
          className={buttonClassName({ variant: started ? 'primary' : 'secondary' })}
        >
          {started ? 'Продолжить' : 'Начать'} <span aria-hidden="true">→</span>
        </LearnLink>
      ) : (
        <LearnLink
          to="/courses/$slug"
          params={{ slug: course.slug }}
          className={buttonClassName({ variant: 'secondary' })}
        >
          Открыть курс <span aria-hidden="true">→</span>
        </LearnLink>
      )}
    </Card>
  )
}

// Диапазон помещается в метку даже у курса из шести уровней.
export function levelLabel(levels: readonly string[]) {
  return levels.length > 1 ? `${levels[0]}–${levels.at(-1)}` : (levels[0] ?? '')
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
  const percent = total > 0 ? Math.round((done / total) * 100) : 0
  // Метки обложки — как на макете: «Идёт · 6%», «Пройден ✓», «Бесплатно», «3 бесплатно», «Платный»
  let status: { label: string; tone: CourseTone } = { label: 'Не начат', tone: 'new' }
  if (completed) status = { label: 'Пройден ✓', tone: 'done' }
  else if (started) status = { label: `Идёт · ${percent}%`, tone: 'started' }
  else if (total > 0 && free === total) status = { label: 'Бесплатно', tone: 'free' }
  else if (free > 0) status = { label: `${free} бесплатно`, tone: 'free' }
  else if (total > 0 && !open) status = { label: price ? 'Платный' : 'Доступ закрыт', tone: 'paid' }

  const levels = levelLabel([
    ...new Set(course.modules.flatMap(({ level }) => (level ? [level] : []))),
  ])
  const action = completed
    ? 'Повторить'
    : started
      ? 'Продолжить'
      : open
        ? 'Открыть курс'
        : 'Программа курса'
  const facts = [outline && countRu(total, lessonForms), levels].filter(Boolean)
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
          <span className={styles.status} data-tone={status.tone}>
            {status.label}
          </span>
        )}
        <h3 id={titleId}>{course.title}</h3>
        {course.description && <p className={styles.description}>{course.description}</p>}
        {(facts.length > 0 || price) && (
          <p className={styles.facts}>
            {facts.map((fact) => (
              <StatusPill key={String(fact)} tone="neutral" appearance="tag">
                {fact}
              </StatusPill>
            ))}
            {price && (
              <StatusPill tone="neutral" appearance="chip">
                {price}
              </StatusPill>
            )}
          </p>
        )}
        <LearnLink
          to="/courses/$slug"
          params={{ slug: course.slug }}
          className={styles.courseAction}
          aria-label={`${action}: ${course.title}`}
        >
          {action} <span aria-hidden="true">→</span>
        </LearnLink>
      </div>
    </Card>
  )
}
