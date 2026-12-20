import { Button } from '../ui/Button'
import styles from './Editor.module.scss'

type ConflictActionsProps = {
  /**
   * changed — черновик поменяли в другом месте, deleted — страницу удалили, restore — черновик
   * поменяли, пока возвращали версию из истории: «поверх» и «как новую» сохранили бы не ту версию,
   * а прежнее содержимое экрана, поэтому только свежая версия
   */
  stale: 'changed' | 'deleted' | 'restore'
  /** Идёт другое действие: кнопки не срабатывают */
  busy: boolean
  loadingFresh: boolean
  onLoadFresh: () => void
  /** Без него кнопки «Сохранить мои правки поверх» нет (статья справочника) */
  onOverwrite?: (() => void) | undefined
  /** Без него кнопки «Сохранить как новую страницу» нет: экраны, где копии не бывает (Learn) */
  onSaveAsNew?: (() => void) | undefined
  /** Идёт «Сохранить мои правки поверх»: нажатая кнопка показывает загрузку */
  overwriting?: boolean
}

/**
 * Выходы из конфликта версий: загрузить свежую версию, сохранить свои правки поверх или как новую
 * страницу. Для удалённой страницы — только новая страница: загружать нечего. Экраны без копии
 * (статья справочника, банк теста) не передают onSaveAsNew
 */
export function ConflictActions({
  stale,
  busy,
  loadingFresh,
  onLoadFresh,
  onOverwrite,
  onSaveAsNew,
  overwriting = false,
}: ConflictActionsProps) {
  // Пока идёт действие — aria-disabled, а не disabled: нажатая кнопка остаётся в фокусе
  const unavailable = busy || undefined
  const unless = (action: () => void) => () => {
    if (!busy) action()
  }
  if (stale === 'restore') {
    return (
      <div className={styles.alertAction}>
        <Button
          size="small"
          loading={loadingFresh}
          aria-disabled={unavailable}
          onClick={unless(onLoadFresh)}
        >
          Загрузить свежую версию
        </Button>
      </div>
    )
  }
  return (
    <div className={styles.alertAction}>
      {stale === 'changed' && (
        <>
          <Button
            size="small"
            loading={loadingFresh}
            aria-disabled={unavailable}
            onClick={unless(onLoadFresh)}
          >
            Загрузить свежую версию
          </Button>
          {onOverwrite && (
            <Button
              size="small"
              loading={overwriting}
              aria-disabled={unavailable}
              onClick={unless(onOverwrite)}
            >
              Сохранить мои правки поверх
            </Button>
          )}
        </>
      )}
      {onSaveAsNew && (
        <Button size="small" aria-disabled={unavailable} onClick={unless(onSaveAsNew)}>
          Сохранить как новую страницу
        </Button>
      )}
    </div>
  )
}
