import {
  applyLearnBatch,
  initialLearnState,
  type LearnAttempt,
  LearnSyncBatch,
  LearnSyncSnapshot,
  Uuid,
} from '@averra/schema'
import { z } from 'zod'
import type { StudentState } from './state-schema'
import { anonymousBatches, emptySnapshot, hasProgress, learnBatches } from './sync-batches'

type LocalStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>
type AnonymousStore = {
  getSnapshot(): { state: StudentState; volatile: boolean }
  update(change: (state: StudentState) => StudentState): void
}
const QueueEntry = z.array(LearnSyncBatch)
const localSession = 'averra-learn:session'
export const accountPrefix = 'averra-learn:account:'
export const isAccountKey = (key: string | null) =>
  key === null || key === localSession || key.startsWith(accountPrefix)

export function createAccountStore(storage: () => LocalStorage, anonymous: AnonymousStore) {
  const listeners = new Set<() => void>()
  const volatile = new Map<string, string | null>()
  const sessionKey = (id: string) => `${accountPrefix}${id}:`
  const remoteKey = (id: string) => `${sessionKey(id)}state`
  const queuePrefix = (id: string) => `${sessionKey(id)}queue:`
  const migrationKey = (id: string) => `${queuePrefix(id)}anonymous`
  let lastStamp = 0
  const now = () => {
    lastStamp = Math.max(lastStamp + 1, Date.now())
    return new Date(lastStamp).toISOString()
  }

  function get(key: string) {
    try {
      return volatile.has(key) ? (volatile.get(key) ?? null) : storage().getItem(key)
    } catch {
      return null
    }
  }

  function put(key: string, value: string | null) {
    try {
      if (value === null) storage().removeItem(key)
      else storage().setItem(key, value)
      volatile.delete(key)
      return true
    } catch {
      volatile.set(key, value)
      return false
    }
  }

  function keys(prefix: string) {
    const found = new Set([...volatile.keys()].filter((key) => key.startsWith(prefix)))
    try {
      const source = storage()
      for (let i = 0; i < source.length; i++) {
        const key = source.key(i)
        if (key?.startsWith(prefix)) found.add(key)
      }
    } catch {}
    return [...found].sort()
  }

  function read<T>(key: string, schema: z.ZodType<T>) {
    try {
      return schema.parse(JSON.parse(get(key) ?? 'null'))
    } catch {
      return undefined
    }
  }

  // Разобранный снимок сервера держим в памяти: refresh() идёт на каждое изменение, а разбор zod
  // снимка с живым словарём (~155 КБ) на телефоне — десятки миллисекунд. Строку из хранилища
  // сравниваем с той, из которой разобран снимок: запись другой вкладки её меняет
  let remoteCache: { key: string; raw: string; value: LearnSyncSnapshot } | undefined

  function readRemote(id: string) {
    const key = remoteKey(id)
    const raw = get(key)
    if (raw === null) return undefined
    if (remoteCache?.key === key && remoteCache.raw === raw) return remoteCache.value
    try {
      const value = LearnSyncSnapshot.parse(JSON.parse(raw))
      remoteCache = { key, raw, value }
      return value
    } catch {
      return undefined
    }
  }

  function writeRemote(id: string, value: LearnSyncSnapshot) {
    const key = remoteKey(id)
    const raw = JSON.stringify(value)
    put(key, raw)
    remoteCache = { key, raw, value }
  }

  function queued(id: string) {
    return keys(queuePrefix(id)).flatMap((key) =>
      (read(key, QueueEntry) ?? []).map((batch) => ({ key, batch })),
    )
  }

  function local() {
    const id = Uuid().safeParse(get(localSession)).data
    const pending = id ? queued(id) : []
    const remote = id ? readRemote(id) : undefined
    const result = pending.reduce(
      (state, { batch }) => applyLearnBatch(state, batch),
      remote ?? emptySnapshot(),
    )
    return { id, pending, remote, state: result.state }
  }

  function load() {
    const { id, pending, remote, state } = local()
    const guest = anonymous.getSnapshot()
    return {
      state: id ? state : guest.state,
      studentId: id,
      hasSnapshot: remote !== undefined,
      pending: pending.length,
      importPrompt: Boolean(
        id &&
          remote &&
          get(migrationKey(id)) === null &&
          (hasProgress(guest.state) || guest.state.name) &&
          hasProgress(remote.state),
      ),
      volatile: id ? volatile.size > 0 : guest.volatile,
    }
  }

  let snapshot = load()
  function refresh() {
    const next = load()
    // Тот же снимок и та же очередь — прежний объект: подписчики useStudent (весь кабинет) не
    // перерисовываются ради записи, которая ничего не поменяла
    const same = (Object.keys(next) as (keyof typeof next)[]).every(
      (key) => next[key] === snapshot[key],
    )
    if (same) return
    snapshot = next
    for (const listener of listeners) listener()
  }

  function migrate(confirmed: boolean) {
    const { id, remote } = local()
    if (!id || !remote || get(migrationKey(id)) !== null) return
    const guest = anonymous.getSnapshot().state
    if (!hasProgress(guest) && !guest.name) return
    const batches = confirmed ? anonymousBatches(guest, remote, now()) : []
    const saved = put(migrationKey(id), JSON.stringify(batches))
    // Отметка и пакеты сохраняются одной записью до очистки гостевого прогресса.
    if (confirmed && saved) anonymous.update(initialLearnState)
    refresh()
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    refresh,
    open(id: string) {
      put(localSession, id)
      refresh()
    },
    close(id: string, purge = false) {
      if (get(localSession) === id) put(localSession, null)
      if (purge) for (const key of keys(sessionKey(id))) put(key, null)
      refresh()
    },
    migrate,
    next: (id: string) => queued(id)[0],
    receive(id: string, remote: LearnSyncSnapshot) {
      if (get(localSession) !== id) return
      writeRemote(id, remote)
      if (!hasProgress(remote.state)) migrate(true)
      refresh()
    },
    acknowledge(id: string, key: string, batch: LearnSyncBatch) {
      if (get(localSession) !== id) return
      const entry = read(key, QueueEntry) ?? []
      if (!entry.some((item) => item.id === batch.id)) return
      writeRemote(id, applyLearnBatch(readRemote(id) ?? emptySnapshot(), batch))
      const remaining = entry.filter((item) => item.id !== batch.id)
      put(key, remaining.length || key === migrationKey(id) ? JSON.stringify(remaining) : null)
      refresh()
    },
    // Слишком большой пакет заменяем частями на его месте в очереди, порядок сохраняется.
    replace(id: string, key: string, batch: LearnSyncBatch, parts: LearnSyncBatch[]) {
      if (get(localSession) !== id) return
      const entry = read(key, QueueEntry) ?? []
      const index = entry.findIndex((item) => item.id === batch.id)
      if (index < 0) return
      entry.splice(index, 1, ...parts)
      put(key, entry.length || key === migrationKey(id) ? JSON.stringify(entry) : null)
      refresh()
    },
    update(change: (state: StudentState) => StudentState, attempts: LearnAttempt[] = []) {
      const { id, state } = local()
      if (!id) return anonymous.update(change)
      const stamp = now()
      const batches = learnBatches(state, change(state), stamp, attempts)
      if (batches.length) {
        const key = `${queuePrefix(id)}${stamp}:${batches[0]?.id}`
        put(key, JSON.stringify(batches))
        refresh()
      }
    },
  }
}
