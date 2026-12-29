import { useBlocker } from '@tanstack/react-router'
import { useEffect, useRef } from 'react'
import { useConfirm } from '../ui/Confirm'

/** Экраны с несохранёнными правками: каждый спрашивает сам, true — можно уходить */
const questions = new Set<() => Promise<boolean>>()

type LeaveGuard = {
  unsaved: boolean
  description: string
  /** Спрашивать ли о закрытии вкладки. Редактор страницы делает это сам */
  beforeUnload?: boolean
}

/** Вопрос перед уходом с экрана, на котором есть несохранённые правки */
export function useLeaveGuard({ unsaved, description, beforeUnload = true }: LeaveGuard) {
  const confirm = useConfirm()
  const ask = () =>
    confirm({
      title: 'Уйти без сохранения?',
      description,
      confirmLabel: 'Уйти без сохранения',
      cancelLabel: 'Остаться',
    })
  const latest = useRef(ask)
  latest.current = ask
  useBlocker({
    shouldBlockFn: async () => !(await ask()),
    disabled: !unsaved,
    enableBeforeUnload: beforeUnload && unsaved,
  })
  useEffect(() => {
    if (!unsaved) return
    const question = () => latest.current()
    questions.add(question)
    return () => {
      questions.delete(question)
    }
  }, [unsaved])
}

/**
 * Тот же вопрос до действия, после которого остаться уже нельзя: выход из админки завершает сессию
 * раньше, чем сменится адрес, и сохранить правки было бы нечем
 */
export async function confirmLeaving() {
  for (const question of questions) if (!(await question())) return false
  return true
}
