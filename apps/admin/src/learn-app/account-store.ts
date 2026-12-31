import {
  applyLearnBatch,
  draftVersion,
  initialLearnState,
  type LearnAttempt,
  LearnSyncBatch,
  LearnSyncSnapshot,
  Uuid,
} from '@averra/schema'
import { z } from 'zod'
import { StudentState } from './state-schema'
import {
  anonymousBatches,
  batchRecords,
  emptySnapshot,
  hasProgress,
  learnBatches,
} from './sync-batches'

type LocalStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>
type AnonymousStore = {
  getSnapshot(): { state: StudentState; volatile: boolean }
  update(change: (state: StudentState) => StudentState): void
}
const FileCounters = StudentState.pick({ xp: true, activity: true })
const QueueEntry = z.array(LearnSyncBatch)
const Unsaved = z.int().nonnegative()
const localSession = 'averra-learn:session'
/**
 * Гостевой прогресс загружен из файла (резервной копии или выгрузки аккаунта). Такой прогресс —
 * снимок, а не новая работа: при объединении с аккаунтом опыт и активность по дням сводятся
 * максимумом, иначе тот же файл, объединённый на втором устройстве, удваивал бы их
 */
export const guestImportedKey = 'averra-learn:v1:imported'
/** Отклонённых сервером пакетов храним не больше стольких — для разбора, а не для повтора */
const rejectedLimit = 20
export const accountPrefix = 'averra-learn:account:'
export const isAccountKey = (key: string | null) =>
  key === null || key === localSession || key.startsWith(accountPrefix)

export function createAccountStore(storage: () => LocalStorage, anonymous: AnonymousStore) {
  const listeners = new Set<() => void>()
  const volatile = new Map<string, string | null>()
  const sessionKey = (id: string) => `${accountPrefix}${id}:`
  const remoteKey = (id: string) => `${sessionKey(id)}state`
  const queuePrefix = (id: string) => `${sessionKey(id)}queue:`
  /**
   * Ответ на вопрос о переносе привязан к содержимому гостевого прогресса: об этом же прогрессе не
   * спрашиваем снова, а о набранном позже (сессия истекла, ученик занимался гостем) — спрашиваем.
   * Отпечаток считаем один раз на состояние: чтение снимка идёт на каждое изменение.
   * Ответ лежит в очереди вместе с пакетами переноса, на своём месте по времени: счётчики файла
   * сводятся по большему значению, и опыт, набранный после переноса, должен уйти после них
   */
  let guestVersion: { state: StudentState; value: string } | undefined
  const migrationMark = () => {
    const { state } = anonymous.getSnapshot()
    if (guestVersion?.state !== state) guestVersion = { state, value: draftVersion(state) }
    return `anonymous:${guestVersion.value}`
  }
  const migrationKey = (id: string) => {
    const mark = migrationMark()
    return keys(queuePrefix(id)).find((key) => key.endsWith(mark))
  }
  // Вне префикса очереди: эти ключи не отправляются и не считаются в pending
  const unsavedKey = (id: string) => `${sessionKey(id)}unsaved`
  const rejectedKey = (id: string) => `${sessionKey(id)}rejected`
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
      /** Сколько записей сервер не сохранил: ученику об этом коротко сообщает кабинет */
      unsaved: id ? (read(unsavedKey(id), Unsaved) ?? 0) : 0,
      importPrompt: Boolean(
        id &&
          remote &&
          (hasProgress(guest.state) || guest.state.name) &&
          hasProgress(remote.state) &&
          migrationKey(id) === undefined,
      ),
      volatile: id ? volatile.size > 0 : guest.volatile,
    }
  }

  function clearGuest() {
    anonymous.update(initialLearnState)
    put(guestImportedKey, null)
  }

  // Вкладку закрыли, когда пакеты переноса уже записаны, а гостевой прогресс ещё не очищен.
  // Доводим до конца: иначе следующий перенос прибавил бы тот же опыт второй раз
  const opened = local()
  if (opened.id) {
    const moved = migrationKey(opened.id)
    if (opened.pending.some(({ key }) => key === moved)) clearGuest()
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
    if (!id || !remote) return
    const guest = anonymous.getSnapshot().state
    if (!hasProgress(guest) && !guest.name) return
    if (migrationKey(id)) return
    const fromFile = get(guestImportedKey) !== null
    const stamp = now()
    const answered = `${queuePrefix(id)}${stamp}:${migrationMark()}`
    // У старой отметки «1» нет исходных счётчиков, весь гостевой прогресс считаем снимком.
    const counters = fromFile ? read(guestImportedKey, FileCounters) : undefined
    const base = counters ? { ...guest, ...counters } : guest
    const batches = confirmed ? anonymousBatches(base, remote, stamp, fromFile) : []
    if (confirmed && counters)
      batches.push(
        ...learnBatches(base, guest, stamp).map((batch) => ({ ...batch, imported: true as const })),
      )
    const saved = put(answered, JSON.stringify(batches))
    // Отметка и пакеты сохраняются одной записью до очистки гостевого прогресса.
    if (confirmed && saved) clearGuest()
    // Ответы о прежнем содержимом больше не нужны. Пакеты, которые ещё не ушли, остаются
    for (const key of keys(queuePrefix(id)))
      if (key !== answered && get(key) === '[]') put(key, null)
    refresh()
  }

  function addUnsaved(id: string, records: number) {
    if (records > 0)
      put(unsavedKey(id), JSON.stringify((read(unsavedKey(id), Unsaved) ?? 0) + records))
  }

  /**
   * Убирает пакет из очереди. Отметку о переносе того прогресса, который ещё лежит у гостя (его не
   * удалось очистить), оставляет пустым списком
   */
  function dequeue(id: string, key: string, batch: LearnSyncBatch) {
    const entry = read(key, QueueEntry) ?? []
    if (!entry.some((item) => item.id === batch.id)) return false
    const remaining = entry.filter((item) => item.id !== batch.id)
    put(key, remaining.length || key === migrationKey(id) ? JSON.stringify(remaining) : null)
    return true
  }

  /** Слишком большой пакет заменяем частями на его месте в очереди, порядок сохраняется */
  function replace(id: string, key: string, batch: LearnSyncBatch, parts: LearnSyncBatch[]) {
    if (get(localSession) !== id) return
    const entry = read(key, QueueEntry) ?? []
    const index = entry.findIndex((item) => item.id === batch.id)
    if (index < 0) return
    entry.splice(index, 1, ...parts)
    put(key, entry.length || key === migrationKey(id) ? JSON.stringify(entry) : null)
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
    /** skipped — сколько записей пакета сервер пропустил: их сверит полный снимок */
    acknowledge(id: string, key: string, batch: LearnSyncBatch, skipped = 0) {
      if (get(localSession) !== id) return
      const entry = read(key, QueueEntry) ?? []
      if (!entry.some((item) => item.id === batch.id)) return
      writeRemote(id, applyLearnBatch(readRemote(id) ?? emptySnapshot(), batch))
      dequeue(id, key, batch)
      addUnsaved(id, skipped)
      refresh()
    },
    /**
     * Сервер отклоняет пакет устойчиво: убираем его из очереди, чтобы остальной прогресс уходил,
     * и считаем его записи несохранёнными. Сам пакет храним рядом — для разбора
     */
    reject(id: string, key: string, batch: LearnSyncBatch) {
      if (get(localSession) !== id || !dequeue(id, key, batch)) return
      const rejected = read(rejectedKey(id), QueueEntry) ?? []
      put(rejectedKey(id), JSON.stringify([...rejected, batch].slice(-rejectedLimit)))
      // Пакет только с опытом или целью — тоже потеря, хоть записей в нём и нет
      addUnsaved(id, Math.max(1, batchRecords([batch])))
      refresh()
    },
    /** Суммы можно переставлять друг с другом, но не с максимумом из файла. */
    defer(id: string, key: string, batch: LearnSyncBatch) {
      if (get(localSession) !== id) return
      const counters = (part: LearnSyncBatch) =>
        Boolean(part.stats?.xp || part.stats?.activity?.length)
      if (
        counters(batch) &&
        queued(id).some(
          ({ batch: other }) =>
            counters(other) && (other.imported === 'file') !== (batch.imported === 'file'),
        )
      )
        return false
      if (!dequeue(id, key, batch)) return
      put(`${queuePrefix(id)}${now()}:${batch.id}`, JSON.stringify([batch]))
      refresh()
      return true
    },
    dismissUnsaved(id: string) {
      put(unsavedKey(id), null)
      refresh()
    },
    /** Гость заменяет прогресс файлом: при объединении с аккаунтом файл считается снимком */
    importGuest(state: StudentState) {
      anonymous.update(() => state)
      put(guestImportedKey, JSON.stringify({ xp: state.xp, activity: state.activity }))
      refresh()
    },
    replace,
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
