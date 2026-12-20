import type { LearnAccess, LearnExerciseSet } from '@averra/schema'
import { useBlocker } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { ApiRequestError, messageOf } from '../errors'
import { useConfirm } from '../ui/Confirm'
import { Icon } from '../ui/Icon'
import { InlineAlert } from '../ui/InlineAlert'
import { StatusPill } from '../ui/StatusPill'
import styles from './Authoring.module.scss'

export const exerciseSetTitles = { basic: 'Базовый', language: 'Языковой' } satisfies Record<
  LearnExerciseSet,
  string
>

export function LearnStatus({ published, changed }: { published: boolean; changed?: boolean }) {
  return (
    <StatusPill tone={published && !changed ? 'success' : 'warning'}>
      {published ? (changed ? 'Есть черновик' : 'Опубликовано') : 'Черновик'}
    </StatusPill>
  )
}

export function LessonStatus({ published, changed }: { published: boolean; changed: boolean }) {
  return (
    <StatusPill tone={!published ? 'neutral' : changed ? 'warning' : 'success'}>
      {!published ? 'Черновик' : changed ? 'Есть правки' : 'На сайте'}
    </StatusPill>
  )
}

export function LearnAccessLabel({ access }: { access: LearnAccess }) {
  return (
    <span className={styles.access}>
      <Icon name={access === 'locked' ? 'lock' : 'unlock'} size={15} />
      {access === 'locked' ? 'Закрыт' : 'Открыт'}
    </span>
  )
}

/**
 * Ошибка записи в Learn. note — что сделать, абзацем под заголовком; actions — кнопки выхода под
 * текстом (конфликт версий: ConflictActions, как в редакторе страниц)
 */
export function LearnWriteError({
  error,
  note,
  actions,
}: {
  error: unknown
  note?: string | undefined
  actions?: ReactNode
}) {
  if (!error) return null
  const issues = error instanceof ApiRequestError ? error.issues : []
  return (
    <InlineAlert tone="danger" title={messageOf(error)} live>
      {note && <p>{note}</p>}
      {issues.length > 0 && (
        <ul>
          {issues.map(({ path, message }, index) => (
            <li key={`${path}-${index}`}>{message}</li>
          ))}
        </ul>
      )}
      {actions}
    </InlineAlert>
  )
}

/** Подсказка под ошибкой «черновик изменили в другом месте» на экранах Learn */
export const learnConflictNote = (overwrite: boolean) =>
  overwrite
    ? 'Загрузите свежую версию — правки на этом экране пропадут — или сохраните свои правки поверх: тогда пропадут чужие.'
    : 'Загрузите свежую версию — правки на этом экране пропадут, нужное скопируйте заранее.'

export const issueAt = (error: unknown, key: string) =>
  error instanceof ApiRequestError
    ? error.issues.find(({ path }) => path === key)?.message
    : undefined

export function useLearnUnsaved(unsaved: boolean) {
  const confirm = useConfirm()
  useBlocker({
    disabled: !unsaved,
    enableBeforeUnload: unsaved,
    shouldBlockFn: async () =>
      !(await confirm({
        title: 'Уйти без сохранения?',
        description: 'Несохранённые изменения пропадут.',
        confirmLabel: 'Уйти без сохранения',
        cancelLabel: 'Остаться',
      })),
  })
}
