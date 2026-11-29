import { useSyncExternalStore } from 'react'
import { createAccountStore, isAccountKey } from './account-store'
import { initialState, StudentState } from './state-schema'

export const storageKey = 'averra-learn:v1'

export function createStudentStore(storage: () => Pick<Storage, 'getItem' | 'setItem'>) {
  const listeners = new Set<() => void>()

  function load() {
    try {
      const raw = storage().getItem(storageKey)
      return {
        state: raw === null ? initialState() : StudentState.parse(JSON.parse(raw)),
        volatile: false,
      }
    } catch {
      return { state: initialState(), volatile: true }
    }
  }

  let snapshot = load()
  function notify() {
    for (const listener of listeners) listener()
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    refresh() {
      // После ошибки записи оставляем прогресс этой вкладки до следующей удачной записи.
      if (snapshot.volatile) return
      snapshot = load()
      notify()
    },
    update(change: (state: StudentState) => StudentState) {
      const saved = snapshot.volatile ? snapshot : load()
      const current = saved.volatile ? snapshot.state : saved.state
      const state = change(current)
      try {
        storage().setItem(storageKey, JSON.stringify(state))
        snapshot = { state, volatile: false }
      } catch {
        snapshot = { state, volatile: true }
      }
      notify()
    },
  }
}

const anonymous = createStudentStore(() => window.localStorage)
export const studentStore = createAccountStore(() => window.localStorage, anonymous)
anonymous.subscribe(studentStore.refresh)
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key === storageKey || event.key === null) anonymous.refresh()
    if (isAccountKey(event.key)) studentStore.refresh()
  })
}

export const useStudent = () =>
  useSyncExternalStore(studentStore.subscribe, studentStore.getSnapshot)
