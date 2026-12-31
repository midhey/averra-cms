import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import {
  LearnCabinetLesson,
  LearnCourse,
  LearnPlacementBank,
  learnAudioFor,
  learnAudioLanguage,
  learnAudioLimits,
  learnAudioUrl,
} from '@averra/schema'
import { and, eq, inArray, isNotNull } from 'drizzle-orm'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { apiTokens, learnAudio, learnAudioPairings, learnLessons, sites } from '../../db/schema'
import { sha256 } from '../../secrets'
import { createTestApi, type TestApi } from '../../testing'
import { tokensRepo } from '../tokens/repo'
import { importLearnCourses } from './import'

const openText = 'I am ready.'
const lockedText = 'This is a closed lesson.'
const draftText = 'Work in progress.'
const placementText = 'Where are you going?'
const profile = { enabled: true, voice: 'af_heart', speed: 1 } as const
const placement = LearnPlacementBank.parse([
  {
    id: 'question',
    level: 'A1',
    skill: 'listening',
    prompt: 'Какой вопрос прозвучал?',
    audio: placementText,
    options: ['Куда ты идёшь?', 'Как дела?', 'Откуда ты?'],
    answer: 0,
  },
])

function lesson(id: string, text: string, access = 'free') {
  return {
    id,
    access,
    content: {
      title: id,
      blocks: [{ id: 'example', type: 'examples', props: { items: [[text, 'Перевод']] } }],
    },
  }
}

function mp3(frames: number) {
  // Моно, MPEG-1 Layer III, 32 кбит/с, 44,1 кГц. Нулевые спектральные коэффициенты дают тишину.
  const data = new Uint8Array(frames * 104)
  for (let i = 0; i < frames; i++) data.set([0xff, 0xfb, 0x10, 0xc4], i * 104)
  return data
}

let api: TestApi
let path: string
let owner: Record<string, string>
let admin: Record<string, string>
let editor: Record<string, string>
const logs: string[] = []
const version = '1.2.3-rc.1'
const script = await readFile(
  new URL('./voice-connector/averra-voice.mjs', import.meta.url),
  'utf8',
)

beforeAll(async () => {
  api = await createTestApi({
    learnEnabled: true,
    learnVoiceConnector: script,
    version,
    log: (line) => logs.push(line),
  })
  path = `/api/sites/${api.demoSiteId}/learn/audio`
  owner = (await api.loginAs('owner')).headers
  admin = (await api.loginAs('client')).headers
  editor = (await api.loginAs('editor')).headers
  const course = (slug: string, lessons: ReturnType<typeof lesson>[]) =>
    LearnCourse.parse({
      slug,
      content: { title: slug, description: '' },
      units: [{ id: 'start', content: { title: 'Начало', description: '' }, lessons }],
    })
  await importLearnCourses(api.db, api.demoSiteId, [
    {
      ...course('english', [
        lesson('free', openText),
        lesson('closed', lockedText, 'locked'),
        lesson('draft', draftText),
      ]),
      placement,
    },
    course('practice', [lesson('practice', `  ${openText} `)]),
  ])
  await api.db.update(learnLessons).set({ published: null }).where(eq(learnLessons.key, 'draft'))
})

afterAll(async () => api?.close())

const pairUrl = '/api/learn/audio/pair'
const putJson = (url: string, headers: Record<string, string>, body: unknown) =>
  api.app.request(url, {
    method: 'PUT',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
const issue = async (headers = admin) => {
  const response = await api.app.request(`${path}/pairing`, { method: 'POST', headers })
  expect(response.status).toBe(201)
  expect(response.headers.get('Cache-Control')).toBe('no-store')
  return (await response.json()) as { code: string; expiresAt: string }
}
const exchange = (code: string) =>
  api.app.request(pairUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code, name: 'Учебный ПК' }),
  })

it('отдаёт исходник коннектора с версией установки без входа в админку', async () => {
  const path = '/api/learn/audio/connector.mjs'
  const response = await api.app.request(path)
  expect(response.status).toBe(200)
  expect(response.headers.get('Content-Type')).toBe('text/javascript; charset=utf-8')
  expect(response.headers.get('Content-Disposition')).toBe(
    'attachment; filename="averra-voice.mjs"',
  )
  expect(response.headers.get('Cache-Control')).toBe('public, no-cache')
  expect(await response.text()).toBe(`// Averra ${version}\n${script}`)
  const head = await api.app.request(path, { method: 'HEAD' })
  expect(head.status).toBe(200)
  expect(await head.text()).toBe('')
  expect((await api.app.request(path, { method: 'POST' })).status).toBe(401)
})

it('обменивает код один раз, соблюдает срок и даёт компьютеру только доступ к озвучке', async () => {
  expect((await api.app.request(path, { headers: editor })).status).toBe(403)
  expect(
    (await api.app.request(`${path}/pairing`, { method: 'POST', headers: editor })).status,
  ).toBe(403)
  expect((await api.app.request(path, { headers: owner })).status).toBe(200)
  const first = await issue()
  const next = await issue()
  expect(Date.parse(next.expiresAt) - Date.now()).toBeGreaterThan(9 * 60_000)
  const [stored] = await api.db.select().from(learnAudioPairings)
  expect(stored?.codeHash).toBe(await sha256(next.code))
  expect((await exchange(first.code)).status).toBe(404)
  await api.db.update(learnAudioPairings).set({ expiresAt: new Date(0) })
  expect((await exchange(next.code)).status).toBe(404)
  const fresh = await issue()
  const attempts = await Promise.all([exchange(fresh.code.toLowerCase()), exchange(fresh.code)])
  expect(attempts.map(({ status }) => status).sort()).toEqual([201, 404])
  const success = attempts.find(({ status }) => status === 201)
  if (!success) throw new Error('Код не обменялся')
  const { token, siteId } = (await success.json()) as { token: string; siteId: string }
  expect(siteId).toBe(api.demoSiteId)
  expect(token).toMatch(/^cms_voice_/)
  const headers = { authorization: `Bearer ${token}` }
  const computer = (await api.db.select().from(apiTokens)).find((row) => row.learnAudio)
  expect(computer).toMatchObject({
    siteId,
    name: 'Озвучка: Учебный ПК',
    canPublish: false,
    canDelete: false,
    blocksDraft: false,
    designDraft: false,
  })
  if (!computer) throw new Error('Токен компьютера не создан')
  expect(computer.tokenHash).toBe(await sha256(token))
  expect((await api.app.request(`${path}/queue`, { headers })).status).toBe(200)
  expect((await api.app.request(`${path}/queue?limit=101`, { headers })).status).toBe(400)
  const other = await api.createSite()
  expect((await api.app.request(`/api/sites/${other}/learn/audio/queue`, { headers })).status).toBe(
    404,
  )

  for (const url of [
    path,
    `${path}/computers`,
    '/api/site',
    '/api/sites',
    '/api/tokens',
    '/api/learn/audio/connector.mjs',
    '/api/learn/app/courses',
    `/api/sites/${siteId}/pages`,
    `/api/sites/${siteId}/leads`,
    `/api/sites/${siteId}/learn/courses`,
    `/api/sites/${siteId}/learn/students`,
  ])
    expect((await api.app.request(url, { headers })).status, url).toBe(403)
  expect((await putJson(`${path}/settings`, headers, profile)).status).toBe(403)
  const { token: mcp } = await api.createToken()
  const mcpHeaders = { authorization: `Bearer ${mcp}` }
  expect((await api.app.request(path, { headers: mcpHeaders })).status).toBe(200)
  expect((await api.app.request(`${path}/queue`, { headers: mcpHeaders })).status).toBe(403)
  expect((await api.app.request(`${path}/computers`, { headers: mcpHeaders })).status).toBe(403)

  const computers = await api.app.request(`${path}/computers`, { headers: admin })
  expect(await computers.json()).toEqual([
    expect.objectContaining({ id: computer.id, name: computer.name }),
  ])
  expect(
    (
      await api.app.request(`${path}/computers/${computer.id}`, {
        method: 'DELETE',
        headers: admin,
      })
    ).status,
  ).toBe(204)
  expect((await api.app.request(`${path}/queue`, { headers })).status).toBe(401)
  expect(logs.some((line) => line.includes(token) || line.includes(fresh.code))).toBe(false)
})

it('озвучивает только опубликованные фразы, проверяет файл и выдаёт доступному уроку готовый ключ', async () => {
  const paired = await exchange((await issue()).code)
  expect(paired.status).toBe(201)
  const { token } = (await paired.json()) as { token: string }
  const headers = { authorization: `Bearer ${token}` }
  const status = async () => (await api.app.request(path, { headers: owner })).json()
  const queue = async (limit = 20) => {
    const response = await api.app.request(`${path}/queue?limit=${limit}`, { headers })
    expect(response.status).toBe(200)
    return (
      (await response.json()) as {
        items: { text: string; key: string; speed: number; voice: string }[]
      }
    ).items
  }
  const upload = (key: string, body: RequestInit['body']) =>
    api.app.request(`${path}/${key}`, {
      method: 'PUT',
      body,
      headers: { ...headers, 'Content-Type': 'audio/mpeg' },
    })

  expect(await queue()).toEqual([])
  expect(await status()).toMatchObject({ settings: { enabled: false }, queued: 0 })
  expect((await putJson(`${path}/settings`, owner, { ...profile, speed: 0.91 })).status).toBe(400)
  expect((await putJson(`${path}/settings`, admin, profile)).status).toBe(200)
  const limited = await api.app.request(`${path}/queue?limit=1`, { headers })
  expect(await limited.json()).toEqual({ items: [expect.any(Object)], queued: 3 })
  const items = await queue()
  expect(items.map(({ text }) => text).sort()).toEqual([openText, lockedText, placementText].sort())
  const key = createHash('sha256').update('["en-us","af_heart",1,"I am ready."]').digest('hex')
  expect(items).toContainEqual({
    key,
    text: openText,
    voice: 'af_heart',
    speed: 1,
    language: learnAudioLanguage,
  })
  const published = '/api/learn/app/courses/english/lessons/free'
  expect(await (await api.app.request(published)).json()).not.toHaveProperty('audio')

  expect((await upload('wrong', mp3(20))).status).toBe(400)
  expect((await upload('0'.repeat(64), mp3(20))).status).toBe(409)
  expect((await upload(key, '<html>не MP3</html>')).status).toBe(415)
  expect((await upload(key, new Uint8Array(learnAudioLimits.bytes + 1))).status).toBe(413)
  expect((await upload(key, mp3(1))).status).toBe(400)
  expect((await upload(key, mp3(5000))).status).toBe(400)
  expect(await api.db.select().from(learnAudio)).toHaveLength(0)

  const bytes = mp3(20)
  const saved = await Promise.all([upload(key, bytes), upload(key, mp3(21))])
  expect(saved.map(({ status }) => status).sort()).toEqual([204, 409])
  const body = saved[0]?.status === 204 ? bytes : mp3(21)
  expect((await queue()).map(({ key }) => key)).not.toContain(key)
  expect(await status()).toMatchObject({
    queued: 2,
    sampleKey: key,
    courses: [
      { slug: 'english', ready: 1, total: 3 },
      { slug: 'practice', ready: 1, total: 1 },
    ],
  })
  expect(logs.filter((line) => line.startsWith('Озвучка загружена'))).toEqual([
    expect.stringContaining(`ключ ${key}, ${body.byteLength} байт`),
  ])

  const read = async () => LearnCabinetLesson.parse(await (await api.app.request(published)).json())
  expect(learnAudioFor((await read()).audio, openText, learnAudioLanguage)).toBe(learnAudioUrl(key))
  expect((await api.app.request('/api/learn/app/courses/english/lessons/closed')).status).toBe(403)
  const file = await api.app.request(learnAudioUrl(key))
  expect(file.headers.get('Content-Type')).toBe('audio/mpeg')
  expect(file.headers.get('Cache-Control')).toContain('immutable')
  expect(new Uint8Array(await file.arrayBuffer())).toEqual(body)
  const partial = await api.app.request(learnAudioUrl(key), { headers: { range: 'bytes=0-3' } })
  expect(partial.status).toBe(206)
  expect(partial.headers.get('Content-Range')).toBe(`bytes 0-3/${body.byteLength}`)
  expect(new Uint8Array(await partial.arrayBuffer())).toEqual(body.subarray(0, 4))

  expect(
    (await putJson(`${path}/settings`, owner, { ...profile, voice: 'bf_emma', speed: 0.85 }))
      .status,
  ).toBe(200)
  const replacement = (await queue()).find(({ text }) => text === openText)
  expect(await status()).toMatchObject({ sampleKey: key, samplePrevious: true })
  expect(replacement).toMatchObject({ voice: 'bf_emma', speed: 0.85 })
  if (!replacement) throw new Error('Новая запись не попала в очередь')
  expect(replacement.key).not.toBe(key)
  expect(learnAudioFor((await read()).audio, openText, learnAudioLanguage)).toBe(learnAudioUrl(key))
  expect((await upload(replacement.key, bytes)).status).toBe(204)
  expect(learnAudioFor((await read()).audio, openText, learnAudioLanguage)).toBe(
    learnAudioUrl(replacement.key),
  )

  // Не подошедшая запись и отказ самого коннектора: фраза видна владельцу, а этому компьютеру час
  // не выдаётся
  const report = (key: string, reason: unknown, by: Record<string, string> = headers) =>
    api.app.request(`${path}/${key}/failure`, {
      method: 'POST',
      headers: { ...by, 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason }),
    })
  const failed = async () => ((await status()) as { failed: unknown }).failed
  expect(await failed()).toEqual({ total: 0, phrases: [] })
  const placementItem = (await queue()).find(({ text }) => text === placementText)
  if (!placementItem) throw new Error('Фраза теста не попала в очередь')
  expect((await upload(placementItem.key, mp3(5000))).status).toBe(400)
  const phrase = { key: placementItem.key, text: placementText }
  expect(await failed()).toEqual({ total: 1, phrases: [{ ...phrase, reason: 'long' }] })
  expect((await queue()).map(({ text }) => text)).toEqual([lockedText])
  expect((await report(placementItem.key, 'failed')).status).toBe(204)
  expect(await failed()).toEqual({ total: 1, phrases: [{ ...phrase, reason: 'failed' }] })
  expect((await report(placementItem.key, 'Любой текст')).status).toBe(400)
  expect((await report('0'.repeat(64), 'failed')).status).toBe(409)
  expect((await report(placementItem.key, 'failed', owner)).status).toBe(403)
  expect((await upload(placementItem.key, bytes)).status).toBe(204)
  expect(await failed()).toEqual({ total: 0, phrases: [] })

  const obsolete = (await queue()).find(({ text }) => text === lockedText)
  if (!obsolete) throw new Error('Фраза закрытого урока не попала в очередь')
  await api.db.update(learnLessons).set({ published: null }).where(eq(learnLessons.key, 'closed'))
  expect((await upload(obsolete.key, bytes)).status).toBe(409)
  const [site] = await api.db
    .select({ settings: sites.settings })
    .from(sites)
    .where(eq(sites.id, api.demoSiteId))
  expect(site?.settings).toMatchObject({ hideFromSearch: true })
})

it('отказы отключённого компьютера не держат фразу в списке незаписанных', async () => {
  const paired = await exchange((await issue()).code)
  const { token } = (await paired.json()) as { token: string }
  const headers = { authorization: `Bearer ${token}` }
  expect((await putJson(`${path}/settings`, admin, { ...profile, speed: 1.1 })).status).toBe(200)
  const queue = (await (await api.app.request(`${path}/queue`, { headers })).json()) as {
    items: { key: string }[]
  }
  const [item] = queue.items
  if (!item) throw new Error('Очередь теста пуста')
  const reported = await api.app.request(`${path}/${item.key}/failure`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason: 'failed' }),
  })
  expect(reported.status).toBe(204)
  const failed = async () =>
    ((await (await api.app.request(path, { headers: owner })).json()) as { failed: unknown }).failed
  expect(await failed()).toMatchObject({ total: 1 })
  const computers = (await (
    await api.app.request(`${path}/computers`, { headers: admin })
  ).json()) as {
    id: string
  }[]
  for (const { id } of computers)
    await api.app.request(`${path}/computers/${id}`, { method: 'DELETE', headers: admin })
  expect(await failed()).toEqual({ total: 0, phrases: [] })
})

it('отключение компьютера завершает ждущий запрос очереди и отдаёт его фразы другому', async () => {
  expect((await putJson(`${path}/settings`, admin, { ...profile, speed: 0.9 })).status).toBe(200)
  const connect = async (name: string) => {
    const { id, token } = await tokensRepo(api.db).create({
      siteId: api.demoSiteId,
      name,
      learnAudio: true,
    })
    return {
      id,
      queue: async () => {
        const response = await api.app.request(`${path}/queue?limit=25&wait=20`, {
          headers: { authorization: `Bearer ${token}` },
        })
        return { status: response.status, body: await response.json() }
      },
      disconnect: () =>
        api.app.request(`${path}/computers/${id}`, { method: 'DELETE', headers: admin }),
    }
  }
  const [first, second, third] = [await connect('1'), await connect('2'), await connect('3')]

  // Все фразы — у первого компьютера, остальные двое прошли проверку токена и ждут
  const taken = await first.queue()
  expect(taken.body).toMatchObject({ queued: 2, items: { length: 2 } })
  const stopped = second.queue()
  const next = third.queue()
  await vi.waitFor(async () => {
    const seen = await api.db
      .select({ id: apiTokens.id })
      .from(apiTokens)
      .where(and(inArray(apiTokens.id, [second.id, third.id]), isNotNull(apiTokens.lastUsedAt)))
    expect(seen).toHaveLength(2)
  })

  expect((await second.disconnect()).status).toBe(204)
  expect(await stopped).toMatchObject({ status: 401, body: { error: { code: 'unauthorized' } } })
  expect((await first.disconnect()).status).toBe(204)
  expect(await next).toEqual(taken)
})

it('загрузка после отключения компьютера оставляет фразу и бронь новому исполнителю', async () => {
  expect((await putJson(`${path}/settings`, admin, { ...profile, speed: 1.15 })).status).toBe(200)
  const connect = async (name: string) => {
    const { id, token } = await tokensRepo(api.db).create({
      siteId: api.demoSiteId,
      learnAudio: true,
      name,
    })
    const headers = { authorization: `Bearer ${token}` }
    return {
      id,
      headers,
      async queue() {
        const response = await api.app.request(`${path}/queue?limit=25`, { headers })
        const { items } = (await response.json()) as { items: { key: string; text: string }[] }
        return items.find((item) => item.text === openText)?.key
      },
    }
  }
  const first = await connect('Первый')
  const second = await connect('Второй')
  const key = await first.queue()
  if (!key) throw new Error('Нет фразы')
  const upload = (headers: Record<string, string>, body: RequestInit['body']) => {
    const options = {
      method: 'PUT',
      headers: { ...headers, 'Content-Type': 'audio/mpeg' },
      body,
      duplex: 'half' as const,
    }
    return api.app.request(`${path}/${key}`, options)
  }
  const started = Promise.withResolvers<void>()
  const finish = Promise.withResolvers<void>()
  const slow = upload(
    first.headers,
    new ReadableStream<Uint8Array>(
      {
        async pull(controller) {
          started.resolve()
          await finish.promise
          controller.enqueue(mp3(20))
          controller.close()
        },
      },
      { highWaterMark: 0 },
    ),
  )
  await started.promise
  expect(
    (await api.app.request(`${path}/computers/${first.id}`, { method: 'DELETE', headers: admin }))
      .status,
  ).toBe(204)
  expect(await second.queue()).toBe(key)
  finish.resolve()
  expect((await slow).status).toBe(401)
  const saved = () =>
    api.db
      .select({ by: learnAudio.uploadedByToken })
      .from(learnAudio)
      .where(eq(learnAudio.key, key))
  expect(await saved()).toEqual([])
  const third = await connect('Третий')
  expect((await upload(third.headers, mp3(20))).status).toBe(409)
  expect(await third.queue()).toBeUndefined()
  expect((await upload(second.headers, mp3(21))).status).toBe(204)
  expect(await saved()).toEqual([{ by: second.id }])
})
