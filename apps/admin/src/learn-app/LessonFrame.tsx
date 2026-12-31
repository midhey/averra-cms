import type { LessonNavigation } from '@averra/blocks/learn-player'
import { LearnLevel } from '@averra/schema'
import { type ReactNode, type Ref, useLayoutEffect, useRef } from 'react'
import { AchievementIcon } from '../ui/AchievementIcon'
import { Button, iconButtonClassName } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { LevelTag } from '../ui/LevelTag'
import { levelAt } from '../ui/notebook'
import { SegmentedProgress } from '../ui/SegmentedProgress'
import styles from './learn.module.scss'
import { LearnLink } from './navigation'

type LessonControls = {
  navigation: LessonNavigation
  remaining: number
  finish: () => void
  /** Урок завершается: кнопка занята и второй раз не нажимается */
  finishing?: boolean
}

export function LessonFrame({
  slug,
  title,
  children,
  level,
  xp,
  controls,
  completedSteps,
  deferReload,
}: {
  slug: string
  title: string
  children: ReactNode
  level?: (typeof LearnLevel.options)[number] | undefined
  xp?: number
  controls?: LessonControls
  completedSteps?: LessonNavigation['steps']
  deferReload?: boolean
}) {
  const top = useRef<HTMLElement>(null)
  const bottom = useRef<HTMLElement>(null)
  const hasControls = Boolean(controls)

  useLayoutEffect(() => {
    const root = document.documentElement
    const header = top.current
    const actions = hasControls ? bottom.current : null
    if (!header) return
    // Высота полос зависит от ширины и размеров шрифта. Учитываем её при фокусе и переходах по якорям.
    function measure() {
      root.style.setProperty('--lesson-top', `${header?.offsetHeight ?? 0}px`)
      root.style.setProperty('--lesson-bottom', `${actions?.offsetHeight ?? 0}px`)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(header)
    if (actions) observer.observe(actions)
    return () => {
      observer.disconnect()
      root.style.removeProperty('--lesson-top')
      root.style.removeProperty('--lesson-bottom')
    }
  }, [hasControls])

  const steps = controls?.navigation.steps ?? completedSteps ?? []
  const current = controls?.navigation.index ?? steps.length - 1
  const Title = controls ? 'h1' : 'strong'
  return (
    <div className={styles.lesson} data-learn-reload-deferred={deferReload || undefined}>
      <header ref={top} className={styles.lessonTop}>
        <div className={styles.lessonTopInner}>
          <LearnLink
            to="/courses/$slug"
            params={{ slug }}
            activeOptions={{ exact: true }}
            className={iconButtonClassName({ variant: 'secondary' })}
            aria-label="Закрыть урок"
            title="К оглавлению курса"
          >
            <Icon name="close" />
          </LearnLink>
          <div className={styles.lessonHeading}>
            <div className={styles.lessonTitle}>
              {level && (
                <LevelTag
                  level={levelAt(LearnLevel.options.indexOf(level))}
                  title={`Уровень ${level}`}
                >
                  {level}
                </LevelTag>
              )}
              <Title title={title}>{title}</Title>
              {steps.length > 0 && (
                <span className={styles.lessonCount}>
                  {controls ? `шаг ${current + 1} из ${steps.length}` : 'урок завершён'}
                </span>
              )}
            </div>
          </div>
          {xp !== undefined && (
            <p className={styles.lessonXp}>
              <AchievementIcon name="star" size={18} /> +{xp} XP
            </p>
          )}
          {steps.length > 0 && (
            <SegmentedProgress
              className={styles.lessonSteps}
              label="Шаги урока"
              segments={steps.map((_, index) => `Шаг ${index + 1}`)}
              current={controls ? current : steps.length}
              completed={steps.map(({ done }) => done)}
            />
          )}
        </div>
      </header>
      <div className={styles.lessonBody}>{children}</div>
      {controls && <LessonActions controls={controls} elementRef={bottom} />}
    </div>
  )
}

function LessonActions({
  controls: { navigation, remaining, finish, finishing = false },
  elementRef,
}: {
  controls: LessonControls
  elementRef: Ref<HTMLElement>
}) {
  return (
    <nav className={styles.lessonActions} ref={elementRef} aria-label="Навигация по уроку">
      <div className={styles.lessonActionsInner}>
        <Button
          icon="chevron-left"
          size="large"
          aria-label="Назад"
          className={styles.lessonPrevious}
          disabled={!navigation.previous}
          onClick={navigation.previous}
        >
          <span>Назад</span>
        </Button>
        {navigation.last && remaining > 0 ? (
          <span className={styles.lessonRemaining} id="learn-remaining">
            Осталось упражнений: {remaining}
          </span>
        ) : (
          navigation.hint && (
            <span className={styles.lessonRemaining} aria-hidden="true">
              {navigation.hint}
            </span>
          )
        )}
        <Button
          variant="primary"
          size="large"
          className={styles.lessonForward}
          aria-describedby={navigation.last && remaining > 0 ? 'learn-remaining' : undefined}
          disabled={navigation.last ? remaining > 0 : !navigation.next}
          loading={navigation.last && finishing}
          onClick={navigation.last ? finish : navigation.next}
        >
          {navigation.last ? 'Завершить урок' : 'Дальше'}
          {/* Занятая кнопка показывает спиннер: вторая иконка рядом с ним лишняя */}
          {!(navigation.last && finishing) && (
            <Icon name={navigation.last ? 'check' : 'chevron-right'} />
          )}
        </Button>
      </div>
    </nav>
  )
}
