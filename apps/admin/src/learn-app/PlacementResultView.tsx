import { LearnLevel, LearnPlacementSkill, learnPlacementSkillLabels } from '@averra/schema'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
import { Disclosure } from '../ui/Disclosure'
import { Icon } from '../ui/Icon'
import { learnQueries } from './api'
import { useCourse } from './CoursePage'
import { displayDate } from './dates'
import styles from './learn.module.scss'
import { LearnLink, tutorFormUrl } from './navigation'
import {
  PlacementLevelBar,
  PlacementLevelScale,
  PlacementSkillIcon,
  placementCourseLevels,
} from './PlacementScale'
import { levelIndex, partTopics, type TestAnswer } from './placement'
import page from './placement.module.scss'
import { isLevel } from './progress'
import type { PlacementResult } from './state-schema'
import student from './student.module.scss'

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
  const courseLevels = placementCourseLevels(course.modules)
  // Оценка по ответам может выйти за набор уровней, для которых есть модули курса.
  const levels = courseLevels.length
    ? LearnLevel.options.filter(
        (level) =>
          courseLevels.includes(level) ||
          result.level === level ||
          parts.some((part) => part.level === level),
      )
    : LearnLevel.options

  return (
    <div className={page.screen}>
      <section className={`${student.card} ${page.resultSummary}`} aria-labelledby="test-result">
        <div className={page.resultLead}>
          <h1 id="test-result" className={page.resultTitle} tabIndex={-1} ref={heading}>
            <span className={student.eyebrow}>Твой уровень —</span> <strong>{result.level}</strong>
          </h1>
          {answers && parts.length > 1 && (
            <p>Общий уровень — по более слабой части, чтобы первые уроки были по силам.</p>
          )}
          {result.total !== undefined && (
            <p>
              Верных ответов: {result.correct} из {result.total}.
            </p>
          )}
          <p className={student.note}>Тест пройден {displayDate(result.takenAt)}.</p>
        </div>
        <PlacementLevelScale levels={levels} level={result.level} />
      </section>

      {parts.length > 0 && (
        <div className={`${student.card} ${page.resultParts}`}>
          {parts.map(({ skill, level, answers }) => {
            const weak = weakest === skill
            const topics = answers && partTopics(answers)
            const correct = answers?.filter(
              ({ question, chosen }) => question.answer === chosen,
            ).length
            return (
              <section
                key={skill}
                className={page.resultPart}
                aria-labelledby={`test-result-${skill}`}
              >
                <div className={page.skillLine}>
                  <h2 className={page.skillName} id={`test-result-${skill}`}>
                    <PlacementSkillIcon skill={skill} /> {learnPlacementSkillLabels[skill]}
                  </h2>
                  <PlacementLevelBar levels={levels} level={level} />
                  <strong className={page.skillLevel}>Уровень {level}</strong>
                </div>
                {weak && <p className={page.weakPart}>Эта часть слабее — начни с неё</p>}
                {answers && (
                  <p className={student.note}>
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

      <section className={`${student.goal} ${page.recommendation}`} aria-labelledby="test-next">
        <div className={page.resultLead}>
          <h2 id="test-next">С чего начать</h2>
          <p>
            {first
              ? `${first.unit.title} · ${first.lesson.title}`
              : (recommended?.title ?? course.title)}
          </p>
        </div>
        {first ? (
          <LearnLink
            className={styles.inverseButton}
            to="/courses/$slug/lessons/$id"
            params={{ slug: course.slug, id: first.lesson.id }}
          >
            {recommendedLesson ? `Начать с уровня ${result.level}` : 'Начать бесплатный урок'}
            <Icon name="arrow-right" />
          </LearnLink>
        ) : (
          <LearnLink
            className={styles.inverseButton}
            to="/courses/$slug"
            params={{ slug: course.slug }}
            hash={recommended?.id}
          >
            К программе курса <Icon name="arrow-right" />
          </LearnLink>
        )}
      </section>

      {(tutorHref || restart || course.hasPlacement) && (
        <div className={styles.row}>
          {restart ? (
            <button type="button" className={styles.button} onClick={restart}>
              <Icon name="sync" />
              Пройти тест ещё раз
            </button>
          ) : (
            course.hasPlacement && (
              <LearnLink
                className={styles.button}
                to="/courses/$slug/test"
                params={{ slug: course.slug }}
              >
                <Icon name="sync" />
                Пройти тест ещё раз
              </LearnLink>
            )
          )}
          {tutorHref && (
            <a className={styles.button} href={tutorHref} referrerPolicy="no-referrer">
              Заниматься с преподавателем
            </a>
          )}
        </div>
      )}

      {answers && (
        <Disclosure variant="card" summary="Разбор ответов">
          <div className={styles.stack}>
            {parts.map(({ skill, answers }) => (
              <section className={page.reviewPart} key={skill}>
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
        </Disclosure>
      )}
    </div>
  )
}
