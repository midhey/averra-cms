import type { LessonNavigation } from '@averra/blocks/learn-player'
import {
  countRu,
  type LearnCabinetAchievement,
  type LearnLevel,
  learnAchievementImagePath,
} from '@averra/schema'
import { type ReactNode, useEffect, useRef } from 'react'
import { AchievementIcon } from '../ui/AchievementIcon'
import { buttonClassName } from '../ui/Button'
import { Card } from '../ui/Card'
import { cx } from '../ui/cx'
import { FolderCard } from '../ui/FolderCard'
import { HandNote } from '../ui/HandNote'
import { Icon } from '../ui/Icon'
import { Stamp } from '../ui/Stamp'
import { textLinkClassName } from '../ui/TextLink'
import { LessonFrame } from './LessonFrame'
import styles from './lesson.module.scss'
import { LearnLink } from './navigation'
import { passScore } from './progress'

export type LessonOutcome = {
  score: number
  xp: number
  dailyXp: number
  dailyGoal: number
  wordsAdded: number
  reviewCount: number
  awards: readonly LearnCabinetAchievement[]
  steps: LessonNavigation['steps']
}

export function LessonSummary({
  slug,
  title,
  level,
  outcome,
  exerciseCount,
  correct,
  checked,
  next,
  neighbors,
  repeat,
}: {
  slug: string
  title: string
  level?: (typeof LearnLevel.options)[number] | undefined
  outcome: LessonOutcome
  exerciseCount: number
  correct: number
  checked: number
  next?: { id: string; title: string; unit: string } | undefined
  neighbors: ReactNode
  repeat: () => void
}) {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => heading.current?.focus(), [])
  const goalReached = outcome.dailyXp >= outcome.dailyGoal
  const passed = outcome.score >= passScore
  const award = outcome.awards[0]
  return (
    <LessonFrame
      slug={slug}
      title={title}
      level={level}
      xp={outcome.xp}
      completedSteps={outcome.steps}
    >
      <div className={styles.doneHead}>
        <div>
          <HandNote>
            {passed ? 'отличная работа' : 'урок завершён'} <span aria-hidden="true">✎</span>
          </HandNote>
          <h1 ref={heading} tabIndex={-1}>
            {passed ? 'Урок пройден' : 'Урок завершён'}
          </h1>
          <p className={styles.doneSubtitle}>{[title, level].filter(Boolean).join(' · ')}</p>
        </div>
        <button type="button" className={textLinkClassName()} onClick={repeat}>
          Пройти урок ещё раз
        </button>
      </div>
      <div className={styles.summary}>
        <Card padding="none" className={`${styles.summaryCard} ${styles.resultCard}`}>
          <p className={styles.summaryLabel}>Результат</p>
          <p className={styles.summaryValue}>{Math.round(outcome.score * 100)}%</p>
          {passed && (
            <Stamp size="small" ring="single" className={styles.passStamp}>
              ЗАЧЁТ
            </Stamp>
          )}
          <p className={styles.summaryNote}>
            {exerciseCount
              ? `Верно: ${correct} из ${countRu(checked, ['ответа', 'ответов', 'ответов'])}`
              : 'Материал изучен'}
          </p>
        </Card>
        <FolderCard
          label="Опыт за урок"
          value={`+${outcome.xp} XP`}
          note={
            goalReached
              ? 'цель дня выполнена ✓'
              : `цель дня — ${outcome.dailyXp} из ${outcome.dailyGoal} XP`
          }
          tone={1}
          tilt="left"
          className={styles.summaryFolder}
        />
        {outcome.wordsAdded > 0 && (
          <FolderCard
            label="В словарь"
            value={`+${countRu(outcome.wordsAdded, ['слово', 'слова', 'слов'])}`}
            note="первый повтор — завтра"
            tone={3}
            tilt="right"
            className={styles.summaryFolder}
          />
        )}
        {award && (
          <Card padding="none" className={`${styles.summaryCard} ${styles.awardCard}`}>
            <span className={styles.awardBadge} aria-hidden="true">
              {award.mediaId ? (
                <img src={learnAchievementImagePath(award.mediaId)} alt="" width="40" height="40" />
              ) : (
                <AchievementIcon name={award.icon} size={36} />
              )}
            </span>
            <span className={styles.awardText}>
              <span className={styles.summaryLabel}>
                {outcome.awards.length > 1
                  ? `Новые награды · ${outcome.awards.length}`
                  : 'Новая награда'}
              </span>
              <strong>{award.title}</strong>
              <span>{award.description}</span>
            </span>
          </Card>
        )}
      </div>
      {next && (
        <section className={styles.outro} aria-labelledby="learn-next">
          <div>
            <p className={styles.outroLabel}>Следующий урок</p>
            <h2 id="learn-next">{next.title}</h2>
            <p>{next.unit}</p>
          </div>
          <LearnLink
            to="/courses/$slug/lessons/$id"
            params={{ slug, id: next.id }}
            className={cx(buttonClassName({ size: 'large' }), styles.outroAction)}
          >
            Следующий урок <Icon name="chevron-right" />
          </LearnLink>
        </section>
      )}
      {neighbors}
      <div className={styles.summaryActions}>
        <LearnLink
          to="/courses/$slug"
          params={{ slug }}
          className={cx(buttonClassName(), styles.summaryAction)}
        >
          К оглавлению курса
        </LearnLink>
        {outcome.reviewCount > 0 && (
          <LearnLink to="/vocab" search={{ review: true }} className={buttonClassName()}>
            Повторить {countRu(outcome.reviewCount, ['слово', 'слова', 'слов'])}
          </LearnLink>
        )}
      </div>
    </LessonFrame>
  )
}
