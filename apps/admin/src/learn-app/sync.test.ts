// @vitest-environment happy-dom
import { applyLearnBatch, type LearnSyncBatch } from '@averra/schema'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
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

afterEach(() => {
  vi.unstubAllGlobals()
})

async function rejectFile(...paths: string[]) {
  const { learnAccount } = await vi.importActual<typeof import('./api')>('./api')
  vi.stubGlobal('fetch', async () =>
    Response.json(
      {
        error: {
          code: 'validation',
          message: 'Данные не прошли проверку',
          issues: paths.map((path) => ({ path, message: 'Недопустимое значение' })),
        },
      },
      { status: 400 },
    ),
  )
  return learnAccount.sync
}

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

it('при откате API оба устройства сохраняют один файл до поддержки слияния по максимуму', async () => {
  let server = emptySnapshot()
  server.state.xp = 20
  const day = '2026-01-05'
  const initial = server
  const devices: Record<string, string>[] = []
  const oldSync = await rejectFile('batch.imported')
  let compatible = false
  sync.mockImplementation(async (_id: string, batch: LearnSyncBatch) => {
    if (!compatible && batch.imported === 'file') return oldSync(_id, batch)
    server = applyLearnBatch(server, batch)
    return { ok: true }
  })
  state.mockImplementation(async () => ({ profile, snapshot: server, etag: '"v1"' }))
  for (let i = 0; i < 2; i++) {
    localStorage.clear()
    studentStore.close(profile.id)
    studentStore.importGuest({ ...emptySnapshot().state, xp: 100, activity: { [day]: 80 } })
    studentStore.open(profile.id)
    studentStore.receive(profile.id, initial)
    studentStore.migrate(true)
    await expect(syncStudent()).rejects.toMatchObject({ status: 400 })
    devices.push(
      Object.fromEntries(
        Array.from({ length: localStorage.length }, (_, index) => {
          const key = localStorage.key(index) ?? ''
          return [key, localStorage.getItem(key) ?? '']
        }),
      ),
    )
  }
  expect(server.state.xp).toBe(20)
  compatible = true
  for (const device of devices) {
    localStorage.clear()
    for (const [key, value] of Object.entries(device)) localStorage.setItem(key, value)
    studentStore.refresh()
    expect(studentStore.getSnapshot().pending).toBe(1)
    await syncStudent()
    expect(studentStore.getSnapshot().pending).toBe(0)
  }
  expect(server.state).toMatchObject({ xp: 100, activity: { [day]: 80 } })
})

function enqueueFile() {
  studentStore.close(profile.id)
  studentStore.importGuest({ ...emptySnapshot().state, xp: 100 })
  studentStore.open(profile.id)
  studentStore.migrate(true)
  studentStore.update((current) => ({ ...current, xp: current.xp + 17 }))
}

it.each([['batch.stats.xp'], ['batch.imported', 'batch.stats.xp']])(
  'ошибка данных файла не мешает отправить последующий опыт (%s)',
  async (...paths) => {
    enqueueFile()
    const invalid = await rejectFile(...paths)
    sync.mockImplementation(async (_id, batch) => {
      if (batch.imported === 'file') return invalid(_id, batch)
      return { ok: true }
    })
    await syncStudent()
    expect(studentStore.getSnapshot()).toMatchObject({ pending: 0, unsaved: 1 })
    expect(sync.mock.calls.at(-1)?.[1].stats?.xp).toBe(17)
  },
)

it.each([false, true])(
  'сбой прибавки перед файлом не меняет порядок счётчиков (сбой всех запросов — %s)',
  async (outage) => {
    studentStore.update((current) => ({ ...current, xp: current.xp + 5 }))
    const first = studentStore.next(profile.id)?.batch.id
    enqueueFile()
    let server = emptySnapshot()
    sync.mockImplementation(async (_id, batch) => {
      if (outage || batch.id === first) throw new LearnRequestError(500)
      server = applyLearnBatch(server, batch)
      return { ok: true }
    })
    state.mockImplementation(async () => ({ profile, snapshot: server, etag: undefined }))
    for (let i = 0; i < 4 && studentStore.getSnapshot().pending; i++) {
      await syncStudent().catch((error) => expect(error).toMatchObject({ status: 500 }))
    }
    if (outage) {
      expect(studentStore.getSnapshot()).toMatchObject({
        pending: 3,
        unsaved: 0,
        state: { xp: 117 },
      })
      expect(studentStore.next(profile.id)?.batch.id).toBe(first)
    } else {
      expect(studentStore.getSnapshot()).toMatchObject({
        pending: 0,
        unsaved: 1,
        state: { xp: 117 },
      })
      expect(server.state.xp).toBe(117)
    }
  },
)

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
