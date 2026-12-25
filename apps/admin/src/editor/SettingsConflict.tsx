import { useRef, useState } from 'react'
import { messageOf } from '../errors'
import { focusAfterRemoval } from '../ui/focus-after-removal'
import { InlineAlert } from '../ui/InlineAlert'
import { ConflictActions } from './ConflictActions'
import { isDraftChanged } from './use-draft-save'

type SettingsConflictProps<View> = {
  /** Ошибка сохранения: плашка есть, только если настройки поменяли в другом месте */
  error: unknown
  /** Идёт сохранение: кнопки не срабатывают */
  busy: boolean
  /** Настройки с сервера сейчас */
  load: () => Promise<View>
  /** Свежие настройки — в форму вместо правок */
  onFresh: (view: View) => void
  /** Сохранить правки формы от свежих настроек: поменяют ещё раз — снова конфликт */
  onOverwrite: (view: View) => void
}

/**
 * Конфликт настроек под формой: те же выходы, что у черновика страницы. Правки остаются в форме,
 * пока человек не выберет
 */
export function SettingsConflict<View>({
  error,
  busy,
  load,
  onFresh,
  onOverwrite,
}: SettingsConflictProps<View>) {
  const root = useRef<HTMLDivElement>(null)
  const [resolving, setResolving] = useState<'fresh' | 'overwrite'>()
  const [problem, setProblem] = useState<string>()
  // Пока настройки грузятся, в форме могут печатать: выход берёт её такой, какая она после загрузки
  const exits = useRef({ fresh: onFresh, overwrite: onOverwrite })
  exits.current = { fresh: onFresh, overwrite: onOverwrite }
  if (!isDraftChanged(error)) return null

  async function resolve(exit: 'fresh' | 'overwrite') {
    // Плашка уйдёт вместе с нажатой кнопкой: фокус — на «Сохранить», а где кнопка одна на весь
    // экран — на первое поле формы
    const form = root.current?.closest('form')
    setProblem(undefined)
    setResolving(exit)
    try {
      const view = await load()
      exits.current[exit](view)
      focusAfterRemoval([
        () =>
          form?.querySelector<HTMLElement>('[type="submit"]') ??
          form?.querySelector<HTMLElement>('input, select, textarea, button') ??
          null,
      ])
    } catch (failure) {
      setProblem(`Не удалось загрузить: ${messageOf(failure)}`)
    } finally {
      setResolving(undefined)
    }
  }

  return (
    <div ref={root}>
      <InlineAlert tone="danger" title={messageOf(error)}>
        <p>
          Загрузите свежую версию — правки этой формы пропадут — или сохраните свои поверх: тогда
          пропадут чужие.
        </p>
        {problem && <p>{problem}</p>}
        <ConflictActions
          stale="changed"
          busy={busy || resolving !== undefined}
          loadingFresh={resolving === 'fresh'}
          overwriting={resolving === 'overwrite'}
          onLoadFresh={() => void resolve('fresh')}
          onOverwrite={() => void resolve('overwrite')}
        />
      </InlineAlert>
    </div>
  )
}
