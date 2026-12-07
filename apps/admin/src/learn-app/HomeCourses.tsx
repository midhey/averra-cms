import { countRu, pluralRu } from '@averra/schema'
import { useId } from 'react'
import { AchievementIcon } from '../ui/AchievementIcon'
import { cx } from '../ui/cx'
import { Icon } from '../ui/Icon'
import type { CabinetCourse } from './cabinet-courses'
import heading from './HomeHeading.module.scss'
import { HomeLevelMarker } from './HomeLevelMarker'
import styles from './HomePage.module.scss'
import layout from './learn.module.scss'
import { LearnLink } from './navigation'
import { isLevel, lessonsProgress } from './progress'
import { Meter } from './View'

export const lessonForms = ['урок', 'урока', 'уроков'] as const
const unitForms = ['юнит', 'юнита', 'юнитов'] as const
const trackForms = ['трек', 'трека', 'треков'] as const

export function HomeCourses({ view, returning }: { view: CabinetCourse[]; returning: boolean }) {
  const tests = view.filter(({ course, publicOutline }) => (publicOutline ?? course).hasPlacement)

  return (
    <section
      className={cx(styles.contentWidth, styles.courses)}
      aria-labelledby="learn-home-courses"
    >
      <div className={styles.coursesHead}>
        <h2 id="learn-home-courses" className={styles.sectionTitle}>
          Курсы
        </h2>
        <LearnLink to="/courses" className={layout.textAction}>
          Все курсы <Icon name="arrow-right" />
        </LearnLink>
      </div>
      <div className={styles.courseGrid} data-pair={view.length === 2 || undefined}>
        {view.map((entry, index) => (
          <HomeCourseCard
            key={entry.course.slug}
            entry={entry}
            featured={index === 0}
            returning={returning}
          />
        ))}
      </div>
      {tests.map(({ course }) => (
        <LearnLink
          key={course.slug}
          to="/courses/$slug/test"
          params={{ slug: course.slug }}
          className={styles.placementStrip}
        >
          <span className={styles.toolIcon}>
            <AchievementIcon name="target" size={26} />
          </span>
          <span className={styles.toolCopy}>
            <strong>Не знаете свой уровень?</strong>
            {tests.length > 1 && <span>{course.title}</span>}
          </span>
          <span className={styles.placementAction}>
            Пройти тест <Icon name="arrow-right" />
          </span>
        </LearnLink>
      ))}
    </section>
  )
}

function HomeCourseCard({
  entry: { course, outline, study, progress },
  featured,
  returning,
}: {
  entry: CabinetCourse
  featured: boolean
  returning: boolean
}) {
  const titleId = useId()
  const { units, modules } = outline ?? course
  const levels = modules.filter(isLevel)
  const from = levels[0]?.level
  const to = levels.at(-1)?.level
  const range = from && to && from !== to ? `${from}–${to}` : from
  const initial = Array.from(course.title.trim())[0]?.toLocaleUpperCase()
  const note = course.cabinetIntro?.trim()
  const description = course.description.trim()
  const lessons = units?.flatMap(({ lessons }) => lessons)
  const free = lessons?.filter(({ access }) => access === 'free').length
  const groupedByTrack = modules.length > 0 && levels.length === 0
  const groups = groupedByTrack ? modules.length : units?.length
  const completion = returning && lessons?.length ? lessonsProgress(lessons, progress) : undefined
  const started = Boolean(study?.lastStudiedAt)
  const next = study?.next
  const direct = next && (started || next.lesson === lessons?.[0]) ? next : undefined
  const lessonAction =
    started && direct ? `Продолжить урок ${direct.lessonNumber}` : 'Начать с первого урока'

  return (
    <article className={styles.courseCard} aria-labelledby={titleId}>
      <div className={styles.courseCover} data-featured={featured || undefined}>
        <span className={styles.courseRange} aria-hidden={!range || undefined}>
          {range ?? initial}
        </span>
        {note && <span className={styles.courseNote}>{note}</span>}
      </div>
      <div className={styles.courseBody}>
        <h3 id={titleId}>{course.title}</h3>
        {description && <p className={styles.courseDescription}>{description}</p>}
        {(lessons || groups) && (
          // biome-ignore lint/a11y/noRedundantRoles: Safari без маркеров теряет семантику списка.
          <ul role="list" className={styles.courseFacts} aria-label="О курсе">
            {lessons && <li>{countRu(lessons.length, lessonForms)}</li>}
            {!!free && <li>{free} бесплатно</li>}
            {!!groups && <li>{countRu(groups, groupedByTrack ? trackForms : unitForms)}</li>}
          </ul>
        )}
        <div className={styles.courseEnd}>
          {completion && (
            <Meter
              {...completion}
              label={`Пройдено в курсе «${course.title}»`}
              suffix={pluralRu(completion.total, ['урока', 'уроков', 'уроков'])}
            />
          )}
          {direct ? (
            <LearnLink
              className={layout.textAction}
              to="/courses/$slug/lessons/$id"
              params={{ slug: course.slug, id: direct.lesson.id }}
              aria-label={`${lessonAction}: ${course.title}`}
            >
              {lessonAction} <Icon name="arrow-right" />
            </LearnLink>
          ) : (
            <LearnLink
              className={layout.textAction}
              to="/courses/$slug"
              params={{ slug: course.slug }}
              aria-label={`Открыть курс: ${course.title}`}
            >
              Открыть курс <Icon name="arrow-right" />
            </LearnLink>
          )}
        </div>
      </div>
    </article>
  )
}

export function HomeLevelRoad({ view, notebook }: { view: CabinetCourse[]; notebook: boolean }) {
  const entry = view.find(({ course, outline }) => (outline ?? course).modules.some(isLevel))
  if (!entry?.outline) return null
  const { outline, progress, study } = entry
  const levels = outline.modules.filter(isLevel)
  const current = study?.lastStudiedAt
    ? (levels.find(({ id }) => id === study.next?.unit.moduleId) ??
      levels.find(({ id }) => id === study.last?.unit.moduleId))
    : undefined
  const currentId =
    current?.id ?? levels.find(({ level }) => level === progress.placement?.level)?.id

  return (
    <section
      className={cx(heading.paper, styles.road)}
      data-home-style={notebook ? 'notebook' : 'plain'}
      aria-labelledby="learn-home-road"
    >
      <div className={styles.container}>
        <div className={styles.roadHead}>
          <h2 id="learn-home-road" className={styles.sectionTitle}>
            Дорога по уровням
          </h2>
          {view.length > 1 && <p>{outline.title}</p>}
        </div>
        {/* biome-ignore lint/a11y/noRedundantRoles: Safari без маркеров теряет семантику списка. */}
        <ol role="list" className={styles.roadSteps}>
          {levels.map(({ id, level, title }) => {
            const units = outline.units.filter(({ moduleId }) => moduleId === id)
            const { done, total } = lessonsProgress(
              units.flatMap(({ lessons }) => lessons),
              progress,
            )
            const completed = Boolean(progress.certificates[id]) || (total > 0 && done === total)
            const here = currentId === id
            const lessonCount = countRu(total, lessonForms)
            return (
              <li key={id} className={styles.roadStep} aria-current={here ? 'step' : undefined}>
                <HomeLevelMarker level={level} current={here} completed={completed} />
                <h3>{title}</h3>
                {units.length > 0 && (
                  <p className={styles.roadTopics}>
                    {units
                      .slice(0, 3)
                      .map(({ title }) => title)
                      .join(' · ')}
                  </p>
                )}
                <LearnLink
                  to="/courses/$slug"
                  params={{ slug: outline.slug }}
                  hash={id}
                  className={cx(layout.textAction, styles.roadLink)}
                  aria-label={`${lessonCount}: ${title}`}
                >
                  {lessonCount} <Icon name="arrow-right" size={16} />
                </LearnLink>
              </li>
            )
          })}
        </ol>
      </div>
    </section>
  )
}
