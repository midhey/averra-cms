import { LearnCourse } from '@averra/schema'
import { eq } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest'
import { learnAudio, learnLessons } from '../../db/schema'
import { createTestApi, type TestApi } from '../../testing'
import { learnAudioRepo } from './audio-repo'
import { PhraseRejected, startLearnVoice, type VoiceHost } from './audio-server'
import { importLearnCourses } from './import'

// Генерация на сервере и общая очередь с компьютером: кому какая фраза досталась

const GIB = 1024 ** 3
const settings = { enabled: true, voice: 'af_heart', speed: 1 } as const
const texts = ['Good morning.', 'I am ready.', 'Where are you?', 'See you soon.']
const word = (text: string) => ({
  id: `block-${texts.indexOf(text)}`,
  type: 'examples' as const,
  props: { items: [[text, 'Перевод']] },
})

function mp3(frames = 30) {
  const data = new Uint8Array(frames * 104)
  for (let i = 0; i < frames; i++) data.set([0xff, 0xfb, 0x10, 0xc4], i * 104)
  return data
}

let api: TestApi
let audio: ReturnType<typeof learnAudioRepo>
let lessonId: string
const running: { stop: () => Promise<void> }[] = []

beforeAll(async () => {
  api = await createTestApi({ learnEnabled: true })
  audio = learnAudioRepo(api.db, api.storage)
  await importLearnCourses(api.db, api.demoSiteId, [
    LearnCourse.parse({
      slug: 'english',
      content: { title: 'Английский', description: '' },
      units: [
        {
          id: 'start',
          content: { title: 'Начало', description: '' },
          lessons: [{ id: 'one', content: { title: 'Урок', blocks: texts.slice(0, 3).map(word) } }],
        },
      ],
    }),
  ])
  const [lesson] = await api.db.select({ id: learnLessons.id }).from(learnLessons)
  if (!lesson) throw new Error('Урок не создан')
  lessonId = lesson.id
})
afterAll(async () => api?.close())
afterEach(async () => {
  await Promise.all(running.splice(0).map((voice) => voice.stop()))
  audio.release(api.demoSiteId, 'server')
  audio.release(api.demoSiteId, 'pc')
  await api.db.delete(learnAudio)
})

const facts = { cpus: 2, memoryBytes: 3.8 * GIB, freeDiskBytes: 18.4 * GIB }
function start(over: Partial<VoiceHost> = {}) {
  const speak = vi.fn<VoiceHost['speak']>(async () => mp3())
  const logs: string[] = []
  const voice = startLearnVoice({
    audio,
    host: { installed: true, facts: async () => facts, speak, ...over },
    log: (line) => logs.push(line),
    pollMs: 60_000,
    retryMs: 20,
  })
  running.push(voice)
  return { voice, speak, logs }
}
const ready = async () => (await audio.status(api.demoSiteId, false))?.ready
const save = (engine: 'server' | 'computer' | 'both') =>
  audio.saveSettings(api.demoSiteId, { ...settings, engine })

it('после проверки записывает все фразы сам и ничего не делает, когда выбран компьютер', async () => {
  await save('computer')
  const { voice, speak, logs } = start()
  await vi.waitFor(async () => expect((await voice.state()).state).toBe('ready'))
  // Две пробные фразы, уроки — нет
  expect(speak).toHaveBeenCalledTimes(2)
  expect(await ready()).toBe(0)

  await save('server')
  voice.wake()
  await vi.waitFor(async () => expect(await ready()).toBe(3))
  expect(speak.mock.calls.slice(2).map(([phrase]) => phrase.text)).toEqual(texts.slice(0, 3))
  expect(await api.db.select({ by: learnAudio.uploadedByToken }).from(learnAudio)).toEqual(
    Array(3).fill({ by: null }),
  )
  expect(await voice.state()).toMatchObject({ cpus: 2, memoryGb: 4, freeDiskGb: 18, problems: [] })
  // Тексты уроков в журнал не попадают
  expect(logs.join('\n')).not.toMatch(/ready|morning|Where/)
})

it('сервер не подходит или не установлен — фразы не записывает', async () => {
  await save('both')
  const weak = start({ facts: async () => ({ ...facts, memoryBytes: 1.9 * GIB }) })
  expect(await weak.voice.state()).toMatchObject({
    state: 'unfit',
    problems: ['memory'],
    memoryGb: 2,
  })
  const missing = start({ installed: false })
  expect(await missing.voice.state()).toMatchObject({ state: 'missing', installed: false })
  const full = start({
    installed: false,
    facts: async () => ({ ...facts, freeDiskBytes: GIB }),
  })
  expect(await full.voice.state()).toMatchObject({ state: 'unfit', problems: ['disk'] })
  // Занятое место после установки — уже не причина отказать
  const installed = start({ facts: async () => ({ ...facts, freeDiskBytes: GIB }) })
  await vi.waitFor(async () => expect((await installed.voice.state()).state).toBe('ready'))
  expect(weak.speak).not.toHaveBeenCalled()
  expect(missing.speak).not.toHaveBeenCalled()
})

it('отклонённая фраза не держит остальные, сбой контейнера — пауза и продолжение', async () => {
  // До подмены ответов сервер занять нечем: иначе он успел бы записать фразы сразу после проверки
  await save('computer')
  const { voice, speak } = start()
  await vi.waitFor(async () => expect((await voice.state()).state).toBe('ready'))
  let broken = true
  speak.mockImplementation(async ({ text }) => {
    if (text === texts[0]) throw new PhraseRejected()
    if (broken) throw new Error('connect ECONNREFUSED')
    return mp3()
  })
  await save('server')
  voice.wake()
  await vi.waitFor(async () => expect((await voice.state()).state).toBe('down'))
  // Пока сервер лежит, его фразы свободны
  await save('both')
  expect((await audio.queue(api.demoSiteId, 'pc', 25)).queued).toBeGreaterThan(0)
  audio.release(api.demoSiteId, 'pc')
  broken = false
  await vi.waitFor(async () => expect(await ready()).toBe(2))
  expect((await voice.state()).state).toBe('ready')
})

it('сервер и компьютер не получают одну фразу, а место генерации решает, кому работать', async () => {
  await save('both')
  const site = api.demoSiteId
  const server = await audio.queue(site, 'server', 1)
  const computer = await audio.queue(site, 'pc', 25)
  expect(server.items).toHaveLength(1)
  expect(computer).toMatchObject({ queued: 2, items: { length: 2 } })
  expect(computer.items.map(({ key }) => key)).not.toContain(server.items[0]?.key)
  expect((await audio.status(site, false))?.workers.sort()).toEqual(['pc', 'server'])

  audio.release(site, 'server')
  audio.release(site, 'pc')
  await save('server')
  expect((await audio.queue(site, 'pc', 25)).queued).toBe(0)
  await save('computer')
  expect((await audio.queue(site, 'server', 1)).queued).toBe(0)
})

it('ждущий запрос очереди отвечает сразу после новой работы', async () => {
  const started = performance.now()
  const waiting = audio.waitForWork(20_000)
  audio.wake()
  await waiting
  const stop = new AbortController()
  const aborted = audio.waitForWork(20_000, stop.signal)
  stop.abort()
  await aborted
  expect(performance.now() - started).toBeLessThan(5000)
})

it('карточка урока отличает записанное, очередь и ждущее публикации', async () => {
  await save('server')
  const lesson = () => audio.lesson(api.demoSiteId, lessonId)
  expect(await lesson()).toMatchObject({ total: 3, ready: 0, queued: 3, unpublished: 0 })
  const [row] = await api.db.select().from(learnLessons).where(eq(learnLessons.id, lessonId))
  if (!row) throw new Error('Урок не найден')
  await api.db
    .update(learnLessons)
    .set({ draft: { ...row.draft, blocks: texts.map(word) } as typeof row.draft })
    .where(eq(learnLessons.id, lessonId))
  const { voice } = start()
  voice.wake()
  await vi.waitFor(async () => expect(await ready()).toBe(3))
  expect(await lesson()).toMatchObject({ total: 4, ready: 3, queued: 0, unpublished: 1 })
  expect(await audio.lesson(await api.createSite(), lessonId)).toBeUndefined()
  await audio.saveSettings(api.demoSiteId, { ...settings, enabled: false })
  expect(await lesson()).toEqual({ enabled: false })
})

it('маршруты: место «Сервер» — только на готовом сервере, карточка урока — редактору', async () => {
  const path = `/api/sites/${api.demoSiteId}/learn/audio`
  const { headers } = await api.loginAs('owner')
  const editor = (await api.loginAs('editor')).headers
  const put = (body: object) =>
    api.app.request(`${path}/settings`, {
      method: 'PUT',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  await save('computer')
  const refused = await put({ ...settings, engine: 'server' })
  expect(refused.status).toBe(400)
  expect(await refused.text()).toContain('Сервер пока не может готовить голос')
  // Вкладка прежней версии места не присылает: оно не меняется
  expect(await (await put(settings)).json()).toEqual({ ...settings, engine: 'computer' })
  expect(await (await api.app.request(path, { headers })).json()).toMatchObject({ server: null })
  const card = await api.app.request(`${path}/lessons/${lessonId}`, { headers: editor })
  expect(card.status).toBe(200)
  expect(
    (await api.app.request(`${path}/server/check`, { method: 'POST', headers: editor })).status,
  ).toBe(403)
  expect((await api.app.request(`${path}/server/check`, { method: 'POST', headers })).status).toBe(
    409,
  )
})
