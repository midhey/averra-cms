import { LearnLevel, LearnPlacementSkill, learnPlacementSkillLabels } from '@averra/schema'
import { useQuery } from '@tanstack/react-query'
import { type CSSProperties, useEffect, useRef } from 'react'
import { Button, buttonClassName } from '../ui/Button'
import { Card } from '../ui/Card'
import { cx } from '../ui/cx'
import { Disclosure } from '../ui/Disclosure'
import { HandNote } from '../ui/HandNote'
import { Icon } from '../ui/Icon'
import { LevelTag } from '../ui/LevelTag'
import { levelAt } from '../ui/notebook'
import { Stamp } from '../ui/Stamp'
import { textLinkClassName } from '../ui/TextLink'
import { learnQueries } from './api'
import { useCourse } from './CoursePage'
import { displayDate } from './dates'
import styles from './learn.module.scss'
import { LearnLink, tutorFormUrl } from './navigation'
import { PlacementLevelScale, placementCourseLevels } from './PlacementScale'
import { levelIndex, partTopics, type TestAnswer } from './placement'
import page from './placement.module.scss'
import { isLevel } from './progress'
import type { PlacementResult } from './state-schema'
import student from './student.module.scss'
import { useStudent } from './student-store'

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
  const { data: site } = useQuery(learnQueries.theme)
  const { studentId } = useStudent()
  const tutorHref = tutorFormUrl(course.tutorFormPath, site?.siteUrl)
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
      <div className={page.resultHero}>
        <section className={page.resultSummary} aria-labelledby="test-result">
          <div className={page.resultLead}>
            <HandNote>
              результат теста уровня <span aria-hidden="true">✎</span>
            </HandNote>
            <h1 id="test-result" className={page.resultTitle} tabIndex={-1} ref={heading}>
              Ваш уровень —{' '}
              <Stamp size="large" tone="success">
                {result.level}
              </Stamp>
            </h1>
            {answers && parts.length > 1 && (
              <p>Общий уровень — по более слабой части, чтобы первые уроки были по силам.</p>
            )}
            {result.total !== undefined && (
              <p>
                Верных ответов: {result.correct} из {result.total}.
              </p>
            )}
            <p className={student.note}>Тест пройден {displayDate(result.takenAt)}</p>
          </div>
          <PlacementLevelScale levels={levels} level={result.level} />
        </section>

        <section className={page.recommendation} aria-labelledby="test-next">
          <div className={page.resultLead}>
            <h2 id="test-next">С чего начать</h2>
            <p className={page.recommendationTitle}>
              {first ? first.unit.title : (recommended?.title ?? course.title)}
            </p>
            {first && <p>{first.lesson.title}</p>}
          </div>
          <div className={page.recommendationActions}>
            {first ? (
              <LearnLink
                className={cx(
                  buttonClassName({ variant: 'highlight', size: 'large' }),
                  page.recommendationAction,
                )}
                to="/courses/$slug/lessons/$id"
                params={{ slug: course.slug, id: first.lesson.id }}
              >
                {recommendedLesson ? `Начать с уровня ${result.level}` : 'Начать бесплатный урок'}
                <Icon name="chevron-right" />
              </LearnLink>
            ) : (
              <LearnLink
                className={cx(
                  buttonClassName({ variant: 'highlight', size: 'large' }),
                  page.recommendationAction,
                )}
                to="/courses/$slug"
                params={{ slug: course.slug }}
                hash={recommended?.id}
              >
                К программе курса <Icon name="arrow-right" />
              </LearnLink>
            )}
            {!studentId && site?.account && (
              <LearnLink
                to="/login"
                search={{ next: `/courses/${course.slug}/test/result` }}
                className={textLinkClassName({ variant: 'action' })}
              >
                Сохранить результат — войти
              </LearnLink>
            )}
          </div>
        </section>
      </div>

      {parts.length > 0 && (
        <section className={page.resultParts} aria-labelledby="test-parts-result">
          <div>
            <HandNote>по частям</HandNote>
            <h2 id="test-parts-result">Уровень по каждой части</h2>
          </div>
          <div className={page.partCards}>
            {parts.map(({ skill, level, answers }) => {
              const weak = weakest === skill
              const topics = answers && partTopics(answers)
              const correct = answers?.filter(
                ({ question, chosen }) => question.answer === chosen,
              ).length
              return (
                <Card
                  as="section"
                  key={skill}
                  className={page.resultPart}
                  data-weak={weak || undefined}
                  style={
                    { '--part-level': `var(--level-${levelIndex(level) + 1})` } as CSSProperties
                  }
                  aria-labelledby={`test-result-${skill}`}
                >
                  <div className={page.skillLine}>
                    <h3 className={page.skillName} id={`test-result-${skill}`}>
                      {learnPlacementSkillLabels[skill]}
                    </h3>
                    <LevelTag className={page.skillLevel} level={levelAt(levelIndex(level))}>
                      <span className="visually-hidden">Уровень </span>
                      {level}
                    </LevelTag>
                  </div>
                  <PlacementLevelScale levels={levels} level={level} compact />
                  {weak && <p className={page.weakPart}>Эта часть слабее — начните с неё</p>}
                  {answers && (
                    <p className={student.note}>
                      {correct} из {answers.length} верно.
                    </p>
                  )}
                  {topics?.confident.length ? (
                    <p className={page.confident}>
                      <strong>Уверенно:</strong> {topics.confident.join(', ')}
                    </p>
                  ) : null}
                  {topics?.mixed.length ? (
                    <p className={page.mixed}>
                      <strong>Путались:</strong> {topics.mixed.join(', ')}
                    </p>
                  ) : null}
                </Card>
              )
            })}
          </div>
        </section>
      )}

      {answers && (
        <Disclosure
          variant="card"
          summary={
            <span className={page.reviewSummary}>
              <span>Разбор ответов</span>
              <small>
                {answers.length} · верно {result.correct} · пропущено{' '}
                {answers.filter(({ chosen }) => chosen === null).length}
              </small>
            </span>
          }
        >
          <section className={styles.stack} aria-label="Ответы по частям">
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
                            Ваш ответ — <span lang="en">{question.options[chosen]}</span>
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
          </section>
        </Disclosure>
      )}

      {(tutorHref || restart || course.hasPlacement) && (
        <div className={styles.row}>
          {restart ? (
            <Button icon="sync" onClick={restart}>
              Пройти тест ещё раз
            </Button>
          ) : (
            course.hasPlacement && (
              <LearnLink
                className={buttonClassName()}
                to="/courses/$slug/test"
                params={{ slug: course.slug }}
              >
                <Icon name="sync" />
                Пройти тест ещё раз
              </LearnLink>
            )
          )}
          {tutorHref && (
            <a className={buttonClassName()} href={tutorHref} referrerPolicy="no-referrer">
              Заниматься с преподавателем
            </a>
          )}
        </div>
      )}
    </div>
  )
}
