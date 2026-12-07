import { countRu, learnReferencePath, pluralRu } from '@averra/schema'
import type { ReactNode } from 'react'
import { useCabinetAchievements } from './api'
import type { CabinetCourse } from './cabinet-courses'
import styles from './HomePage.module.scss'
import { LearnLink } from './navigation'
import { courseFeatures, lessonsProgress, visibleAchievements } from './progress'
import type { StudentState } from './state-schema'

export const lessonForms = ['урок', 'урока', 'уроков'] as const
const wordForms = ['слово', 'слова', 'слов'] as const

type ContentsRow = {
  key: string
  link: ReactNode
  description?: string | undefined
  meta?: string | undefined
}

export function HomeContents({
  view,
  state,
  returning,
  due,
}: {
  view: CabinetCourse[]
  state: StudentState
  returning: boolean
  due: number
}) {
  const definitions = useCabinetAchievements()
  const catalog = view.map(({ course, publicOutline }) => publicOutline ?? course)
  const features = courseFeatures(catalog)
  const tests: ContentsRow[] = []
  const courses: ContentsRow[] = []

  for (const { course, outline, progress, publicOutline } of view) {
    const { hasPlacement, placementQuestionCount } = publicOutline ?? course
    if (hasPlacement) {
      tests.push({
        key: `test/${course.slug}`,
        link: (
          <LearnLink to="/courses/$slug/test" params={{ slug: course.slug }}>
            {catalog.length > 1 ? `Тест уровня · ${course.title}` : 'Тест уровня'}
          </LearnLink>
        ),
        description: `Поможет выбрать уровень для курса «${course.title}».`,
        meta:
          (returning && progress.placement?.level) ||
          (placementQuestionCount
            ? `${countRu(placementQuestionCount, ['вопрос', 'вопроса', 'вопросов'])} в наборе`
            : undefined),
      })
    }
    const lessons = outline?.units.flatMap(({ lessons }) => lessons)
    const completion = lessons && lessonsProgress(lessons, progress)
    courses.push({
      key: `course/${course.slug}`,
      link: (
        <LearnLink to="/courses/$slug" params={{ slug: course.slug }}>
          {course.title}
        </LearnLink>
      ),
      description: course.description.trim().split(/\n\s*\n/u, 1)[0],
      meta:
        completion &&
        (returning
          ? `${completion.done} из ${completion.total} ${pluralRu(completion.total, ['урока', 'уроков', 'уроков'])}`
          : countRu(completion.total, lessonForms)),
    })
  }

  const rows = returning ? [...courses, ...tests] : [...tests, ...courses]
  if (features.vocabulary) {
    rows.push({
      key: 'vocab',
      link: <LearnLink to="/vocab">Словарь</LearnLink>,
      description: 'Слова из уроков и карточки для повторения.',
      meta: returning
        ? `${countRu(Object.keys(state.vocab).length, wordForms)} · ${due} к повтору`
        : undefined,
    })
  }
  const achievements = visibleAchievements(state, features, definitions, catalog)
  const earned = achievements.filter(({ id }) => state.achievements[id]).length
  rows.push({
    key: 'progress',
    link: <LearnLink to="/progress">Прогресс</LearnLink>,
    description: achievements.length
      ? 'Дневная цель, серия занятий и достижения.'
      : 'Дневная цель и серия занятий.',
    meta:
      returning && achievements.length
        ? `${earned} из ${achievements.length} ${pluralRu(achievements.length, ['достижения', 'достижений', 'достижений'])}`
        : undefined,
  })

  const references = catalog.filter(({ hasReference }) => hasReference)
  if (references.length) {
    const total = references.every(
      ({ referenceArticleCount }) => referenceArticleCount !== undefined,
    )
      ? references.reduce((sum, { referenceArticleCount }) => sum + (referenceArticleCount ?? 0), 0)
      : undefined
    rows.push({
      key: 'reference',
      link: <a href={learnReferencePath}>Справочник</a>,
      description:
        references.length === 1
          ? `Статьи по темам курса «${references[0]?.title}».`
          : 'Статьи по темам курсов.',
      meta: total === undefined ? undefined : countRu(total, ['статья', 'статьи', 'статей']),
    })
  }

  return (
    <section className={styles.contents} aria-labelledby="learn-home-contents">
      <h2 id="learn-home-contents">Содержание</h2>
      {/* biome-ignore lint/a11y/noRedundantRoles: Safari теряет семантику списка без стандартных маркеров. */}
      <ol role="list" className={styles.contentsList}>
        {rows.map(({ key, link, description, meta }, index) => (
          <li key={key} className={styles.contentsRow}>
            <span className={styles.contentsNumber} aria-hidden="true">
              {String(index + 1).padStart(2, '0')}
            </span>
            <div className={styles.contentsBody}>
              <div className={styles.contentsLine}>
                <h3>{link}</h3>
                {meta && (
                  <>
                    <span className={styles.leader} aria-hidden="true" />
                    <span className={styles.contentsMeta}>{meta}</span>
                  </>
                )}
              </div>
              {description && <p>{description}</p>}
            </div>
          </li>
        ))}
      </ol>
    </section>
  )
}
