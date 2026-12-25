import { useIsMutating, useMutation, useQuery } from '@tanstack/react-query'
import type { InferResponseType } from 'hono/client'
import { useRef, useState } from 'react'
import { api } from '../api'
import { restoreQuestion } from '../editor/history-format'
import { RevisionList } from '../editor/RevisionList'
import { draftChangedNotice, freshLoadedNotice, isDraftChanged } from '../editor/use-draft-save'
import { apiRequestError, messageOf } from '../errors'
import { formatDateTime } from '../pages-format'
import { customBlockRevisionsQuery } from '../queries'
import { Button } from '../ui/Button'
import { useConfirm } from '../ui/Confirm'
import { focusAfterRemoval } from '../ui/focus-after-removal'
import { InlineAlert } from '../ui/InlineAlert'
import { Note } from '../ui/Note'
import { QueryState } from '../ui/QueryState'
import { StatusPill } from '../ui/StatusPill'
import styles from './CustomBlockHistory.module.scss'

type BlockGet = (typeof api.sites)[':siteId']['custom-blocks'][':key']['$get']
/** Свой блок, как его отдаёт API после возврата версии */
export type CustomBlockView = InferResponseType<BlockGet, 200>

type CustomBlockHistoryProps = {
  siteId: string
  blockKey: string
  /** В форме есть несохранённые правки: перед возвратом спросить, они пропадут */
  unsaved: boolean
  /** Версия черновика на экране: черновик, сохранённый в другом месте, возврат не затрёт */
  version: () => string
  onRestored: (view: CustomBlockView) => void
  /**
   * «Загрузить свежую версию» после отказа 409 «черновик изменили»: тот же выход, что у конфликта
   * при сохранении. true — черновик с сервера встал в форму
   */
  onLoadFresh: () => Promise<boolean>
}

const restoreKey = (siteId: string, blockKey: string) => ['restore-block', siteId, blockKey]

/** Идёт возврат версии блока: он заменит форму целиком, поля закрыты (FormLock) */
export const useRestoringBlock = (siteId: string, blockKey: string) =>
  useIsMutating({ mutationKey: restoreKey(siteId, blockKey) }) > 0

/**
 * История публикаций своего блока — та же, что у страницы, темы и урока: версии карточками
 * (RevisionList), выбранную можно вернуть в черновик. Раньше у блока был свой плоский список с
 * кнопкой в каждой строке и своё подтверждение
 */
export function CustomBlockHistory({
  siteId,
  blockKey,
  unsaved,
  version,
  onRestored,
  onLoadFresh,
}: CustomBlockHistoryProps) {
  const query = useQuery(customBlockRevisionsQuery(siteId, blockKey))
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [notice, setNotice] = useState<string>()
  const [loadingFresh, setLoadingFresh] = useState(false)
  const restoreButton = useRef<HTMLButtonElement>(null)
  const confirm = useConfirm()
  const selected = query.data?.find((revision) => revision.id === selectedId)
  const restore = useMutation({
    mutationKey: restoreKey(siteId, blockKey),
    mutationFn: async (revisionId: string) => {
      const res = await api.sites[':siteId']['custom-blocks'][':key'].revisions[
        ':revisionId'
      ].restore.$post({
        param: { siteId, key: blockKey, revisionId },
        query: { version: version() },
      })
      if (res.status !== 200) throw await apiRequestError(res)
      return res.json()
    },
    onSuccess: (view) => onRestored(view),
  })
  // Черновик сохранили в другом месте, пока экран был открыт: возврат затёр бы чужие правки
  const conflict = restore.error && isDraftChanged(restore.error) ? restore.error : undefined
  const restoreBlocked = restore.isPending || loadingFresh

  async function loadFresh() {
    if (loadingFresh) return
    setLoadingFresh(true)
    try {
      if (await onLoadFresh()) {
        restore.reset()
        setNotice(freshLoadedNotice.text)
        // Кнопка ушла вместе с конфликтом: фокус — на «Вернуть в черновик», чтобы вернуть снова
        focusAfterRemoval([restoreButton.current])
      }
    } finally {
      setLoadingFresh(false)
    }
  }

  return (
    <div className={styles.panel}>
      <QueryState
        query={query}
        loading="Загружаем историю публикаций"
        errorTitle="Не удалось загрузить историю"
        isEmpty={(revisions) => revisions.length === 0}
        empty={<Note>Блок ещё не публиковали: истории нет.</Note>}
      >
        {(revisions) => (
          <RevisionList
            label="История публикаций"
            items={revisions.map((revision, index) => ({
              id: revision.id,
              version: revision.version,
              meta: `${formatDateTime(revision.publishedAt)} · ${revision.author ?? 'автор неизвестен'}`,
              // Каждая публикация пишет версию: верхняя — та, что сейчас на сайте
              badge: index === 0 && <StatusPill tone="success">на сайте</StatusPill>,
            }))}
            selectedId={selectedId}
            disabled={restore.isPending}
            onSelect={(revisionId) => {
              setSelectedId(revisionId)
              setNotice(undefined)
              restore.reset()
            }}
          />
        )}
      </QueryState>
      {selected && (
        <div className={styles.actions}>
          <Note>
            Черновик заменится версией {selected.version}. Сайт изменится после публикации.
          </Note>
          {/* Пока идёт запрос — aria-disabled и загрузка: нажатая кнопка остаётся в фокусе */}
          <Button
            ref={restoreButton}
            loading={restore.isPending}
            aria-disabled={restoreBlocked || undefined}
            onClick={async () => {
              if (
                unsaved &&
                !(await confirm({
                  title: restoreQuestion(selected),
                  confirmLabel: 'Вернуть в черновик',
                  tone: 'primary',
                }))
              )
                return
              setNotice(undefined)
              restore.mutate(selected.id)
            }}
          >
            Вернуть в черновик
          </Button>
        </div>
      )}
      {conflict ? (
        <InlineAlert
          tone="danger"
          action={
            <Button size="small" loading={loadingFresh} onClick={() => void loadFresh()}>
              Загрузить свежую версию
            </Button>
          }
        >
          {draftChangedNotice(conflict).notice.text}
        </InlineAlert>
      ) : (
        restore.error && (
          <InlineAlert tone="danger">
            Не удалось вернуть версию: {messageOf(restore.error)}
          </InlineAlert>
        )
      )}
      {notice && (
        <InlineAlert tone="success" live>
          {notice}
        </InlineAlert>
      )}
    </div>
  )
}
