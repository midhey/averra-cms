import { Button } from '../ui/Button'
import { cx } from '../ui/cx'
import { ExternalLink } from '../ui/ExternalLink'
import { Note } from '../ui/Note'
import { StatusPill, type StatusTone } from '../ui/StatusPill'
import { type StepItem, Steps } from '../ui/Steps'
import styles from './PublishRail.module.scss'

/** Где правка на пути «изменил → сохранил → опубликовал» */
export type PublishStep = 'edit' | 'draft' | 'live'

const steps: readonly { id: PublishStep; label: string }[] = [
  { id: 'edit', label: 'Правки' },
  { id: 'draft', label: 'Черновик сохранён' },
  { id: 'live', label: 'На сайте' },
]

type PublishRailProps = {
  step: PublishStep
  /** Строка состояния: что идёт сейчас или что с черновиком. Её же читает диктор */
  status: { label: string; tone: StatusTone }
  /** Адрес страницы на сайте; null — сайт без адреса или страница ещё не публиковалась */
  liveUrl: string | null
  /** Подсказка роли без права публикации: что делать, когда правки готовы */
  publishNote?: string | undefined
  canPublish: boolean
  saving: boolean
  publishing: boolean
  saveDisabled: boolean
  publishDisabled: boolean
  onSave: () => void
  onPublish: () => void
  /** Узкий экран: кнопки поменьше, путь прячется — остаётся строка состояния */
  narrow: boolean
  /** Место в раскладке экрана (строка сетки редактора) */
  className?: string
}

/**
 * Панель публикации внизу редактора: путь правки, состояние, «Открыть на сайте», «Сохранить» и
 * «Опубликовать». Видна всегда, на любой вкладке: после правки сразу видно, что делать дальше
 */
export function PublishRail({
  step,
  status,
  liveUrl,
  publishNote,
  canPublish,
  saving,
  publishing,
  saveDisabled,
  publishDisabled,
  onSave,
  onPublish,
  narrow,
  className,
}: PublishRailProps) {
  const current = steps.findIndex((item) => item.id === step)
  const size = narrow ? 'small' : 'medium'
  return (
    <section className={cx(styles.rail, className)} aria-label="Публикация">
      <div className={styles.state}>
        {!narrow && (
          <Steps
            layout="inline"
            label="Путь правки"
            items={steps.map((item, index): StepItem => {
              // «На сайте» — последний шаг: дошли до него — он тоже пройден
              const done = index < current || (step === 'live' && index === current)
              return {
                id: item.id,
                label: item.label,
                state: done ? 'done' : index === current ? 'current' : 'pending',
                current: index === current,
              }
            })}
          />
        )}
        <span role="status" className={styles.status}>
          <StatusPill tone={status.tone} appearance={narrow ? 'dot' : 'pill'}>
            {status.label}
          </StatusPill>
        </span>
        {publishNote && <Note inline>{publishNote}</Note>}
      </div>
      <div className={styles.actions}>
        {liveUrl && (
          <ExternalLink href={liveUrl} button={{ variant: 'quiet', size }}>
            {narrow ? 'На сайте' : 'Открыть на сайте'}
          </ExternalLink>
        )}
        {/* Недоступность — aria-disabled, а не disabled: после сохранения кнопка остаётся
            в фокусе, и следующий Tab идёт дальше по панели, а не с начала страницы */}
        <Button
          size={size}
          loading={saving}
          aria-disabled={saveDisabled && !saving ? true : undefined}
          onClick={() => {
            if (!saveDisabled) onSave()
          }}
        >
          Сохранить
        </Button>
        {/* Клиент публиковать не может: API ответит 403, кнопка только сбивала бы с толку */}
        {canPublish && (
          <Button
            variant="primary"
            size={size}
            loading={publishing}
            aria-disabled={publishDisabled && !publishing ? true : undefined}
            onClick={() => {
              if (!publishDisabled) onPublish()
            }}
          >
            Опубликовать
          </Button>
        )}
      </div>
    </section>
  )
}
