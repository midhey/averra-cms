import { useSyncExternalStore } from 'react'

const storageKey = 'averra-admin-full-width'
const listeners = new Set<() => void>()
let temporaryWidth: boolean | undefined

function readFullWidth() {
  if (temporaryWidth !== undefined) return temporaryWidth
  try {
    return window.localStorage.getItem(storageKey) === 'true'
  } catch {
    return false
  }
}

function subscribe(listener: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === storageKey || event.key === null) listener()
  }
  listeners.add(listener)
  window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', onStorage)
  }
}

export function useFullScreenWidth() {
  return useSyncExternalStore(subscribe, readFullWidth)
}

export function toggleFullScreenWidth() {
  const fullWidth = !readFullWidth()
  try {
    window.localStorage.setItem(storageKey, String(fullWidth))
    temporaryWidth = undefined
  } catch {
    // Пока админка открыта, выбор действует и при заблокированном хранилище.
    temporaryWidth = fullWidth
  }
  for (const listener of listeners) listener()
}
