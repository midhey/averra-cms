import { Button } from '../ui/Button'
import styles from './Editor.module.scss'

type ConflictActionsProps = {
  /** changed — черновик поменяли в другом месте, deleted — страницу удалили */
  stale: 'changed' | 'deleted'
  /** Идёт другое действие: кнопки не срабатывают */
  busy: boolean
  loadingFresh: boolean
  onLoadFresh: () => void
  onOverwrite: () => void
  onSaveAsNew: () => void
}

/**
 * Выходы из конфликта версий в редакторе страниц: загрузить свежую версию, сохранить свои правки
 * поверх или как новую страницу. Для удалённой страницы — только новая страница: загружать нечего
 */
export function ConflictActions({
  stale,
  busy,
  loadingFresh,
  onLoadFresh,
  onOverwrite,
  onSaveAsNew,
}: ConflictActionsProps) {
  return (
    <div className={styles.alertAction}>
      {stale === 'changed' && (
        <>
          <Button
            size="small"
            loading={loadingFresh}
            disabled={busy && !loadingFresh}
            onClick={onLoadFresh}
          >
            Загрузить свежую версию
          </Button>
          <Button size="small" disabled={busy} onClick={onOverwrite}>
            Сохранить мои правки поверх
          </Button>
        </>
      )}
      <Button size="small" disabled={busy} onClick={onSaveAsNew}>
        Сохранить как новую страницу
      </Button>
    </div>
  )
}
