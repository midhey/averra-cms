import { countRu, LearnLevel, pluralRu } from '@averra/schema'
import { useId } from 'react'
import { AchievementIcon } from '../ui/AchievementIcon'
import { buttonClassName } from '../ui/Button'
import { Card } from '../ui/Card'
import { cx } from '../ui/cx'
import { HandNote } from '../ui/HandNote'
import { Icon } from '../ui/Icon'
import { LevelRoad, type LevelRoadItem } from '../ui/LevelRoad'
import { levelAt } from '../ui/notebook'
import { StatusPill } from '../ui/StatusPill'
import { Sticker } from '../ui/Sticker'
import { Tape } from '../ui/Tape'
import { textLinkClassName } from '../ui/TextLink'
import { PHONE_SCREEN, useMediaQuery } from '../ui/use-media-query'
import { CourseCover } from './CourseCover'
import type { CabinetCourse } from './cabinet-courses'
import heading from './HomeHeading.module.scss'
import styles from './HomePage.module.scss'
import { LearnLink } from './navigation'
import { isLevel, lessonsProgress } from './progress'
import { Meter } from './View'

export const lessonForms = ['урок', 'урока', 'уроков'] as const
const unitForms = ['юнит', 'юнита', 'юнитов'] as const
const trackForms = ['трек', 'трека', 'треков'] as const
const questionForms = ['вопрос', 'вопроса', 'вопросов'] as const

export function HomeCourses({
  view,
  returning,
  notebook,
}: {
  view: CabinetCourse[]
  returning: boolean
  notebook: boolean
}) {
  // «Все курсы →» на телефоне — кеглем подписи (макет HomeV3Mobile): размер — пропсом TextLink
  const phone = useMediaQuery(PHONE_SCREEN)
  const tests = view
    .map(({ course, publicOutline }) => publicOutline ?? course)
    .filter(({ hasPlacement }) => hasPlacement)

  return (
    <section
      className={cx(styles.contentWidth, styles.courses)}
      aria-labelledby="learn-home-courses"
    >
      <div className={styles.coursesHead}>
        <div>
          {notebook && <HandNote>выберите тетрадь</HandNote>}
          <h2 id="learn-home-courses" className={styles.sectionTitle}>
            Курсы
          </h2>
        </div>
        <LearnLink
          to="/courses"
          className={textLinkClassName({ variant: 'action', size: phone ? 'caption' : undefined })}
        >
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
            notebook={notebook}
          />
        ))}
      </div>
      {tests.map(({ slug, title, placementQuestionCount }) => (
        <Sticker
          key={slug}
          font="body"
          tilt={notebook ? 'left' : 'none'}
          className={styles.placement}
        >
          {notebook && <Tape position="top-left" />}
          <LearnLink to="/courses/$slug/test" params={{ slug }} className={styles.placementLink}>
            <AchievementIcon name="target" size={28} />
            <span className={styles.placementText}>
              <strong>Не знаете свой уровень?</strong>
              {tests.length > 1 && <span className={styles.placementCourse}>{title}</span>}
              <HandNote as="span" tone="text" size="small">
                {placementQuestionCount ? (
                  <>
                    {countRu(placementQuestionCount, questionForms)} — и ясно,{' '}
                    <span className={styles.roadNoteWide}>с какого урока начать</span>
                    <span className={styles.roadNoteNarrow}>с чего начать</span>
                  </>
                ) : (
                  'Тест подскажет, с чего начать'
                )}
              </HandNote>
            </span>
            <span className={styles.placementAction}>
              <span>Пройти тест</span> <Icon name="arrow-right" />
            </span>
          </LearnLink>
        </Sticker>
      ))}
    </section>
  )
}

function HomeCourseCard({
  entry: { course, outline, study, progress },
  featured,
  returning,
  notebook,
}: {
  entry: CabinetCourse
  featured: boolean
  returning: boolean
  notebook: boolean
}) {
  const titleId = useId()
  const { units, modules } = outline ?? course
  const description = course.description.trim()
  const lessons = units?.flatMap(({ lessons }) => lessons)
  const free = lessons?.filter(({ access }) => access === 'free').length
  const groupedByTrack = modules.length > 0 && !modules.some(isLevel)
  const groups = groupedByTrack ? modules.length : units?.length
  const completion = returning && lessons?.length ? lessonsProgress(lessons, progress) : undefined
  const started = Boolean(study?.lastStudiedAt)
  const next = study?.next
  const direct = next && (started || next.lesson === lessons?.[0]) ? next : undefined
  const lessonAction =
    started && direct ? `Продолжить урок ${direct.lessonNumber}` : 'Начать с первого урока'
  const cover = course.coverMediaId === undefined ? outline?.coverMediaId : course.coverMediaId

  return (
    <Card
      as="article"
      padding="none"
      interactive
      className={styles.courseCard}
      aria-labelledby={titleId}
      data-featured={featured || undefined}
    >
      <CourseCover mediaId={cover} className={styles.courseCover} />
      {notebook && !featured && <Tape position="top-right" />}
      <div className={styles.courseBody}>
        <h3 id={titleId}>{course.title}</h3>
        {description && <p className={styles.courseDescription}>{description}</p>}
        {(lessons || groups) && (
          // biome-ignore lint/a11y/noRedundantRoles: Safari без маркеров теряет семантику списка.
          <ul role="list" className={styles.courseFacts} aria-label="О курсе">
            {lessons && (
              <li>
                <StatusPill appearance="tag" tone="neutral">
                  {countRu(lessons.length, lessonForms)}
                </StatusPill>
              </li>
            )}
            {!!free && (
              <li>
                <StatusPill appearance="tag" tone="success">
                  {free} бесплатно
                </StatusPill>
              </li>
            )}
            {!!groups && (
              <li>
                <StatusPill appearance="tag" tone="neutral">
                  {countRu(groups, groupedByTrack ? trackForms : unitForms)}
                </StatusPill>
              </li>
            )}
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
              className={
                featured ? buttonClassName({ variant: 'primary', wrap: true }) : styles.cardAction
              }
              to="/courses/$slug/lessons/$id"
              params={{ slug: course.slug, id: direct.lesson.id }}
              aria-label={`${lessonAction}: ${course.title}`}
            >
              {lessonAction} <Icon name="arrow-right" />
            </LearnLink>
          ) : (
            <LearnLink
              className={styles.cardAction}
              to="/courses/$slug"
              params={{ slug: course.slug }}
              aria-label={`Открыть курс: ${course.title}`}
            >
              Открыть курс <Icon name="arrow-right" />
            </LearnLink>
          )}
        </div>
      </div>
    </Card>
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
  // Без прогресса и теста «вы здесь» — на первом уровне: отсюда курс и начинается (макет)
  const currentId =
    current?.id ??
    levels.find(({ level }) => level === progress.placement?.level)?.id ??
    levels[0]?.id
  const unitsByLevel = Map.groupBy(outline.units, ({ moduleId }) => moduleId)
  const items = levels.map(({ id, level, title }): LevelRoadItem => {
    const units = unitsByLevel.get(id) ?? []
    const { done, total } = lessonsProgress(
      units.flatMap(({ lessons }) => lessons),
      progress,
    )
    const lessonCount = countRu(total, lessonForms)
    return {
      id,
      code: level,
      // Код уровня уже на язычке: «A1 — Начальный уровень» → «Начальный уровень»
      title: title.replace(new RegExp(String.raw`^${level}\s*[—–:-]\s*`, 'u'), '') || title,
      level: levelAt(LearnLevel.options.indexOf(level)),
      completed: Boolean(progress.certificates[id]) || (total > 0 && done === total),
      description: units
        .slice(0, 3)
        .map(({ title }) => title)
        .join(' · '),
      meta: (
        <>
          {lessonCount} <Icon name="arrow-right" size={16} />
        </>
      ),
      link: (props) => (
        <LearnLink
          to="/courses/$slug"
          params={{ slug: outline.slug }}
          hash={id}
          className={styles.roadLink}
          aria-label={`${lessonCount}: ${title}`}
          {...props}
        />
      ),
    }
  })

  return (
    <section
      className={cx(heading.paper, styles.road)}
      data-home-style={notebook ? 'notebook' : 'plain'}
      aria-labelledby="learn-home-road"
    >
      <div className={cx(styles.container, styles.roadInner)}>
        <div className={styles.roadHead}>
          {notebook && (
            <HandNote>
              <span className={styles.roadNoteWide}>
                {view.length > 1 ? `ваш путь в курсе «${outline.title}»` : 'ваш путь'}
              </span>
              <span className={styles.roadNoteNarrow}>ваш путь · листайте →</span>
            </HandNote>
          )}
          <h2 id="learn-home-road" className={styles.sectionTitle}>
            Дорога по уровням
          </h2>
        </div>
        <LevelRoad
          label="Уровни курса"
          items={items}
          current={levels.findIndex(({ id }) => id === currentId)}
        />
      </div>
    </section>
  )
}
