import { useQuery } from '@tanstack/react-query'
import { useEffect, useId, useRef } from 'react'
import { messageOf } from '../errors'
import { formatDateTime } from '../pages-format'
import { revisionsQuery } from '../queries'
import { Button } from '../ui/Button'
import { InlineAlert } from '../ui/InlineAlert'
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
  const { data: revisions, error, isPending } = useQuery(revisionsQuery(siteId, slug))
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

      {isPending && <p className={styles.empty}>Загружаю историю…</p>}
      {error && (
        <InlineAlert tone="danger">Не удалось загрузить историю: {messageOf(error)}</InlineAlert>
      )}
      {revisions?.length === 0 && (
        <p className={styles.empty}>
          Страницу ещё не публиковали. Каждая публикация появится здесь.
        </p>
      )}

      {revisions && revisions.length > 0 && (
        <RevisionList
          items={revisions.map((revision, index) => ({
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
                : (revisions.find((revision) => revision.id === revisionId) ?? null),
            )
          }
        />
      )}

      {selected && (
        <div className={styles.footer}>
          <p className={styles.hint}>
            Черновик заменится версией {selected.version}. Сайт не изменится, пока черновик не
            опубликуют.
          </p>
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
