import { useQuery } from '@tanstack/react-query'
import { useEffect, useId, useRef } from 'react'
import { formatDateTime } from '../pages-format'
import { revisionsQuery } from '../queries'
import { Button } from '../ui/Button'
import { Note } from '../ui/Note'
import { QueryState } from '../ui/QueryState'
import { StatusPill } from '../ui/StatusPill'
import styles from './History.module.scss'
import { authorLabel, type HistoryRevision } from './history-format'
import { RevisionList } from './RevisionList'

export type { HistoryRevision }

type HistoryProps = {
  /** id панели: на него ссылается кнопка «История» через aria-controls */
  id: string
  siteId: string
  slug: string
  selectedId: string | null
  restoring: boolean
  onSelect: (revision: HistoryRevision | null) => void
  onRestore: (revision: HistoryRevision) => void
}

/**
 * Публикации страницы, новые сверху. Выбранную версию редактор показывает в предпросмотре,
 * а отсюда её можно вернуть в черновик. Верхняя версия — та, что сейчас на сайте:
 * опубликованное меняет только публикация, и каждая публикация пишет версию
 */
export function History(props: HistoryProps) {
  const { id, siteId, slug, selectedId, restoring, onSelect, onRestore } = props
  const headingId = useId()
  const query = useQuery(revisionsQuery(siteId, slug))
  const revisions = query.data
  const selected = revisions?.find((revision) => revision.id === selectedId)
  const panelRef = useRef<HTMLElement>(null)
  const lastSelectedId = useRef(selectedId)

  // «Вернуть в черновик» и «Показать черновик» пропадают вместе с выбором версии, и фокус
  // ушёл бы в никуда: следующий Tab начался бы с начала страницы. Возвращаем его на версию
  useEffect(() => {
    const previous = lastSelectedId.current
    lastSelectedId.current = selectedId
    if (selectedId !== null || previous === null) return
    const active = document.activeElement
    if (active && active !== document.body && active.isConnected) return
    panelRef.current?.querySelector<HTMLElement>(`[data-revision-id="${previous}"]`)?.focus()
  }, [selectedId])

  return (
    <aside ref={panelRef} id={id} className={styles.panel} aria-labelledby={headingId}>
      <h2 id={headingId} className={styles.heading}>
        История публикаций
      </h2>

      <QueryState
        query={query}
        loading="Загружаем историю публикаций"
        errorTitle="Не удалось загрузить историю"
        isEmpty={(list) => list.length === 0}
        empty={
          <p className={styles.empty}>
            Страницу ещё не публиковали. Каждая публикация появится здесь.
          </p>
        }
      >
        {(list) => (
          <RevisionList
            items={list.map((revision, index) => ({
              id: revision.id,
              version: revision.version,
              meta: `${formatDateTime(revision.publishedAt)} · ${authorLabel(revision.author)}`,
              title: revision.title,
              badge: index === 0 && <StatusPill tone="success">сейчас на сайте</StatusPill>,
            }))}
            selectedId={selectedId}
            onSelect={(revisionId) =>
              onSelect(
                revisionId === selectedId
                  ? null
                  : (list.find((revision) => revision.id === revisionId) ?? null),
              )
            }
          />
        )}
      </QueryState>

      {selected && (
        <div className={styles.footer}>
          <Note>
            Черновик заменится версией {selected.version}. Сайт не изменится, пока черновик не
            опубликуют.
          </Note>
          <div className={styles.actions}>
            {/* aria-disabled, а не disabled: нажатая кнопка остаётся в фокусе, пока идёт возврат */}
            <Button
              variant="primary"
              aria-disabled={restoring || undefined}
              onClick={() => {
                if (!restoring) onRestore(selected)
              }}
            >
              Вернуть в черновик
            </Button>
            <Button onClick={() => onSelect(null)}>Показать черновик</Button>
          </div>
        </div>
      )}
    </aside>
  )
}
