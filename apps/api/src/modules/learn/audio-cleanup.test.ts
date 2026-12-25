import { randomUUID } from 'node:crypto'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  type LearnAudioVoice,
  LearnCourse,
  type LearnLessonContent,
  LearnPlacementBank,
  learnAudioKeyInput,
  learnAudioLanguage,
  learnAudioPhraseId,
} from '@averra/schema'
import { and, eq, sql } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest'
import { learnAudio, learnLessons, sites } from '../../db/schema'
import { diskStorage } from '../../media/disk-storage'
import { learnAudioFileKey } from '../../media/storage'
import { sha256 } from '../../secrets'
import { createTestApi, type TestApi } from '../../testing'
import { learnAudioRepo } from './audio-repo'
import { importLearnCourses } from './import'

const DAY = 24 * 60 * 60_000
const start = Date.UTC(2027, 0, 10)
const day = (days: number) => new Date(start + days * DAY)

const content = (text: string): LearnLessonContent => ({
  title: 'Урок',
  blocks: [{ id: 'example', type: 'examples', props: { items: [[text, 'Перевод']] } }],
})

const course = (title: string, text: string, question: string) => ({
  ...LearnCourse.parse({
    slug: 'english',
    content: { title, description: '' },
    units: [
      {
        id: 'start',
        content: { title: 'Начало', description: '' },
        lessons: [
          { id: 'free', access: 'free', content: content(text) },
          { id: 'gone', access: 'free', content: content('Deleted lesson.') },
        ],
      },
    ],
  }),
  placement: LearnPlacementBank.parse([
    {
      id: 'question',
      level: 'A1',
      skill: 'listening',
      prompt: 'Что прозвучало?',
      audio: question,
      options: ['Один', 'Два', 'Три'],
      answer: 0,
    },
  ]),
})

let api: TestApi
const mediaDir = join(tmpdir(), `cms-test-audio-cleanup-${randomUUID()}`)
const storage = diskStorage(mediaDir)

beforeAll(async () => {
  api = await createTestApi({ learnEnabled: true })
  const settings = JSON.stringify({ learnAudio: { enabled: true, voice: 'af_heart', speed: 1 } })
  await api.db
    .update(sites)
    .set({ settings: sql`${sites.settings} || ${settings}::jsonb` })
    .where(eq(sites.id, api.demoSiteId))
  // Вторая загрузка меняет текст урока и вопрос теста: прежние остаются только в версиях истории
  await importLearnCourses(api.db, api.demoSiteId, [
    course('Английский', 'Old text.', 'Old question?'),
  ])
  await importLearnCourses(api.db, api.demoSiteId, [
    course('Английский язык', 'New text.', 'New question?'),
  ])
  await api.db
    .update(learnLessons)
    .set({ draft: content('Draft only text.') })
    .where(eq(learnLessons.key, 'free'))
  await api.db.delete(learnLessons).where(eq(learnLessons.key, 'gone'))
})

beforeEach(async () => {
  await api.db.delete(learnAudio)
})

afterAll(async () => {
  await api?.close()
  await rm(mediaDir, { recursive: true, force: true })
})

/** Запись, сделанная ageDays назад */
async function record(text: string, voice: LearnAudioVoice = 'af_heart', ageDays = 100) {
  const phrase = { language: learnAudioLanguage, text }
  const key = await sha256(learnAudioKeyInput(phrase, { voice, speed: 1 }))
  const file = learnAudioFileKey(api.demoSiteId, key, 'audio/mpeg')
  await storage.put(file, new Uint8Array([1, 2, 3]))
  await api.db.insert(learnAudio).values({
    siteId: api.demoSiteId,
    key,
    phraseHash: await sha256(learnAudioPhraseId(phrase)),
    ...phrase,
    voice,
    speed: 1,
    file,
    mimeType: 'audio/mpeg',
    durationMs: 500,
    bytes: 3,
    createdAt: day(-ageDays),
  })
  return { key, file }
}

const kept = async () =>
  (await api.db.select({ text: learnAudio.text, voice: learnAudio.voice }).from(learnAudio))
    .map(({ text, voice }) => `${text} ${voice}`)
    .sort()

const stored = async ({ file }: { file: string }) => (await storage.get(file)) !== undefined

it('удаляет через 30 дней только то, что не нужно черновикам, урокам и версиям из истории', async () => {
  const audio = learnAudioRepo(api.db, storage)
  const needed = [
    await record('Old text.'),
    await record('New text.'),
    await record('Draft only text.'),
    await record('New question?'),
    // Нынешним голосом не записана: ученики слышат самую свежую из прежних
    await record('Old question?', 'bf_emma', 10),
  ]
  const unused = [
    await record('Deleted lesson.'),
    await record('Nobody says this.'),
    await record('New text.', 'bf_emma'),
    await record('Old question?', 'bm_george', 20),
  ]
  const all = await kept()

  expect(await audio.cleanup(day(0))).toBe(0)
  expect(await audio.cleanup(day(29))).toBe(0)
  expect(await kept()).toEqual(all)

  expect(await audio.cleanup(day(31))).toBe(unused.length)
  expect(await kept()).toEqual([
    'Draft only text. af_heart',
    'New question? af_heart',
    'New text. af_heart',
    'Old question? bf_emma',
    'Old text. af_heart',
  ])
  for (const recording of needed) {
    expect(await stored(recording)).toBe(true)
    expect(await audio.read(api.demoSiteId, recording.key)).toBeDefined()
  }
  for (const recording of unused) expect(await stored(recording)).toBe(false)
})

it('запись, снова ставшая нужной, не удаляется, а срок потом считается заново', async () => {
  const audio = learnAudioRepo(api.db, storage)
  const recording = await record('Comes back.')
  const draft = (text: string) =>
    api.db
      .update(learnLessons)
      .set({ draft: content(text) })
      .where(and(eq(learnLessons.key, 'free')))

  expect(await audio.cleanup(day(0))).toBe(0)
  await draft('Comes back.')
  expect(await audio.cleanup(day(20))).toBe(0)
  expect(await audio.cleanup(day(40))).toBe(0)
  await draft('Draft only text.')
  expect(await audio.cleanup(day(42))).toBe(0)
  expect(await audio.cleanup(day(71))).toBe(0)
  expect(await stored(recording)).toBe(true)
  expect(await audio.cleanup(day(73))).toBe(1)
  expect(await stored(recording)).toBe(false)
})
