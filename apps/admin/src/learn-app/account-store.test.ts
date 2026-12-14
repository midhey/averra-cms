import { initialLearnState, type LearnSyncSnapshot } from '@averra/schema'
import { expect, it } from 'vitest'
import { createAccountStore } from './account-store'
import { createStudentStore } from './student-store'
import { emptySnapshot } from './sync-batches'

const id = '8c14a850-081b-4537-9e1c-c4c976bf0308'
const another = '25d54d54-bf8d-425a-b096-7b02f3c4aef6'
const completedAt = '2026-01-12'
const guest = {
  ...initialLearnState(),
  xp: 12,
  activity: { [completedAt]: 12 },
  courses: {
    english: { lessons: { open: { score: 0.8, completedAt } }, certificates: {}, placement: null },
  },
}

function fixture() {
  const data = new Map<string, string>()
  const storage = () => ({
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value)
    },
    removeItem: (key: string) => {
      data.delete(key)
    },
    key: (index: number) => [...data.keys()][index] ?? null,
    length: data.size,
  })
  const local = createStudentStore(storage)
  local.update(() => guest)
  return { local, account: createAccountStore(storage, local), storage }
}

it('переносит гостевой прогресс в новый аккаунт и переживает перезагрузку до синхронизации', () => {
  const { local, account, storage } = fixture()
  account.open(id)
  account.receive(id, emptySnapshot('Анна'))
  expect(account.getSnapshot()).toMatchObject({
    importPrompt: false,
    pending: 1,
    state: { xp: 12, name: 'Анна' },
  })
  expect(local.getSnapshot().state).toEqual(initialLearnState())
  const restarted = createAccountStore(storage, local)
  const entry = restarted.next(id)
  expect(entry).toEqual(account.next(id))
  if (!entry) throw new Error('Пакет переноса потерян')
  restarted.acknowledge(id, entry.key, entry.batch)
  restarted.acknowledge(id, entry.key, entry.batch)
  expect(restarted.getSnapshot()).toMatchObject({
    pending: 0,
    state: { xp: 12, courses: guest.courses },
  })
  restarted.open(another)
  expect(restarted.getSnapshot()).toMatchObject({ pending: 0, state: { xp: 0, courses: {} } })
})

it('запрашивает подтверждение до объединения и сохраняет лучший результат', () => {
  const { local, account } = fixture()
  const current: LearnSyncSnapshot = {
    ...emptySnapshot(),
    state: {
      ...guest,
      xp: 20,
      dailyGoal: 70,
      courses: {
        english: { ...guest.courses.english, lessons: { open: { completedAt, score: 1 } } },
      },
    },
    dailyGoalUpdatedAt: '2026-01-12T12:00:00.000Z',
  }
  account.open(id)
  account.receive(id, current)
  expect(account.getSnapshot()).toMatchObject({ importPrompt: true, pending: 0, state: { xp: 20 } })
  account.migrate(true)
  account.migrate(true)
  expect(account.getSnapshot()).toMatchObject({
    importPrompt: false,
    pending: 1,
    state: {
      xp: 32,
      dailyGoal: 70,
      courses: { english: { lessons: { open: { score: 1 } } } },
    },
  })
  expect(local.getSnapshot().state.xp).toBe(0)
})

it('по отказу оставляет гостевой прогресс на этом устройстве', () => {
  const { local, account } = fixture()
  const current = { ...emptySnapshot(), state: { ...guest, xp: 8 } }
  account.open(id)
  account.receive(id, current)
  account.migrate(false)
  expect(account.getSnapshot()).toMatchObject({ importPrompt: false, pending: 0, state: { xp: 8 } })
  expect(local.getSnapshot().state.xp).toBe(12)
  account.close(id, true)
  expect(account.getSnapshot()).toMatchObject({
    studentId: undefined,
    pending: 0,
    state: { xp: 12 },
  })
})

it('заменяет отклонённый пакет частями на его месте в очереди', () => {
  const { account } = fixture()
  account.open(id)
  account.receive(id, emptySnapshot('Анна'))
  const entry = account.next(id)
  if (!entry) throw new Error('Пакет переноса потерян')
  const parts = [
    { id: crypto.randomUUID(), stats: { xp: 12 } },
    { id: crypto.randomUUID(), courses: [] },
  ]
  account.replace(id, entry.key, entry.batch, parts)
  expect(account.getSnapshot().pending).toBe(2)
  expect(account.next(id)?.batch).toEqual(parts[0])
})
