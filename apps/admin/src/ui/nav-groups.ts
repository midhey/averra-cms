import { useSyncExternalStore } from 'react'

/**
 * Какие группы боковой панели свёрнуты — выбор человека в этом браузере. Храним свёрнутые, а не
 * раскрытые: новая группа (включили Learn, вышла новая версия) появляется раскрытой
 */
export const navGroupsStorageKey = 'averra-admin-closed-groups'
const listeners = new Set<() => void>()
let temporary: string | undefined

/** Строка, а не список: useSyncExternalStore сравнивает снимки по ссылке */
function read() {
  if (temporary !== undefined) return temporary
  try {
    return window.localStorage.getItem(navGroupsStorageKey) ?? ''
  } catch {
    return ''
  }
}

function closedGroups(raw: string): string[] {
  try {
    const value: unknown = JSON.parse(raw || '[]')
    return Array.isArray(value) ? value.filter((id) => typeof id === 'string') : []
  } catch {
    return []
  }
}

function subscribe(listener: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === navGroupsStorageKey || event.key === null) listener()
  }
  listeners.add(listener)
  window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', onStorage)
  }
}

export function useNavGroupOpen(id: string) {
  return !closedGroups(useSyncExternalStore(subscribe, read)).includes(id)
}

export function setNavGroupOpen(id: string, open: boolean) {
  const closed = closedGroups(read())
  if (closed.includes(id) !== open) return
  const next = JSON.stringify(open ? closed.filter((other) => other !== id) : [...closed, id])
  try {
    window.localStorage.setItem(navGroupsStorageKey, next)
    temporary = undefined
  } catch {
    // Пока админка открыта, выбор действует и при заблокированном хранилище
    temporary = next
  }
  for (const listener of listeners) listener()
}
