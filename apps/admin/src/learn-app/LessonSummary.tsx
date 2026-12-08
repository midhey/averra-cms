import type { LessonNavigation } from '@averra/blocks/learn-player'
import {
  countRu,
  type LearnCabinetAchievement,
  type LearnLevel,
  learnAchievementImagePath,
} from '@averra/schema'
import { type ReactNode, useEffect, useRef } from 'react'
import { AchievementIcon } from '../ui/AchievementIcon'
import { Button, buttonClassName } from '../ui/Button'
import { Card } from '../ui/Card'
import { Icon } from '../ui/Icon'
import { Stamp } from '../ui/Stamp'
import { Sticker } from '../ui/Sticker'
import { LessonFrame } from './LessonFrame'
import styles from './lesson.module.scss'
import { LearnLink } from './navigation'
import { passScore } from './progress'
import student from './student.module.scss'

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
  return (
    <LessonFrame
      slug={slug}
      title={title}
      level={level}
      xp={outcome.xp}
      completedSteps={outcome.steps}
    >
      <div className={student.head}>
        <h1 ref={heading} tabIndex={-1}>
          Урок завершён
        </h1>
        <p className={student.note}>{title}</p>
      </div>
      <div className={styles.summary}>
        <Card padding="compact" className={`${styles.summaryCard} ${styles.resultCard}`}>
          <p className={student.eyebrow}>Результат</p>
          <p className={styles.summaryValue}>{Math.round(outcome.score * 100)}%</p>
          {outcome.score >= passScore && (
            <Stamp size="small" className={styles.passStamp}>
              ЗАЧЁТ
            </Stamp>
          )}
          <p className={student.note}>
            {exerciseCount
              ? `Верно: ${correct} из ${checked} проверенных ответов.`
              : 'Материал изучен.'}
          </p>
        </Card>
        <Sticker tone={2} tilt="none" font="body" className={styles.summaryCard}>
          <p className={student.eyebrow}>Опыт за урок</p>
          <p className={styles.summaryValue}>+{outcome.xp} XP</p>
          <p className={styles.goalNote}>
            {goalReached
              ? 'Цель дня выполнена ✓'
              : `Цель дня — ${outcome.dailyXp} из ${outcome.dailyGoal} XP`}
          </p>
        </Sticker>
        {outcome.wordsAdded > 0 && (
          <Card padding="compact" className={styles.summaryCard}>
            <p className={student.eyebrow}>В словарь</p>
            <p className={styles.summaryValue}>
              +{countRu(outcome.wordsAdded, ['слово', 'слова', 'слов'])}
            </p>
            <LearnLink to="/vocab" className={buttonClassName({ variant: 'quiet', size: 'small' })}>
              Открыть словарь <Icon name="arrow-right" />
            </LearnLink>
          </Card>
        )}
        {outcome.awards.length > 0 && (
          <Card padding="compact" className={styles.summaryCard}>
            <p className={student.eyebrow}>Новая награда</p>
            {outcome.awards.map(({ id, title, icon, mediaId }) => (
              <p key={id} className={styles.reward}>
                {mediaId ? (
                  <img src={learnAchievementImagePath(mediaId)} alt="" width="32" height="32" />
                ) : (
                  <AchievementIcon name={icon} size={32} />
                )}
                <strong>{title}</strong>
              </p>
            ))}
          </Card>
        )}
      </div>
      {next && (
        <Card as="section" tone="inverse" className={styles.outro} aria-labelledby="learn-next">
          <div>
            <p>Следующий урок</p>
            <h2 id="learn-next">{next.title}</h2>
            <p>{next.unit}</p>
          </div>
          <LearnLink
            to="/courses/$slug/lessons/$id"
            params={{ slug, id: next.id }}
            className={buttonClassName({ variant: 'inverse', size: 'large' })}
          >
            Следующий урок <Icon name="arrow-right" />
          </LearnLink>
        </Card>
      )}
      {neighbors}
      <div className={styles.summaryActions}>
        <LearnLink to="/courses/$slug" params={{ slug }} className={buttonClassName()}>
          К оглавлению курса
        </LearnLink>
        {outcome.reviewCount > 0 && (
          <LearnLink to="/vocab" search={{ review: true }} className={buttonClassName()}>
            Повторить слова
          </LearnLink>
        )}
        <Button variant="quiet" onClick={repeat}>
          Повторить урок
        </Button>
      </div>
    </LessonFrame>
  )
}
