import type { LessonNavigation } from '@averra/blocks/learn-player'
import { type ReactNode, type Ref, useLayoutEffect, useRef } from 'react'
import { Icon } from '../ui/Icon'
import { AchievementIconSvg } from './achievement-icons'
import styles from './learn.module.scss'
import { LearnLink } from './navigation'
import page from './student.module.scss'

type LessonControls = {
  navigation: LessonNavigation
  remaining: number
  finish: () => void
}

export function LessonFrame({
  slug,
  title,
  children,
  xp,
  controls,
  completedSteps,
  deferReload,
}: {
  slug: string
  title: string
  children: ReactNode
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
  return (
    <div className={styles.lesson} data-learn-reload-deferred={deferReload || undefined}>
      <header ref={top} className={styles.lessonTop}>
        <div className={styles.lessonTopInner}>
          <LearnLink
            to="/courses/$slug"
            params={{ slug }}
            activeOptions={{ exact: true }}
            className={styles.lessonBack}
            aria-label="Закрыть урок"
            title="К оглавлению курса"
          >
            <Icon name="close" size={22} />
          </LearnLink>
          <div className={styles.lessonHeading}>
            <p>
              <strong title={title}>{title}</strong>
              {steps.length > 0 && (
                <span>
                  шаг {current + 1} из {steps.length}
                </span>
              )}
            </p>
            {steps.length > 0 && (
              // biome-ignore lint/a11y/noRedundantRoles: Safari без маркеров теряет семантику списка
              <ol role="list" className={styles.lessonSteps} aria-label="Шаги урока">
                {steps.map(({ id, done }, index) => (
                  <li
                    key={id}
                    aria-current={controls && index === current ? 'step' : undefined}
                    data-done={done || undefined}
                  >
                    <span className={page.hidden}>
                      Шаг {index + 1}
                      {done ? ' — пройден' : ''}
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </div>
          {xp !== undefined && (
            <p className={styles.lessonXp}>
              <AchievementIconSvg name="star" size={18} /> +{xp} XP
            </p>
          )}
        </div>
      </header>
      <div className={styles.lessonBody}>{children}</div>
      {controls && <LessonActions controls={controls} elementRef={bottom} />}
    </div>
  )
}

function LessonActions({
  controls: { navigation, remaining, finish },
  elementRef,
}: {
  controls: LessonControls
  elementRef: Ref<HTMLElement>
}) {
  return (
    <nav className={styles.lessonActions} ref={elementRef} aria-label="Навигация по уроку">
      <div className={styles.lessonActionsInner}>
        <button
          type="button"
          className={styles.button}
          disabled={!navigation.previous}
          onClick={navigation.previous}
        >
          <Icon name="chevron-left" /> Назад
        </button>
        {navigation.last && remaining > 0 && (
          <span className={styles.lessonRemaining} id="learn-remaining">
            Осталось упражнений: {remaining}
          </span>
        )}
        <button
          type="button"
          className={styles.primary}
          aria-describedby={navigation.last && remaining > 0 ? 'learn-remaining' : undefined}
          disabled={navigation.last ? remaining > 0 : !navigation.next}
          onClick={navigation.last ? finish : navigation.next}
        >
          {navigation.last ? 'Завершить урок' : 'Дальше'}
          <Icon name={navigation.last ? 'check' : 'arrow-right'} />
        </button>
      </div>
    </nav>
  )
}
