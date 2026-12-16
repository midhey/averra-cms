import type { Theme } from '@averra/schema'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { formatDateTime } from '../pages-format'
import { Button } from '../ui/Button'
import { useConfirm } from '../ui/Confirm'
import { Dialog } from '../ui/Dialog'
import { FormActions, mutedClassName } from '../ui/Screen'
import styles from './Authoring.module.scss'
import { LearnAccessLabel, LearnWriteError } from './authoring-ui'
import { LessonPreview } from './LessonPreview'
import {
  type LearnTarget,
  learnHistoryQuery,
  learnRevisionQuery,
  restoreLearnRevision,
  useLearnWrite,
} from './learn-api'

const labels = { course: 'курса', unit: 'юнита', lesson: 'урока' } as const

export function LearnHistoryDialog({
  siteId,
  slug,
  target,
  theme,
  canRestore,
  draftRevision,
  onClose,
  onRestored,
}: {
  siteId: string
  slug: string
  target: LearnTarget
  theme: Theme
  canRestore: boolean
  /** Ревизия черновика урока, поверх которого возвращают версию (из открытого редактора) */
  draftRevision?: () => number
  onClose: () => void
  /** draftRevision — новая ревизия черновика урока из ответа возврата */
  onRestored?: (draftRevision?: number) => void
}) {
  const [selected, setSelected] = useState<string>()
  const param = { siteId, slug }
  const history = useQuery(learnHistoryQuery(param, target))
  const revision = useQuery(learnRevisionQuery(param, target, selected))
  const write = useLearnWrite(siteId)
  const confirm = useConfirm()
  const snapshot = revision.data?.content

  async function restore() {
    if (!selected || !revision.data) return
    if (
      !(await confirm({
        title: `Вернуть версию ${revision.data.version} в черновик?`,
        description: 'Текущие правки будут заменены. Ученики увидят версию после публикации.',
        confirmLabel: 'Вернуть в черновик',
        tone: 'primary',
      }))
    )
      return
    // Ревизию берём из ответа: обновление запросов приходит позже, и сохранение сразу после
    // возврата ушло бы со старой ревизией и получило бы ложный 409
    let restored: number | undefined
    write.mutate(
      async () => {
        const response = await restoreLearnRevision(param, target, selected, draftRevision?.())
        if (!response.ok) return response
        const body: unknown = await response.json()
        if (
          typeof body === 'object' &&
          body !== null &&
          'draftRevision' in body &&
          typeof body.draftRevision === 'number'
        )
          restored = body.draftRevision
        return { ok: true, status: response.status, json: async () => body }
      },
      {
        onSuccess: () => {
          onRestored?.(restored)
          onClose()
        },
      },
    )
  }

  return (
    <Dialog open onClose={onClose} title={`История ${labels[target.type]}`} size="large">
      <div className={styles.itemBody}>
        {history.isPending && <p role="status">Загружаем историю…</p>}
        <LearnWriteError error={history.error} />
        {history.data?.length === 0 && <p className={mutedClassName}>Публикаций пока нет.</p>}
        <ol className={styles.list} aria-label="Версии">
          {history.data?.map(({ id, title, version, publishedAt, author }) => (
            <li key={id}>
              <Button
                aria-pressed={selected === id}
                onClick={() => {
                  setSelected(id)
                  write.reset()
                }}
              >
                Версия {version} · {title}
              </Button>{' '}
              <span className={mutedClassName}>
                {formatDateTime(publishedAt)}
                {author && ` · ${author}`}
              </span>
            </li>
          ))}
        </ol>
        {selected && revision.isPending && <p role="status">Загружаем версию…</p>}
        <LearnWriteError error={revision.error} />
        {snapshot?.type === 'lesson' && (
          <LessonPreview theme={theme} lesson={{ ...snapshot.content, id: selected ?? '' }} />
        )}
        {snapshot && snapshot.type !== 'lesson' && (
          <div className={styles.inspector}>
            <h3>{snapshot.content.title}</h3>
            {snapshot.content.description && <p>{snapshot.content.description}</p>}
            {snapshot.type === 'unit' && <LearnAccessLabel access={snapshot.access} />}
            {snapshot.type === 'course' && snapshot.placement && (
              <p>Вопросов теста уровня: {snapshot.placement.length}</p>
            )}
          </div>
        )}
        <LearnWriteError error={write.error} />
        {snapshot && canRestore && (
          <FormActions>
            <Button variant="primary" loading={write.isPending} onClick={() => void restore()}>
              Вернуть в черновик
            </Button>
          </FormActions>
        )}
      </div>
    </Dialog>
  )
}
