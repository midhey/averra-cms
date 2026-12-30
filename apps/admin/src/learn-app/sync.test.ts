// @vitest-environment happy-dom
import type { LearnSyncBatch } from '@averra/schema'
import { beforeEach, expect, it, vi } from 'vitest'
import { LearnRequestError, LearnVersionError, learnAccount } from './api'
import { studentStore } from './student-store'
import { retryDelay, syncFailureStatus, syncStudent, unsavedNote } from './sync'
import { emptySnapshot } from './sync-batches'

vi.mock('./api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./api')>()
  return { ...actual, learnAccount: { ...actual.learnAccount, sync: vi.fn(), state: vi.fn() } }
})

const profile = { id: '8c14a850-081b-4537-9e1c-c4c976bf0308', email: 'a@example.test', name: '' }
const sync = vi.mocked(learnAccount.sync)
const state = vi.mocked(learnAccount.state)

beforeEach(() => {
  window.localStorage.clear()
  sync.mockReset()
  state.mockReset()
  state.mockResolvedValue({ profile, snapshot: emptySnapshot(), etag: '"v1"' })
  studentStore.open(profile.id)
  studentStore.receive(profile.id, emptySnapshot())
})

/** Два пакета в очереди ученика: каждое изменение — свой пакет */
function queueTwo() {
  studentStore.update((current) => ({ ...current, xp: current.xp + 5 }))
  studentStore.update((current) => ({ ...current, xp: current.xp + 7 }))
  const first = studentStore.next(profile.id)
  if (!first) throw new Error('Очередь пуста')
  return first.batch
}

it('отклонённый проверкой пакет не держит очередь', async () => {
  const bad = queueTwo()
  sync.mockImplementation(async (_id: string, batch: LearnSyncBatch) => {
    if (batch.id === bad.id) throw new LearnRequestError(400)
    return { ok: true }
  })
  await expect(syncStudent()).resolves.toMatchObject({ id: profile.id })
  expect(studentStore.getSnapshot()).toMatchObject({ pending: 0, unsaved: 1 })
  expect(sync).toHaveBeenCalledTimes(2)
})

it('сервер откатили на версию без переноса файла: перенос уходит прибавкой и не теряется', async () => {
  const account = emptySnapshot()
  account.state.xp = 20
  state.mockResolvedValue({ profile, snapshot: account, etag: '"v1"' })
  studentStore.close(profile.id)
  studentStore.importGuest({ ...emptySnapshot().state, xp: 100 })
  studentStore.open(profile.id)
  studentStore.receive(profile.id, account)
  studentStore.migrate(true)
  studentStore.update((current) => ({ ...current, xp: current.xp + 17 }))
  const accepted: LearnSyncBatch[] = []
  sync.mockImplementation(async (_id: string, batch: LearnSyncBatch) => {
    // Схема 0.21: imported — только true
    if (batch.imported === 'file') throw new LearnRequestError(400)
    accepted.push(batch)
    return { ok: true }
  })
  await syncStudent(false)
  expect(accepted.map((batch) => [batch.imported, batch.stats?.xp])).toEqual([
    [true, 80],
    [undefined, 17],
  ])
  expect(studentStore.getSnapshot()).toMatchObject({ pending: 0, unsaved: 0, state: { xp: 117 } })
})

it('пакет с устойчивой 500 уходит в конец очереди и отклоняется, когда другие проходят', async () => {
  const bad = queueTwo()
  sync.mockImplementation(async (_id: string, batch: LearnSyncBatch) => {
    if (batch.id === bad.id) throw new LearnRequestError(500)
    return { ok: true }
  })
  // Первый сбой: пакет отложен, второй пакет пройдёт на следующей попытке
  await expect(syncStudent()).rejects.toBeInstanceOf(LearnRequestError)
  expect(studentStore.getSnapshot().pending).toBe(2)
  await expect(syncStudent()).rejects.toBeInstanceOf(LearnRequestError)
  expect(studentStore.getSnapshot().pending).toBe(1)
  await expect(syncStudent()).resolves.toMatchObject({ id: profile.id })
  expect(studentStore.getSnapshot()).toMatchObject({ pending: 0, unsaved: 1 })
})

it('сервер пропустил записи: кабинет запоминает число и скачивает снимок без старой метки', async () => {
  // Сверка без очереди запоминает метку снимка "v1"
  await syncStudent()
  studentStore.update((current) => ({ ...current, xp: current.xp + 5 }))
  sync.mockResolvedValue({ ok: true, skipped: 2 })
  await syncStudent()
  expect(studentStore.getSnapshot().unsaved).toBe(2)
  expect(state).toHaveBeenLastCalledWith(undefined)
})

it('повторяет с нарастающей паузой и отличает ответ сервера от обрыва связи', () => {
  expect(retryDelay(1)).toBe(20_000)
  expect(retryDelay(2)).toBe(40_000)
  expect(retryDelay(10)).toBe(5 * 60_000)
  expect(retryDelay(1, 90)).toBe(90_000)
  expect(syncFailureStatus(new TypeError('Failed to fetch'))).toBe('offline')
  expect(syncFailureStatus(new LearnRequestError(500))).toBe('server')
  expect(syncFailureStatus(new LearnVersionError())).toBe('incompatible')
  expect(unsavedNote(1)).toContain('1 запись.')
  expect(unsavedNote(3)).toContain('3 записи.')
  expect(unsavedNote(12)).toContain('12 записей.')
})
