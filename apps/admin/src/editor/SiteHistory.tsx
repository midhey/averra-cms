import { useIsMutating, useMutation, useQuery } from '@tanstack/react-query'
import { useId, useRef, useState } from 'react'
import { api } from '../api'
import { apiRequestError, messageOf } from '../errors'
import { formatDateTime } from '../pages-format'
import { type SiteRevisionEntity, siteRevisionsQuery } from '../queries'
import { Button } from '../ui/Button'
import { useConfirm } from '../ui/Confirm'
import { focusAfterRemoval } from '../ui/focus-after-removal'
import { InlineAlert } from '../ui/InlineAlert'
import { Note } from '../ui/Note'
import { StatusPill } from '../ui/StatusPill'
import styles from './History.module.scss'
import {
  authorLabel,
  type RevisionSummary,
  restoredMessage,
  restoreQuestion,
} from './history-format'
import { RevisionList } from './RevisionList'
import { draftChangedNotice, freshLoadedNotice, isDraftChanged } from './use-draft-save'

type Props = {
  siteId: string
  entity: SiteRevisionEntity
  canRestore: boolean
  unsaved: boolean
  busy: boolean
  /**
   * Версия черновика, на котором открыт экран (draft-version.ts): возврат не затрёт черновик,
   * сохранённый за это время в другом месте. Функция — версия берётся в момент нажатия
   */
  version?: () => string | undefined
  /** Показать возвращённый черновик на экране. false — он вернулся, но экран не обновился */
  onRestored: () => Promise<boolean>
  /**
   * «Загрузить свежую версию» после отказа 409 «черновик изменили»: тот же выход, что у конфликта
   * при сохранении. true — черновик с сервера встал в форму. Без него — только текст ошибки
   */
  onLoadFresh?: () => Promise<boolean>
}

const restoreKey = (siteId: string, entity: SiteRevisionEntity) => ['restore', siteId, entity]

/**
 * Идёт возврат версии из истории: он заменит форму экрана целиком, и на это время она не должна
 * принимать правки (FormLock)
 */
export const useRestoringRevision = (siteId: string, entity: SiteRevisionEntity) =>
  useIsMutating({ mutationKey: restoreKey(siteId, entity) }) > 0

/** История общих настроек: тот же возврат в черновик, что у страниц, без предпросмотра версии */
export function SiteHistory({
  siteId,
  entity,
  canRestore,
  unsaved,
  busy,
  version,
  onRestored,
  onLoadFresh,
}: Props) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [notice, setNotice] = useState<string>()
  // Версия, которая уже в черновике, а экран её не показывает: перечитать не удалось
  const [notShown, setNotShown] = useState<RevisionSummary>()
  // Версия черновика на экране, когда просили возврат. Сменилась — свежий черновик загрузили и без
  // истории (кнопкой у «Сохранить»), и просьба загрузить его здесь устарела
  const [askedVersion, setAskedVersion] = useState<string>()
  const outdated = version?.() !== askedVersion
  // Версия — отпечаток содержимого и может повториться: забываем её, чтобы просьба не вернулась
  if (outdated && askedVersion !== undefined) setAskedVersion(undefined)
  const [loadingFresh, setLoadingFresh] = useState(false)
  const restoreButton = useRef<HTMLButtonElement>(null)
  const confirm = useConfirm()
  const history = useQuery({ ...siteRevisionsQuery(siteId, entity), enabled: open })
  const selected = history.data?.find((revision) => revision.id === selectedId)
  const restore = useMutation({
    mutationKey: restoreKey(siteId, entity),
    mutationFn: async () => {
      if (!selected) return
      const draft = version?.()
      setAskedVersion(draft)
      const res = await api.sites[':siteId'][entity].revisions[':revisionId'].restore.$post({
        param: { siteId, revisionId: selected.id },
        query: { version: draft },
      })
      if (!res.ok) throw await apiRequestError(res)
      if (await onRestored()) setNotice(restoredMessage(selected, true))
      else setNotShown(selected)
    },
  })
  // Черновик сохранили в другом месте, пока экран был открыт: возврат затёр бы чужие правки
  const conflict = restore.error && isDraftChanged(restore.error) ? restore.error : undefined
  const restoreBlocked = busy || restore.isPending || loadingFresh

  async function loadFresh() {
    if (!onLoadFresh || loadingFresh) return
    setLoadingFresh(true)
    try {
      if (await onLoadFresh()) {
        restore.reset()
        setNotice(notShown ? restoredMessage(notShown, true) : freshLoadedNotice.text)
        setNotShown(undefined)
        // Кнопка ушла вместе с конфликтом: фокус — на «Вернуть в черновик», чтобы вернуть снова
        focusAfterRemoval([restoreButton.current])
      }
    } finally {
      setLoadingFresh(false)
    }
  }

  const freshButton = onLoadFresh && (
    <Button size="small" loading={loadingFresh} onClick={() => void loadFresh()}>
      Загрузить свежую версию
    </Button>
  )

  return (
    <div>
      <Button aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
        История
      </Button>
      {open && (
        <section id={id} aria-label="История публикаций" className={styles.list}>
          <h2 className={styles.heading}>История публикаций</h2>
          {history.isPending && <p role="status">Загружаю историю…</p>}
          {history.error && (
            <InlineAlert tone="danger">
              Не удалось загрузить историю: {messageOf(history.error)}
            </InlineAlert>
          )}
          {history.data?.length === 0 && (
            <p>Публикаций пока нет. Каждая публикация появится здесь.</p>
          )}
          {history.data && (
            <RevisionList
              items={history.data.map((revision) => ({
                id: revision.id,
                version: revision.version,
                meta: `${formatDateTime(revision.publishedAt)} · ${authorLabel(revision.author)}`,
                badge: revision.current && <StatusPill tone="success">текущая</StatusPill>,
              }))}
              selectedId={selectedId}
              disabled={restore.isPending}
              onSelect={(revisionId) => {
                setSelectedId(revisionId)
                setNotice(undefined)
                setNotShown(undefined)
                restore.reset()
              }}
            />
          )}
          {selected && canRestore && (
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
                  if (restoreBlocked) return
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
                  setNotShown(undefined)
                  restore.mutate()
                }}
              >
                Вернуть в черновик
              </Button>
            </div>
          )}
          {notShown && !outdated && (
            <InlineAlert tone="warning" live action={freshButton}>
              Версия {notShown.version} возвращена в черновик, но экран показывает прежние данные:
              загрузить её не удалось
            </InlineAlert>
          )}
          {conflict && !outdated && (
            <InlineAlert tone="danger" action={freshButton}>
              {draftChangedNotice(conflict).notice.text}
            </InlineAlert>
          )}
          {restore.error && !conflict && (
            <InlineAlert tone="danger">
              Не удалось вернуть версию: {messageOf(restore.error)}
            </InlineAlert>
          )}
          {notice && (
            <InlineAlert tone="success" live>
              {notice}
            </InlineAlert>
          )}
        </section>
      )}
    </div>
  )
}
