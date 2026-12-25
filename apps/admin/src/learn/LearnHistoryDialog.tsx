import { LearnRestoredPlacement, type Theme } from '@averra/schema'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { ConflictActions } from '../editor/ConflictActions'
import { RevisionList } from '../editor/RevisionList'
import { isDraftChanged } from '../editor/use-draft-save'
import { formatDateTime } from '../pages-format'
import { Button } from '../ui/Button'
import { useConfirm } from '../ui/Confirm'
import { Dialog } from '../ui/Dialog'
import { InlineAlert } from '../ui/InlineAlert'
import { FormActions, mutedClassName } from '../ui/Screen'
import styles from './Authoring.module.scss'
import { LearnAccessLabel, LearnWriteError, learnConflictNote } from './authoring-ui'
import { counted } from './course-outline'
import { LessonPreview } from './LessonPreview'
import {
  type CourseDetail,
  courseQuery,
  keepLessonDraft,
  type LearnTarget,
  learnHistoryQuery,
  learnRevisionQuery,
  placementQuery,
  restoreLearnRevision,
  useLearnWrite,
} from './learn-api'

const labels = { course: 'курса', unit: 'юнита', lesson: 'урока' } as const
const questionsCount = (count: number) => counted(count, ['вопрос', 'вопроса', 'вопросов'])

/**
 * Что станет с банком теста при возврате версии курса. Снимок без банка банк не трогает; снимок с
 * вопросами заменит банк, только если его не меняли с тех пор, как открыта история
 */
export function placementFate(snapshot: readonly unknown[] | null | undefined, current: number) {
  if (!snapshot?.length)
    return 'В этой версии теста уровня не было: банк вопросов останется как есть.'
  return `Банк теста уровня станет таким, как в этой версии: было ${questionsCount(current)}, станет ${questionsCount(snapshot.length)}. Если банк успели изменить в другом месте, он останется как есть.`
}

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
  const queryClient = useQueryClient()
  const snapshot = revision.data?.content
  // Оглавление курса, каким его видел человек, открыв историю: версии настроек, юнита и банка.
  // Возврат сверяет их — черновик, сохранённый с тех пор в другом месте, не затрётся (409)
  const [seen, setSeen] = useState<CourseDetail | undefined>(() =>
    queryClient.getQueryData(courseQuery(siteId, slug).queryKey),
  )
  const [loadingFresh, setLoadingFresh] = useState(false)
  // Банк из снимка не вернулся: его изменили после открытия истории
  const [bankKept, setBankKept] = useState(false)
  const bank = useQuery({ ...placementQuery(siteId, slug), enabled: target.type === 'course' })
  const currentQuestions = bank.data?.draft.length ?? 0
  const conflict = isDraftChanged(write.error) && target.type !== 'lesson'
  const fate =
    snapshot?.type === 'course' ? placementFate(snapshot.placement, currentQuestions) : undefined

  /** «Загрузить свежую версию»: оглавление с сервера заново — возврат пойдёт поверх него */
  async function loadFresh() {
    if (loadingFresh) return
    setLoadingFresh(true)
    try {
      setSeen(await queryClient.fetchQuery({ ...courseQuery(siteId, slug), staleTime: 0 }))
      await bank.refetch()
      write.reset()
    } finally {
      setLoadingFresh(false)
    }
  }

  async function restore() {
    if (!selected || !revision.data) return
    if (
      !(await confirm({
        title: `Вернуть версию ${revision.data.version} в черновик?`,
        description: fate
          ? `Текущие правки будут заменены. ${fate} Ученики увидят версию после публикации.`
          : 'Текущие правки будут заменены. Ученики увидят версию после публикации.',
        confirmLabel: 'Вернуть в черновик',
        tone: 'primary',
      }))
    )
      return
    const versions =
      target.type === 'course'
        ? { version: seen?.draftVersion, bankVersion: seen?.placementVersion }
        : target.type === 'unit'
          ? { version: seen?.units.find(({ key }) => key === target.id)?.version }
          : { revision: draftRevision?.() }
    setBankKept(false)
    // Ревизию берём из ответа: обновление запросов приходит позже, и сохранение сразу после
    // возврата ушло бы со старой ревизией и получило бы ложный 409
    let restored: number | undefined
    let kept = false
    write.mutate(
      async () => {
        const response = await restoreLearnRevision(param, target, selected, versions)
        if (!response.ok) return response
        const body: unknown = await response.json()
        if (
          typeof body === 'object' &&
          body !== null &&
          'draftRevision' in body &&
          typeof body.draftRevision === 'number'
        )
          restored = body.draftRevision
        if (target.type === 'lesson' && snapshot?.type === 'lesson' && restored !== undefined)
          keepLessonDraft(queryClient, { ...param, id: target.id }, snapshot.content, restored)
        if (typeof body === 'object' && body !== null && 'placement' in body)
          kept = LearnRestoredPlacement.safeParse(body.placement).data === 'kept'
        return { ok: true, status: response.status, json: async () => body }
      },
      {
        onSuccess: () => {
          onRestored?.(restored)
          // Банк не вернулся — окно остаётся открытым и говорит почему
          if (kept) setBankKept(true)
          else onClose()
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
        {history.data && history.data.length > 0 && (
          <RevisionList
            label="Версии"
            items={history.data.map(({ id, title, version, publishedAt, author }) => ({
              id,
              version,
              meta: author
                ? `${formatDateTime(publishedAt)} · ${author}`
                : formatDateTime(publishedAt),
              title,
            }))}
            selectedId={selected}
            onSelect={(id) => {
              setSelected(id)
              write.reset()
            }}
          />
        )}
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
            {fate && <p>{fate}</p>}
          </div>
        )}
        <LearnWriteError
          error={write.error}
          note={conflict ? learnConflictNote(false) : undefined}
          actions={
            conflict && (
              <ConflictActions
                stale="changed"
                busy={write.isPending}
                loadingFresh={loadingFresh}
                onLoadFresh={() => void loadFresh()}
              />
            )
          }
        />
        {bankKept && (
          <InlineAlert tone="warning" live>
            Версия возвращена в черновик, а банк теста уровня — нет: его изменили после того, как вы
            открыли историю. Проверьте банк в «Тест уровня».
          </InlineAlert>
        )}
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
