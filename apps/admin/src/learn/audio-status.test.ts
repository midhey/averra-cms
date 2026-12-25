import { expect, it } from 'vitest'
import type { AudioComputer } from './audio-api'
import { type AudioServer, audioReadiness, audioServerView } from './audio-status'

const computer = {
  id: 'pc',
  name: 'Озвучка: Домашний ПК',
  lastUsedAt: new Date().toISOString(),
} as AudioComputer
const server = { state: 'ready', problems: [], cpus: 1, memoryGb: 4 } as unknown as AudioServer
const status = {
  settings: { enabled: true, voice: 'af_heart', speed: 1 },
  engine: 'both',
  total: 1248,
  ready: 1236,
  queued: 12,
  failed: { total: 0, phrases: [] },
  workers: ['server', 'pc'],
  server,
} as const

it('готовность называет, кто записывает и сколько осталось', () => {
  const note = (over: object, computers = [computer]) =>
    audioReadiness({ ...status, ...over } as never, computers).note
  expect(audioReadiness(status as never, [computer]).title.replace(/\s/g, ' ')).toBe(
    'Готово 1 236 из 1 248 фраз',
  )
  expect(note({})).toBe('Записывают сервер и «Домашний ПК»')
  expect(note({ workers: ['server'], secondsLeft: 40 })).toBe(
    'Записывает сервер, осталось около минуты',
  )
  expect(note({ workers: ['pc'], secondsLeft: 300 })).toBe(
    'Записывает «Домашний ПК», осталось около 5 минут',
  )
  expect(note({ queued: 0 })).toBe('Все фразы записаны')
  // Ждать больше нечего: в очереди только фразы, которые не записались
  const failed = { total: 2, phrases: [] }
  expect(note({ workers: [], queued: 2, failed })).toBe('Есть фразы, которые не записались')
  expect(note({ workers: ['server'], queued: 3, failed })).toBe('Записывает сервер')
  expect(note({ workers: [], engine: 'computer' }, [])).toBe('Подключите компьютер')
  expect(note({ workers: [], engine: 'server', server: { ...server, state: 'down' } })).toBe(
    'Сервер сейчас не записывает',
  )
})

it('карточка сервера объясняет отказ словами', () => {
  const view = (over: object) => audioServerView({ ...server, ...over } as AudioServer, 12)
  expect(view({ state: 'unfit', memoryGb: 2, problems: ['memory'] }).text).toContain(
    'на сервере 2 ГБ',
  )
  expect(view({ state: 'unfit', problems: ['disk'] }).text).toContain('свободно 0 ГБ')
  expect(view({ state: 'unfit', problems: ['slow'], trialMs: 25_000 }).text).toContain('25 секунд')
  expect(view({ state: 'down' }).text).toBe('Озвучка на сервере не отвечает. В очереди 12 фраз.')
  expect(view({ trialMs: 2100 }).text).toBe(
    '1 ядро, 4 ГБ памяти. Пробная фраза заняла 2,1 секунды.',
  )
})
