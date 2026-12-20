import { useState } from 'react'

/** Итог копирования: текст для строки состояния и удалось ли */
export type CopyState = { ok: boolean; text: string }

/** Отказ браузера (не https, нет разрешения): текст уже выделен, осталось сочетание клавиш */
export const copySelectedText =
  'Браузер не дал скопировать: текст выделен, нажмите Ctrl+C (на Mac — ⌘C)'
/** Отказ, когда выделить нечего */
export const copyManualText = 'Браузер не дал скопировать: выделите текст и скопируйте его вручную'

/**
 * Выделить текст источника, чтобы его осталось скопировать сочетанием клавиш: поле — целиком
 * (select), остальное (pre, code) — содержимым. true — выделено
 */
export function selectSource(source: HTMLElement | null | undefined): boolean {
  if (!source) return false
  if (source instanceof HTMLInputElement || source instanceof HTMLTextAreaElement) {
    source.focus()
    source.select()
    return true
  }
  const selection = window.getSelection()
  if (!selection) return false
  selection.selectAllChildren(source)
  return true
}

/**
 * Копирование в буфер обмена с одним запасным путём на всю админку: браузер отказал — текст
 * источника выделяется и строка состояния подсказывает сочетание клавиш. Раньше каждый экран
 * делал своё: где-то выделял поле, где-то просил скопировать вручную, ничего не выделив
 */
export function useCopy() {
  const [state, setState] = useState<CopyState>()
  async function copy(
    text: string,
    { copied, source }: { copied: string; source?: HTMLElement | null | undefined },
  ): Promise<boolean> {
    try {
      // Без https буфера нет вовсе (navigator.clipboard undefined): это тот же отказ
      await navigator.clipboard.writeText(text)
      setState({ ok: true, text: copied })
      return true
    } catch {
      setState({ ok: false, text: selectSource(source) ? copySelectedText : copyManualText })
      return false
    }
  }
  return { state, copy, reset: () => setState(undefined) }
}
