import type { LearnStudentProfile } from '@averra/schema'
import { createContext, useContext, useEffect, useState } from 'react'
import { LearnRequestError, LearnVersionError, learnAccount } from './api'
import { studentStore } from './student-store'
import { splitBatch } from './sync-batches'

export const LearnProfile = createContext<{
  profile?: LearnStudentProfile | undefined
  loading: boolean
  unavailable?: boolean
}>({ loading: false })
export const useLearnProfileState = () => useContext(LearnProfile)
export const useLearnProfile = () => useLearnProfileState().profile
export const useProfileLoading = () => useLearnProfileState().loading

/** Последний полный снимок: профиль и метка ответа, чтобы перепроверить его без скачивания */
let known: { profile: LearnStudentProfile; etag?: string | undefined } | undefined
/** Полный снимок нужен при входе, старте, возврате сети и вкладки, а не после каждого ответа */
let snapshotWanted = true

/**
 * Сбои пакетов с ответом 500: сколько раз и сколько пакетов сервер принял к первому сбою. 500 бывает
 * и у лежащей базы, поэтому пакет уходит в отклонённые, только если после его первого сбоя сервер
 * принял другой пакет — тогда дело в самом пакете, а не в сервере
 */
const serverFailures = new Map<string, { count: number; accepted: number }>()
const failuresBeforeReject = 3
let accepted = 0

/** Ответы, которые при повторе того же пакета не изменятся: пакет не проходит проверку сервера */
const permanentStatuses = new Set([400, 413, 422])

async function sync() {
  let studentId = studentStore.getSnapshot().studentId
  try {
    for (;;) {
      if (studentId) {
        const entry = studentStore.next(studentId)
        if (entry) {
          let skipped = 0
          try {
            skipped = (await learnAccount.sync(studentId, entry.batch)).skipped ?? 0
          } catch (error) {
            if (!(error instanceof LearnRequestError)) throw error
            // Пакет больше лимита сервера: делим его и отправляем частями.
            const parts = error.status === 413 ? splitBatch(entry.batch) : undefined
            if (parts) {
              studentStore.replace(studentId, entry.key, entry.batch, parts)
              continue
            }
            // Прежний сервер не понимает максимум по файлу. Прибавка с каждого устройства
            // удвоила бы опыт, поэтому оставляем снимок в очереди до обновления сервера.
            if (
              error.status === 400 &&
              entry.batch.imported === 'file' &&
              error.singleValidationIssue &&
              error.field === 'batch.imported'
            )
              throw error
            if (permanentStatuses.has(error.status)) {
              // Повтор не поможет, а пакет в голове очереди держал бы весь остальной прогресс
              studentStore.reject(studentId, entry.key, entry.batch)
              continue
            }
            if (error.status === 500) {
              const failure = serverFailures.get(entry.batch.id) ?? { count: 0, accepted }
              failure.count += 1
              serverFailures.set(entry.batch.id, failure)
              if (failure.count < failuresBeforeReject) {
                studentStore.defer(studentId, entry.key, entry.batch)
                throw error
              }
              if (accepted === failure.accepted) {
                if (studentStore.defer(studentId, entry.key, entry.batch) !== false) throw error
                // Снимок и прибавку нельзя поменять местами. Пустой пакет проверяет тот же
                // путь записи без изменения прогресса. При общем сбое очередь остаётся целой.
                await learnAccount.sync(studentId, { id: crypto.randomUUID() })
              }
              serverFailures.delete(entry.batch.id)
              studentStore.reject(studentId, entry.key, entry.batch)
              continue
            }
            throw error
          }
          accepted += 1
          serverFailures.delete(entry.batch.id)
          studentStore.acknowledge(studentId, entry.key, entry.batch, skipped)
          // Снимок на сервере изменился, а метка known — от прежнего. Если сервер пропустил часть
          // пакета, снимок у него тот же, что до пакета, и с этой меткой он ответил бы 304 на
          // копию, в которой уже лежит пропущенная запись. Без метки сверка скачает снимок
          if (known) known = { profile: known.profile }
          // Пропущенное сервером убирает из локальной копии только полный снимок
          if (skipped) snapshotWanted = true
          if (studentStore.getSnapshot().studentId !== studentId) return undefined
          continue
        }
      }
      // Отправленные пакеты acknowledge уже применил к локальной копии снимка тем же
      // applyLearnBatch, что и сервер. Полный снимок (~155 КБ у живого словаря) после каждого
      // ответа в уроке только грузил сеть и разбор; расхождения сверит следующая полная сверка
      const current = known?.profile.id === studentId ? known : undefined
      if (current && !snapshotWanted) return current.profile
      snapshotWanted = false
      const etag = current && studentStore.getSnapshot().hasSnapshot ? current.etag : undefined
      const state = await learnAccount.state(etag)
      if (studentStore.getSnapshot().studentId !== studentId) return undefined
      // 304: снимок на сервере тот же, что лежит у кабинета, — не разбираем и не перезаписываем
      if (!state && current) {
        if (!studentStore.next(current.profile.id)) return current.profile
        continue
      }
      // Гость: сессии кабинета нет — то же, что 401, только без ошибки в консоли
      if (!state || state.profile === null) {
        known = undefined
        if (studentId) studentStore.close(studentId)
        return undefined
      }
      const { profile, snapshot } = state
      if (profile.id !== studentId) {
        studentId = profile.id
        studentStore.open(studentId)
      }
      known = { profile, etag: state.etag }
      studentStore.receive(studentId, snapshot)
      // Первый вход может добавить гостевые изменения после получения серверного снимка.
      if (!studentStore.next(studentId)) return profile
    }
  } catch (error) {
    if (error instanceof LearnRequestError && error.status === 401) {
      known = undefined
      if (studentId) studentStore.close(studentId)
      return undefined
    }
    throw error
  }
}

let inFlight: ReturnType<typeof sync> | undefined

/**
 * full — сверить полный снимок с сервером (по умолчанию). Без него только отправляется очередь:
 * так кабинет поступает после каждого ответа в уроке
 */
export function syncStudent(full = true) {
  // Просьба о полной сверке посреди отправки очереди не теряется: цикл прочтёт флаг перед концом
  if (full) snapshotWanted = true
  if (!inFlight) {
    // У вкладок одна cookie и очередь. Сервер дополнительно сверяет ID ученика в каждом пакете.
    inFlight = (
      navigator.locks ? navigator.locks.request('averra-learn-sync', sync) : sync()
    ).finally(() => {
      inFlight = undefined
    })
  }
  return inFlight
}

/** Фоновая сверка, пока вкладка видна: изменения с другого устройства и от администратора */
const backgroundSync = 5 * 60_000
/**
 * Повтор после сбоя: на мобильной сети navigator.onLine остаётся true и при 5xx или обрыве по
 * таймауту, и без повтора ответы ученика ждали бы фоновой сверки до пяти минут
 */
const retryAfterFailure = 20_000

/**
 * Пауза перед повтором: после каждого сбоя подряд вдвое дольше, но не дольше фоновой сверки.
 * Повтор каждые 20 с без конца нагружал бы сервер, который и так отвечает ошибкой
 */
export function retryDelay(failures: number, retryAfterSeconds = 0) {
  const backoff = Math.min(retryAfterFailure * 2 ** Math.max(0, failures - 1), backgroundSync)
  return Math.max(backoff, retryAfterSeconds * 1000)
}

export type LearnSyncStatus = 'ready' | 'offline' | 'server' | 'incompatible'

/** Ответ сервера с ошибкой — не обрыв связи: ученику об этом говорится другими словами */
export function syncFailureStatus(error: unknown): Exclude<LearnSyncStatus, 'ready'> {
  if (error instanceof LearnVersionError) return 'incompatible'
  return error instanceof LearnRequestError ? 'server' : 'offline'
}

export function useLearnSync(enabled: boolean) {
  const [profile, setProfile] = useState<LearnStudentProfile>()
  const [status, setStatus] = useState<LearnSyncStatus>('ready')
  useEffect(() => {
    if (!enabled) return
    let disposed = false
    let timer: number | undefined
    let failures = 0
    const run = (full = true) => {
      window.clearTimeout(timer)
      if (!navigator.onLine) return
      void syncStudent(full).then(
        (value) => {
          if (!disposed) {
            failures = 0
            setProfile(value)
            setStatus('ready')
          }
        },
        (error: unknown) => {
          if (disposed) return
          const next = syncFailureStatus(error)
          setStatus(next)
          if (next !== 'incompatible') {
            failures += 1
            const retryAfter = error instanceof LearnRequestError ? error.retryAfter : 0
            window.clearTimeout(timer)
            timer = window.setTimeout(() => run(full), retryDelay(failures, retryAfter))
          }
        },
      )
    }
    let last = studentStore.getSnapshot()
    const unsubscribe = studentStore.subscribe(() => {
      const current = studentStore.getSnapshot()
      if (current.studentId !== last.studentId) {
        setProfile(undefined)
        if (current.studentId) {
          window.clearTimeout(timer)
          timer = window.setTimeout(run, 400)
        }
      } else if (current.pending > last.pending) {
        // Новые ответы: только отправить очередь, полный снимок не нужен
        window.clearTimeout(timer)
        timer = window.setTimeout(() => run(false), 400)
      }
      last = current
    })
    const reconnect = () => {
      if (studentStore.getSnapshot().studentId && document.visibilityState === 'visible') run()
    }
    const offline = () => setStatus('offline')
    const interval = window.setInterval(reconnect, backgroundSync)
    window.addEventListener('online', reconnect)
    window.addEventListener('offline', offline)
    // Возврат во вкладку или в приложение на телефоне; focus срабатывал на каждый клик по окну
    document.addEventListener('visibilitychange', reconnect)
    run()
    return () => {
      disposed = true
      unsubscribe()
      window.clearTimeout(timer)
      window.clearInterval(interval)
      window.removeEventListener('online', reconnect)
      window.removeEventListener('offline', offline)
      document.removeEventListener('visibilitychange', reconnect)
    }
  }, [enabled])
  return {
    profile,
    unavailable: status !== 'ready',
    incompatible: status === 'incompatible',
    serverError: status === 'server',
  }
}

/**
 * Сервер пропустил часть записей (урок снят с публикации или закрыт, запись сверх пределов) или
 * не принял пакет. Ученик узнаёт об этом коротко, а не теряет работу молча
 */
export function unsavedNote(count: number) {
  const last = count % 10
  const teen = count % 100 >= 11 && count % 100 <= 14
  const word =
    last === 1 && !teen ? 'запись' : last >= 2 && last <= 4 && !teen ? 'записи' : 'записей'
  return `Часть изменений не сохранена на сервере: ${count} ${word}. Остальной прогресс синхронизирован.`
}
