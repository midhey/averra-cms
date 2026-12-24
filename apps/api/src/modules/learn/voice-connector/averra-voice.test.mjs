import { mkdir, mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { runVoiceCli } from './averra-voice.mjs'

const origin = 'https://admin.example.test'
const siteId = '275e2d57-beea-401f-ba32-10192c3fd5bc'
const token = 'cms_voice_test-secret'
const code = 'ABCD-2345'
const pairUrl = `${origin}/api/learn/audio/pair`
const audioUrl = `${origin}/api/sites/${siteId}/learn/audio`
const items = [
  { key: 'a'.repeat(64), language: 'en-US', text: 'Hello there.', voice: 'af_heart', speed: 1 },
  { key: 'b'.repeat(64), language: 'en-US', text: 'Good morning.', voice: 'bf_emma', speed: 0.8 },
]
const ogg = Buffer.from('OggS')
const wav = new TextEncoder().encode('RIFF').buffer

let configDir
let log
let fetchUrl
let wait
let engine
let openEngine

beforeEach(async () => {
  configDir = await mkdtemp(join(tmpdir(), 'averra-voice-'))
  log = vi.fn()
  fetchUrl = vi.fn()
  wait = vi.fn(async () => {})
  engine = {
    generate: vi.fn(async (_item, format) => (format === 'wav' ? wav : ogg)),
    close: vi.fn(async () => {}),
  }
  openEngine = vi.fn(async () => engine)
})

afterEach(async () => {
  expect(log.mock.calls.flat().join('\n')).not.toContain(token)
  expect(log.mock.calls.flat().join('\n')).not.toContain(code)
  await rm(configDir, { recursive: true, force: true })
})

const cli = (args, options = {}) =>
  runVoiceCli(args, {
    configDir,
    sampleDir: configDir,
    fetchUrl,
    log,
    wait,
    openEngine,
    secure: (path) => mkdir(path, { recursive: true, mode: 0o700 }),
    ...options,
  })
const connect = async () => {
  fetchUrl.mockResolvedValueOnce(Response.json({ token, siteId }, { status: 201 }))
  expect(
    await cli(['connect', origin, '--code', code.toLowerCase(), '--name', 'Домашний ПК']),
  ).toBe(0)
}
const queue = (pending) => Response.json({ items: pending, queued: pending.length })

it('обменивает код на токен один раз, проверяет привязку и отключается локально', async () => {
  await connect()
  expect(fetchUrl).toHaveBeenLastCalledWith(
    pairUrl,
    expect.objectContaining({
      method: 'POST',
      redirect: 'manual',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, name: 'Домашний ПК' }),
    }),
  )
  const file = join(configDir, 'config.json')
  expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({ origin, token, siteId })
  fetchUrl.mockResolvedValueOnce(Response.json({ items: [items[0]], queued: 10 }))
  expect(await cli(['status'])).toBe(0)
  expect(log).toHaveBeenLastCalledWith(expect.stringContaining('Фраз в очереди 10'))
  expect(fetchUrl).toHaveBeenLastCalledWith(
    `${audioUrl}/queue?limit=1`,
    expect.objectContaining({
      headers: { Authorization: `Bearer ${token}` },
      redirect: 'manual',
    }),
  )
  expect(await cli(['disconnect'])).toBe(0)
  expect(log).toHaveBeenLastCalledWith(expect.stringContaining('Отзовите доступ'))
  await expect(readFile(file)).rejects.toMatchObject({ code: 'ENOENT' })
  expect(await cli(['status'])).toBe(0)
  expect(log).toHaveBeenLastCalledWith('Компьютер не подключён.')
  expect(fetchUrl).toHaveBeenCalledTimes(2)
  expect(openEngine).not.toHaveBeenCalled()
})

it('не пересылает код по HTTP или на адрес редиректа и сохраняет прежнюю привязку', async () => {
  await connect()
  expect(await cli(['connect', 'http://admin.example.test', '--code', code])).toBe(1)
  fetchUrl.mockResolvedValueOnce(Response.redirect('https://other.example.test/pair', 307))
  expect(await cli(['connect', origin, '--code', code])).toBe(1)
  fetchUrl.mockRejectedValueOnce(new Error(`Соединение обрывается с ${token}`))
  expect(await cli(['connect', origin, '--code', code])).toBe(1)
  expect(fetchUrl.mock.calls.map(([url]) => url)).toEqual([pairUrl, pairUrl, pairUrl])
  expect(wait).not.toHaveBeenCalled()
  expect(JSON.parse(await readFile(join(configDir, 'config.json'), 'utf8'))).toEqual({
    origin,
    token,
    siteId,
  })
})

it('обрабатывает пачку, повторяет загрузку теми же байтами и принимает 409 как снятую задачу', async () => {
  await connect()
  fetchUrl
    .mockResolvedValueOnce(queue(items))
    .mockRejectedValueOnce(new Error(`Соединение обрывается с ${token}`))
    .mockResolvedValueOnce(new Response(token, { status: 429, headers: { 'Retry-After': '3' } }))
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
    .mockResolvedValueOnce(new Response(null, { status: 409 }))
    .mockResolvedValueOnce(queue([]))
  expect(await cli(['run', '--device', 'cpu'])).toBe(0)
  expect(openEngine).toHaveBeenCalledWith(expect.objectContaining({ device: 'cpu' }))
  expect(engine.generate.mock.calls).toEqual(items.map((item) => [item, 'ogg']))
  expect(engine.close).toHaveBeenCalledOnce()
  expect(wait.mock.calls.map(([ms]) => ms)).toEqual([1000, 3000])
  const [, first] = items
  const paths = [items[0], items[0], items[0], first].map(({ key }) => `${audioUrl}/${key}`)
  expect(fetchUrl.mock.calls.slice(1).map(([url]) => url)).toEqual([
    `${audioUrl}/queue?limit=25`,
    ...paths,
    `${audioUrl}/queue?limit=25`,
  ])
  for (const [, request] of fetchUrl.mock.calls.slice(2, -1)) {
    expect(request).toMatchObject({
      method: 'PUT',
      body: ogg,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'audio/ogg',
      },
    })
  }
  expect(log).toHaveBeenLastCalledWith(
    expect.stringMatching(/^Озвучено 1, осталось 0\. Скорость \d+ фраз\/мин\./),
  )
})

it('останавливает очередь после сигнала и при следующем запуске продолжает с оставшейся записи', async () => {
  await connect()
  const stop = new AbortController()
  engine.generate.mockResolvedValueOnce(ogg).mockImplementationOnce(async () => {
    stop.abort()
    return ogg
  })
  fetchUrl
    .mockResolvedValueOnce(queue(items))
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
  expect(await cli(['run'], { signal: stop.signal })).toBe(130)
  expect(fetchUrl).toHaveBeenCalledTimes(3)
  expect(log).toHaveBeenCalledWith(
    expect.stringContaining('Озвучено 1, осталось 1 (по последней очереди)'),
  )
  expect(engine.close).toHaveBeenCalledOnce()
  fetchUrl
    .mockResolvedValueOnce(queue([items[1]]))
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
    .mockResolvedValueOnce(queue([]))
  expect(await cli(['run'])).toBe(0)
  expect(fetchUrl).toHaveBeenNthCalledWith(
    5,
    `${audioUrl}/${items[1].key}`,
    expect.objectContaining({ method: 'PUT' }),
  )
  expect(log).toHaveBeenLastCalledWith(expect.stringContaining('Озвучено 1, осталось 0'))
})

it('оставляет отклонённую запись в очереди и продолжает озвучивать остальные', async () => {
  await connect()
  fetchUrl
    .mockResolvedValueOnce(queue(items))
    .mockResolvedValueOnce(new Response(null, { status: 415 }))
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
    .mockResolvedValueOnce(queue([items[0]]))
  expect(await cli(['run'])).toBe(1)
  expect(engine.generate).toHaveBeenCalledTimes(2)
  expect(log).toHaveBeenCalledWith(expect.stringContaining('Озвучено 1, осталось 1'))
})

it('watch помнит неудачные фразы между проверками и сообщает о них установке', async () => {
  await connect()
  const stop = new AbortController()
  engine.generate.mockImplementation(async ({ key }) => {
    if (key === items[0].key) throw new Error('Модель не справилась')
    return ogg
  })
  fetchUrl
    .mockResolvedValueOnce(queue(items))
    // Прежний API об отказах не знает и выдаёт ту же фразу снова и снова
    .mockResolvedValueOnce(new Response(null, { status: 403 }))
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
    .mockImplementation(async () => queue([items[0]]))
  wait.mockResolvedValueOnce(undefined).mockImplementationOnce(async () => stop.abort())
  expect(await cli(['watch'], { signal: stop.signal })).toBe(130)
  expect(engine.generate.mock.calls.map(([{ key }]) => key)).toEqual(items.map(({ key }) => key))
  expect(fetchUrl).toHaveBeenCalledWith(
    `${audioUrl}/${items[0].key}/failure`,
    expect.objectContaining({ method: 'POST', body: JSON.stringify({ reason: 'failed' }) }),
  )
})

it('после перезапуска установки watch снова сообщает об отложенной фразе и не записывает её', async () => {
  await connect()
  const stop = new AbortController()
  engine.generate.mockRejectedValueOnce(new Error('Модель не справилась'))
  const failure = `${audioUrl}/${items[0].key}/failure`
  const failures = () => fetchUrl.mock.calls.filter(([url]) => url === failure)
  // Как настоящий API: отказ убирает фразу из очереди, а перезапуск стирает список отказов
  let known = false
  fetchUrl.mockImplementation(async (url) => {
    if (url !== failure) return queue(known ? [] : [items[0]])
    known = true
    return new Response(null, { status: 204 })
  })
  wait
    .mockImplementationOnce(async () => {
      expect(failures()).toHaveLength(1)
      known = false
    })
    .mockImplementationOnce(async () => stop.abort())
  expect(await cli(['watch'], { signal: stop.signal })).toBe(130)
  expect(known).toBe(true)
  expect(failures().map(([, { body }]) => body)).toEqual(
    Array(2).fill(JSON.stringify({ reason: 'failed' })),
  )
  expect(engine.generate).toHaveBeenCalledOnce()
})

it('установка убрала неудачную фразу из очереди — run всё равно сообщает о ней кодом 1', async () => {
  await connect()
  engine.generate.mockRejectedValueOnce(new Error('Модель не справилась'))
  fetchUrl
    .mockResolvedValueOnce(queue([items[0]]))
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
    .mockResolvedValueOnce(queue([]))
  expect(await cli(['run'])).toBe(1)
  expect(log).toHaveBeenCalledWith(expect.stringContaining('Озвучено 0, осталось 1'))
})

it('в watch проверяет очередь через заданный интервал и не запускает движок для пустой очереди', async () => {
  await connect()
  const stop = new AbortController()
  fetchUrl.mockResolvedValueOnce(queue([])).mockResolvedValueOnce(queue([]))
  wait.mockResolvedValueOnce(undefined).mockImplementationOnce(async () => stop.abort())
  expect(await cli(['watch', '--every', '2m'], { signal: stop.signal })).toBe(130)
  expect(wait.mock.calls.map(([ms]) => ms)).toEqual([120_000, 120_000])
  expect(openEngine).not.toHaveBeenCalled()
})

it('watch без интервала держит запрос очереди, а быстрый пустой ответ и сбой пережидает', async () => {
  await connect()
  const stop = new AbortController()
  fetchUrl
    .mockResolvedValueOnce(queue([items[0]]))
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
    .mockResolvedValueOnce(queue([]))
    // Пустой ответ сразу — прежний API без ожидания
    .mockResolvedValueOnce(queue([]))
  wait.mockResolvedValueOnce(undefined).mockImplementationOnce(async () => stop.abort())
  expect(await cli(['watch'], { signal: stop.signal })).toBe(130)
  expect(wait.mock.calls.map(([ms]) => ms)).toEqual([30_000, 30_000])
  expect(
    fetchUrl.mock.calls.map(([url]) => String(url)).filter((url) => url.includes('/queue')),
  ).toEqual([
    `${audioUrl}/queue?limit=25&wait=20`,
    `${audioUrl}/queue?limit=25`,
    `${audioUrl}/queue?limit=25&wait=20`,
  ])
  // Тишина в ожидании: одна итоговая строка за всё время работы
  expect(log.mock.calls.flat().filter((line) => String(line).includes('Озвучено'))).toHaveLength(1)
})

it('сохраняет пробный WAV без подключения к установке', async () => {
  expect(await cli(['sample', '--text', 'Hello!'])).toBe(0)
  const files = await readdir(configDir)
  expect(files).toEqual([expect.stringMatching(/^averra-voice-sample-.+\.wav$/)])
  expect(await readFile(join(configDir, files[0]))).toEqual(Buffer.from(wav))
  expect(engine.generate).toHaveBeenCalledWith(
    { text: 'Hello!', voice: 'af_heart', speed: 1 },
    'wav',
  )
  expect(fetchUrl).not.toHaveBeenCalled()
})
