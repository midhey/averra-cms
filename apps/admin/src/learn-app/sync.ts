import { LearnStudentProfile, LearnSyncSnapshot } from '@averra/schema'
import { createContext, useContext, useEffect, useState } from 'react'
import { LearnRequestError, learnAccount } from './api'
import { studentStore } from './student-store'

export const LearnProfile = createContext<LearnStudentProfile | undefined>(undefined)
export const useLearnProfile = () => useContext(LearnProfile)

async function sync() {
  let studentId = studentStore.getSnapshot().studentId
  try {
    for (;;) {
      if (studentId) {
        const entry = studentStore.next(studentId)
        if (entry) {
          await learnAccount.sync(studentId, entry.batch)
          studentStore.acknowledge(studentId, entry.key, entry.batch)
          if (studentStore.getSnapshot().studentId !== studentId) return undefined
          continue
        }
      }
      const result = await learnAccount.state()
      if (studentStore.getSnapshot().studentId !== studentId) return undefined
      const profile = LearnStudentProfile.parse(result.profile)
      if (profile.id !== studentId) {
        studentId = profile.id
        studentStore.open(studentId)
      }
      studentStore.receive(studentId, LearnSyncSnapshot.parse(result.snapshot))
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
  const [unavailable, setUnavailable] = useState(false)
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
            setUnavailable(false)
          }
        },
        () => {
          if (!disposed) setUnavailable(true)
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
    const interval = window.setInterval(reconnect, 20_000)
    window.addEventListener('online', reconnect)
    window.addEventListener('focus', reconnect)
    run()
    return () => {
      disposed = true
      unsubscribe()
      window.clearTimeout(timer)
      window.clearInterval(interval)
      window.removeEventListener('online', reconnect)
      window.removeEventListener('focus', reconnect)
    }
  }, [enabled])
  return { profile, unavailable }
}
