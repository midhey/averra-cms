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

async function sync() {
  let studentId = studentStore.getSnapshot().studentId
  try {
    for (;;) {
      if (studentId) {
        const entry = studentStore.next(studentId)
        if (entry) {
          try {
            await learnAccount.sync(studentId, entry.batch)
          } catch (error) {
            // Пакет больше лимита сервера: делим его и отправляем частями.
            const parts =
              error instanceof LearnRequestError && error.status === 413
                ? splitBatch(entry.batch)
                : undefined
            if (!parts) throw error
            studentStore.replace(studentId, entry.key, entry.batch, parts)
            continue
          }
          studentStore.acknowledge(studentId, entry.key, entry.batch)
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

export function useLearnSync(enabled: boolean) {
  const [profile, setProfile] = useState<LearnStudentProfile>()
  const [status, setStatus] = useState<'ready' | 'offline' | 'incompatible'>('ready')
  useEffect(() => {
    if (!enabled) return
    let disposed = false
    let timer: number | undefined
    const run = (full = true) => {
      window.clearTimeout(timer)
      if (!navigator.onLine) return
      void syncStudent(full).then(
        (value) => {
          if (!disposed) {
            setProfile(value)
            setStatus('ready')
          }
        },
        (error: unknown) => {
          if (disposed) return
          const incompatible = error instanceof LearnVersionError
          setStatus(incompatible ? 'incompatible' : 'offline')
          if (!incompatible) {
            window.clearTimeout(timer)
            timer = window.setTimeout(() => run(full), retryAfterFailure)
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
  return { profile, unavailable: status !== 'ready', incompatible: status === 'incompatible' }
}
