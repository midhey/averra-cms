import { LearnLevel, LearnPlacementSkill, learnPlacementSkillLabels } from '@averra/schema'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
import { learnQueries } from './api'
import { useCourse } from './CoursePage'
import { displayDate } from './dates'
import styles from './learn.module.scss'
import { LearnLink, tutorFormUrl } from './navigation'
import { levelIndex, partTopics, type TestAnswer } from './placement'
import { isLevel } from './progress'
import type { PlacementResult } from './state-schema'

export function PlacementResultView({
  result,
  answers,
  restart,
}: {
  result: PlacementResult
  answers?: TestAnswer[]
  restart?: () => void
}) {
  const course = useCourse()
  const recommended = course.modules.find(
    (module) => isLevel(module) && module.level === result.level,
  )
  const open = course.units.flatMap((unit) =>
    unit.lessons.filter(({ access }) => access === 'free').map((lesson) => ({ unit, lesson })),
  )
  const recommendedLesson = recommended && open.find(({ unit }) => unit.moduleId === recommended.id)
  const first = recommendedLesson ?? open[0]
  const siteUrl = useQuery(learnQueries.theme).data?.siteUrl
  const tutorHref = tutorFormUrl(course.tutorFormPath, siteUrl)
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => heading.current?.focus(), [])

  const parts = LearnPlacementSkill.options.flatMap((skill) => {
    const level = result.skills[skill]
    return level
      ? [{ skill, level, answers: answers?.filter(({ question }) => question.skill === skill) }]
      : []
  })
  const [lowest, second] = parts.toSorted((a, b) => levelIndex(a.level) - levelIndex(b.level))
  const weakest = lowest && second && lowest.level !== second.level ? lowest.skill : undefined

  return (
    <div className={`${styles.stack} ${styles.placementResult}`}>
      <section className={styles.hero}>
        <h1 tabIndex={-1} ref={heading}>
          Твой уровень — {result.level}
        </h1>
        {answers && parts.length > 1 && (
          <p>Общий уровень — по более слабой части, чтобы первые уроки были по силам.</p>
        )}
        {result.total !== undefined && (
          <p>
            Верных ответов: {result.correct} из {result.total}.
          </p>
        )}
        <p className={styles.muted}>Тест пройден {displayDate(result.takenAt)}.</p>
      </section>

      {parts.length > 0 && (
        <div className={styles.placementSkills}>
          {parts.map(({ skill, level, answers }) => {
            const weak = weakest === skill
            const topics = answers && partTopics(answers)
            const correct = answers?.filter(
              ({ question, chosen }) => question.answer === chosen,
            ).length
            return (
              <section
                key={skill}
                className={`${styles.panel} ${styles.placementSkill}`}
                aria-labelledby={`test-result-${skill}`}
                data-weak={weak || undefined}
              >
                <div className={styles.partHeading}>
                  <h2 id={`test-result-${skill}`}>{learnPlacementSkillLabels[skill]}</h2>
                  <strong>Уровень {level}</strong>
                </div>
                <ol className={styles.levelScale} aria-hidden="true">
                  {LearnLevel.options.map((step) => (
                    <li
                      key={step}
                      data-reached={levelIndex(step) <= levelIndex(level) || undefined}
                      data-current={level === step || undefined}
                    >
                      {step}
                    </li>
                  ))}
                </ol>
                {weak && <p className={styles.weakPart}>Эта часть слабее — начни с неё</p>}
                {answers && (
                  <p className={styles.muted}>
                    {correct} из {answers.length} верно.
                  </p>
                )}
                {topics?.confident.length ? (
                  <p>
                    <strong>Уверенно:</strong> {topics.confident.join(', ')}
                  </p>
                ) : null}
                {topics?.mixed.length ? (
                  <p>
                    <strong>Путались:</strong> {topics.mixed.join(', ')}
                  </p>
                ) : null}
              </section>
            )
          })}
        </div>
      )}

      <section className={styles.panel}>
        <h2>С чего начать</h2>
        {first && (
          <p>
            {first.unit.title} · {first.lesson.title}
          </p>
        )}
        <div className={styles.row}>
          {first ? (
            <LearnLink
              className={styles.primary}
              to="/courses/$slug/lessons/$id"
              params={{ slug: course.slug, id: first.lesson.id }}
            >
              {recommendedLesson ? `Начать с уровня ${result.level}` : 'Начать бесплатный урок'}
            </LearnLink>
          ) : (
            <LearnLink
              className={styles.primary}
              to="/courses/$slug"
              params={{ slug: course.slug }}
              hash={recommended?.id}
            >
              К программе курса
            </LearnLink>
          )}
          {tutorHref && (
            <a className={styles.button} href={tutorHref} referrerPolicy="no-referrer">
              Заниматься с преподавателем
            </a>
          )}
          {restart ? (
            <button type="button" className={styles.button} onClick={restart}>
              Пройти тест ещё раз
            </button>
          ) : (
            course.hasPlacement && (
              <LearnLink
                className={styles.button}
                to="/courses/$slug/test"
                params={{ slug: course.slug }}
              >
                Пройти тест ещё раз
              </LearnLink>
            )
          )}
        </div>
      </section>

      {answers && (
        <details className={styles.module}>
          <summary>Разбор ответов</summary>
          <div className={styles.stack}>
            {parts.map(({ skill, answers }) => (
              <section className={styles.reviewPart} key={skill}>
                <h3>{learnPlacementSkillLabels[skill]}</h3>
                <ol className={styles.review}>
                  {answers?.map(({ question, chosen }) => (
                    <li key={question.id}>
                      <strong lang="en">{question.prompt}</strong>
                      {question.audio && <p lang="en">{question.audio}</p>}
                      <p>
                        {chosen === question.answer ? (
                          'Верно'
                        ) : chosen === null ? (
                          'Пропущено'
                        ) : (
                          <>
                            Твой ответ — <span lang="en">{question.options[chosen]}</span>
                          </>
                        )}
                      </p>
                      <p>
                        Правильный ответ —{' '}
                        <span lang="en">{question.options[question.answer]}</span>
                      </p>
                      {question.explanation && <p>{question.explanation}</p>}
                    </li>
                  ))}
                </ol>
              </section>
            ))}
          </div>
        </details>
      )}
    </div>
  )
}
