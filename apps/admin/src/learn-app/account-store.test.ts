import { applyLearnBatch, initialLearnState, type LearnSyncSnapshot } from '@averra/schema'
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

/** Гость прошёл ещё один урок: +10 опыта */
const nextLesson = (state: typeof guest) => ({
  ...state,
  xp: state.xp + 10,
  courses: {
    ...state.courses,
    german: {
      lessons: { next: { score: 1, completedAt } },
      certificates: {},
      placement: null,
    },
  },
})

it.each(['отправлен', 'ещё в очереди'])(
  'после истёкшей сессии предлагает перенести новый гостевой прогресс, прежний %s',
  (state) => {
    const { local, account } = fixture()
    account.open(id)
    account.receive(id, emptySnapshot('Анна'))
    const first = account.next(id)
    if (!first) throw new Error('Пакет переноса потерян')
    if (state === 'отправлен') account.acknowledge(id, first.key, first.batch)

    account.close(id)
    expect(local.getSnapshot().state).toEqual(initialLearnState())
    account.update((current) => nextLesson(current as typeof guest))
    account.open(id)
    account.receive(id, {
      ...emptySnapshot('Анна'),
      state: { ...guest, name: 'Анна' },
    })
    expect(account.getSnapshot()).toMatchObject({ importPrompt: true, state: { name: 'Анна' } })
    account.migrate(true)
    const batches = []
    for (let entry = account.next(id); entry; entry = account.next(id)) {
      batches.push(entry.batch)
      account.acknowledge(id, entry.key, entry.batch)
    }
    // Прежний пакет не потерян и не отправлен дважды
    expect(batches.filter((batch) => batch.id === first.batch.id)).toHaveLength(
      state === 'отправлен' ? 0 : 1,
    )
    expect(batches.flatMap(({ lessons = [] }) => lessons).map(({ lesson }) => lesson)).toContain(
      'next',
    )
    expect(account.getSnapshot()).toMatchObject({ importPrompt: false, pending: 0 })
    expect(local.getSnapshot().state).toEqual(initialLearnState())
  },
)

it('после отказа не переспрашивает о том же прогрессе, а о новом — спрашивает', () => {
  const { local, account, storage } = fixture()
  const current = { ...emptySnapshot(), state: { ...guest, xp: 8 } }
  account.open(id)
  account.receive(id, current)
  account.migrate(false)
  account.close(id)
  // Тот же прогресс после перезагрузки и нового входа
  const restarted = createAccountStore(storage, createStudentStore(storage))
  restarted.open(id)
  restarted.receive(id, current)
  expect(restarted.getSnapshot().importPrompt).toBe(false)
  restarted.close(id)
  local.update((state) => nextLesson(state as typeof guest))
  const again = createAccountStore(storage, createStudentStore(storage))
  again.open(id)
  again.receive(id, current)
  expect(again.getSnapshot().importPrompt).toBe(true)
})

it('заканчивает перенос, который прервался до очистки гостевого прогресса', () => {
  const { local, account, storage } = fixture()
  account.open(id)
  account.receive(id, emptySnapshot('Анна'))
  // Вкладку закрыли между записью пакетов и очисткой: гостевой прогресс остался в браузере
  local.update(() => guest)
  const guestStore = createStudentStore(storage)
  const restarted = createAccountStore(storage, guestStore)
  expect(guestStore.getSnapshot().state).toEqual(initialLearnState())
  expect(restarted.getSnapshot()).toMatchObject({ importPrompt: false, pending: 1 })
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

it('не разбирает снимок заново и не будит подписчиков, если ничего не изменилось', () => {
  const { account, storage } = fixture()
  account.open(id)
  const remote = emptySnapshot('Анна')
  remote.state = { ...remote.state, xp: 30, courses: guest.courses }
  account.receive(id, remote)
  const before = account.getSnapshot()
  let notified = 0
  account.subscribe(() => {
    notified += 1
  })
  account.refresh()
  expect(account.getSnapshot()).toBe(before)
  expect(notified).toBe(0)
  // Другая вкладка записала свежий снимок: строка в хранилище другая, снимок перечитывается
  const fresh = { ...remote, state: { ...remote.state, xp: 31 } }
  storage().setItem(`averra-learn:account:${id}:state`, JSON.stringify(fresh))
  account.refresh()
  expect(account.getSnapshot().state.xp).toBe(31)
  expect(notified).toBe(1)
})

it('файл прогресса при объединении — снимок: повторное объединение не растит опыт и активность', () => {
  const { local, account } = fixture()
  const file = { ...guest, xp: 500, activity: { [completedAt]: 300, '2026-01-13': 200 } }
  const remote: LearnSyncSnapshot = {
    ...emptySnapshot(),
    state: { ...file, activity: { [completedAt]: 300, '2026-01-13': 150 } },
  }
  for (let round = 0; round < 2; round++) {
    account.importGuest(file)
    account.open(id)
    account.receive(id, remote)
    expect(account.getSnapshot().importPrompt).toBe(true)
    account.migrate(true)
    // Опыт аккаунта уже не меньше файла; из активности уходит только то, на что файл больше
    expect(account.getSnapshot().state).toMatchObject({
      xp: 500,
      activity: { [completedAt]: 300, '2026-01-13': 200 },
    })
    expect(local.getSnapshot().state.xp).toBe(0)
    account.close(id, true)
  }
})

it('один файл с двух устройств, не видевших друг друга, прибавляется к аккаунту один раз', () => {
  const file = { ...guest, xp: 100, activity: { [completedAt]: 60, '2026-01-13': 40 } }
  let server: LearnSyncSnapshot = {
    ...emptySnapshot(),
    state: { ...guest, xp: 20, activity: { [completedAt]: 20 } },
  }
  // Оба устройства получили снимок аккаунта и подтвердили объединение до отправки пакетов
  const batches = [fixture(), fixture()].flatMap(({ account }) => {
    account.importGuest(file)
    account.open(id)
    account.receive(id, server)
    account.migrate(true)
    expect(account.getSnapshot().state).toMatchObject({ xp: 100, activity: file.activity })
    const entry = account.next(id)
    return entry ? [entry.batch] : []
  })
  expect(batches).toHaveLength(2)
  for (const batch of batches) server = applyLearnBatch(server, batch)
  expect(server.state).toMatchObject({ xp: 100, activity: file.activity })
  // Новая работа поверх перенесённого прибавляется как обычно
  const more = {
    id: another,
    stats: { xp: 10, activity: [[completedAt, 10]] as [string, number][] },
  }
  expect(applyLearnBatch(server, more).state).toMatchObject({
    xp: 110,
    activity: { [completedAt]: 70 },
  })
})

it('гостевые занятия после загрузки одного файла на двух устройствах добавляются отдельно', () => {
  const initial = {
    ...emptySnapshot(),
    state: { ...guest, xp: 130, activity: { [completedAt]: 90 } },
  }
  let server: LearnSyncSnapshot = initial
  for (const earned of [17, 11]) {
    const { account, storage, local } = fixture()
    account.importGuest({ ...guest, xp: 100, activity: { [completedAt]: 60 } })
    account.update((state) => ({
      ...state,
      xp: state.xp + earned,
      activity: { [completedAt]: 60 + earned },
    }))
    const fresh = createAccountStore(storage, local)
    fresh.open(id)
    fresh.receive(id, initial)
    fresh.migrate(true)
    expect(fresh.getSnapshot().state.xp).toBe(130 + earned)
    for (let entry = fresh.next(id); entry; entry = fresh.next(id)) {
      server = applyLearnBatch(server, entry.batch)
      fresh.acknowledge(id, entry.key, entry.batch)
    }
  }
  expect(server.state).toMatchObject({ xp: 158, activity: { [completedAt]: 118 } })
})

it('опыт, набранный после объединения с файлом, прибавляется к нему и при сбое отправки', () => {
  for (const failures of [0, 1, 2]) {
    const { local, account, storage } = fixture()
    let server: LearnSyncSnapshot = {
      ...emptySnapshot(),
      state: { ...guest, xp: 20, activity: { [completedAt]: 20 } },
    }
    account.importGuest({ ...guest, xp: 100, activity: { [completedAt]: 60 } })
    account.open(id)
    account.receive(id, server)
    account.migrate(true)
    // Связи ещё нет: урок пройден поверх перенесённого
    account.update((state) => ({ ...state, xp: state.xp + 17, activity: { [completedAt]: 77 } }))
    const total = { xp: 117, activity: { [completedAt]: 77 } }
    expect(account.getSnapshot().state).toMatchObject(total)
    for (let attempt = 0; attempt < failures; attempt++) {
      const first = account.next(id)
      if (first) account.defer(id, first.key, first.batch)
      expect(account.getSnapshot().state).toMatchObject(total)
    }
    const restarted = createAccountStore(storage, local)
    expect(restarted.getSnapshot().state).toMatchObject(total)
    for (let entry = restarted.next(id); entry; entry = restarted.next(id)) {
      server = applyLearnBatch(server, entry.batch)
      restarted.acknowledge(id, entry.key, entry.batch)
    }
    expect(server.state).toMatchObject(total)
    expect(restarted.getSnapshot().state).toMatchObject(total)
  }
})

it('откладывает и отклоняет пакеты, считает пропущенные сервером записи', () => {
  const { account } = fixture()
  account.open(id)
  account.receive(id, emptySnapshot('Анна'))
  account.update((state) => ({ ...state, xp: state.xp + 5 }))
  const first = account.next(id)
  if (!first) throw new Error('Нет пакета')
  // Отложенный пакет уходит в конец очереди, ничего не теряется
  account.defer(id, first.key, first.batch)
  expect(account.getSnapshot().pending).toBe(2)
  expect(account.next(id)?.batch.id).not.toBe(first.batch.id)
  const second = account.next(id)
  if (!second) throw new Error('Нет пакета')
  account.acknowledge(id, second.key, second.batch, 2)
  expect(account.getSnapshot()).toMatchObject({ pending: 1, unsaved: 2 })
  const last = account.next(id)
  if (!last) throw new Error('Нет пакета')
  expect(last.batch.id).toBe(first.batch.id)
  account.reject(id, last.key, last.batch)
  expect(account.getSnapshot()).toMatchObject({ pending: 0, unsaved: 4 })
  // Отклонённый пакет не применяется к копии: опыт гостя из него не засчитан, засчитан новый
  expect(account.getSnapshot().state.xp).toBe(5)
  account.dismissUnsaved(id)
  expect(account.getSnapshot().unsaved).toBe(0)
})
