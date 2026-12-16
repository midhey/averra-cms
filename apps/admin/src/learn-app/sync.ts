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
      const state = await learnAccount.state()
      if (studentStore.getSnapshot().studentId !== studentId) return undefined
      // Гость: сессии кабинета нет — то же, что 401, только без ошибки в консоли
      if (state.profile === null) {
        if (studentId) studentStore.close(studentId)
        return undefined
      }
      const { profile, snapshot } = state
      if (profile.id !== studentId) {
        studentId = profile.id
        studentStore.open(studentId)
      }
      studentStore.receive(studentId, snapshot)
      // Первый вход может добавить гостевые изменения после получения серверного снимка.
      if (!studentStore.next(studentId)) return profile
    }
  } catch (error) {
    if (error instanceof LearnRequestError && error.status === 401) {
      if (studentId) studentStore.close(studentId)
      return undefined
    }
    throw error
  }
}

let inFlight: ReturnType<typeof sync> | undefined

export function syncStudent() {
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

export function useLearnSync(enabled: boolean) {
  const [profile, setProfile] = useState<LearnStudentProfile>()
  const [status, setStatus] = useState<'ready' | 'offline' | 'incompatible'>('ready')
  useEffect(() => {
    if (!enabled) return
    let disposed = false
    let timer: number | undefined
    const run = () => {
      window.clearTimeout(timer)
      if (!navigator.onLine) return
      void syncStudent().then(
        (value) => {
          if (!disposed) {
            setProfile(value)
            setStatus('ready')
          }
        },
        (error: unknown) => {
          if (!disposed) setStatus(error instanceof LearnVersionError ? 'incompatible' : 'offline')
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
        window.clearTimeout(timer)
        timer = window.setTimeout(run, 400)
      }
      last = current
    })
    const reconnect = () => {
      if (studentStore.getSnapshot().studentId) run()
    }
    const offline = () => setStatus('offline')
    const interval = window.setInterval(reconnect, 20_000)
    window.addEventListener('online', reconnect)
    window.addEventListener('offline', offline)
    window.addEventListener('focus', reconnect)
    run()
    return () => {
      disposed = true
      unsubscribe()
      window.clearTimeout(timer)
      window.clearInterval(interval)
      window.removeEventListener('online', reconnect)
      window.removeEventListener('offline', offline)
      window.removeEventListener('focus', reconnect)
    }
  }, [enabled])
  return { profile, unavailable: status !== 'ready', incompatible: status === 'incompatible' }
}
