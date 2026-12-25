import { stableJson } from '@averra/schema'
import { useState } from 'react'

/**
 * Правка настроек поверх того, что человек видел. Пока форму не трогали, в ней свежие настройки с
 * сервера. С первой правки base замирает: настройки перечитываются в фоне, и с версией свежих
 * сохранение молча затёрло бы чужое
 */
export function useSettingsDraft<Saved, Draft>(saved: Saved, draftOf: (saved: Saved) => Draft) {
  const [edited, setEdited] = useState<{ base: Saved; draft: Draft }>()
  const base = edited?.base ?? saved
  return {
    base,
    draft: edited?.draft ?? draftOf(saved),
    edit: (change: Partial<Draft>) =>
      setEdited((current) => ({
        base: current?.base ?? saved,
        draft: { ...(current?.draft ?? draftOf(saved)), ...change },
      })),
    /** Правок больше нет: форма снова показывает настройки с сервера */
    reset: () => setEdited(undefined),
    /** Сохранено sent. Набранное за время запроса остаётся правкой — уже поверх сохранённого */
    settle: (next: Saved, sent: Draft) =>
      setEdited((current) =>
        current && stableJson(current.draft) !== stableJson(sent)
          ? { base: next, draft: current.draft }
          : undefined,
      ),
  }
}
