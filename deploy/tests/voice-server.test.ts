import { writeFileSync } from 'node:fs'
import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
// @ts-expect-error Скрипт контейнера без типов
import { createVoiceServer } from '../voice/server.mjs'
import { tempDir } from './bash'

// Контейнер озвучки без модели: вместо неё — дочерний процесс, который отвечает номером фразы

const WORKER = `let count = 0
process.on('message', ({ text }) => {
  if (text === 'crash') process.exit(1)
  if (text === 'hang') return
  if (text === 'reject') return process.send({ rejected: true })
  if (text === 'long') return process.send({ rejected: true, long: true })
  count++
  setTimeout(() => process.send({ audio: Buffer.from(process.pid + ':' + count) }), 30)
})
`
let server: Server | undefined
afterEach(() => {
  server?.close()
  server?.closeAllConnections()
})

async function start(idleMs = 60_000, phraseMs = 60_000) {
  const worker = join(tempDir(), 'worker.mjs')
  writeFileSync(worker, WORKER)
  const started: Server = createVoiceServer({ worker, idleMs, phraseMs, log: () => {} })
  server = started
  await new Promise<void>((resolve) => started.listen(0, '127.0.0.1', resolve))
  const origin = `http://127.0.0.1:${(started.address() as AddressInfo).port}`
  return async (text: string, body = JSON.stringify({ text, voice: 'af_heart', speed: 1 })) => {
    const response = await fetch(`${origin}/speak`, { method: 'POST', body })
    return { status: response.status, text: await response.text() }
  }
}

it('записывает фразы по одной, а после падения модели запускает её снова', async () => {
  const speak = await start()
  const [first, rejected, second] = await Promise.all([speak('a'), speak('reject'), speak('b')])
  expect([first?.status, rejected?.status, second?.status]).toEqual([200, 422, 200])
  const [pid] = String(first?.text).split(':')
  expect(second?.text).toBe(`${pid}:2`)

  expect((await speak('crash')).status).toBe(503)
  const after = await speak('c')
  expect(after.status).toBe(200)
  expect(after.text).toMatch(/:1$/)
  expect(after.text).not.toContain(`${pid}:`)
})

it('в простое закрывает модель, лишнее и сломанное отклоняет', async () => {
  const speak = await start(50)
  const first = await speak('a')
  await new Promise((resolve) => setTimeout(resolve, 400))
  expect((await speak('b')).text.split(':')[0]).not.toBe(first.text.split(':')[0])
  expect((await speak('', '{}')).status).toBe(400)
  // Текст не влез в запрос или запись вышла за предел: ответ один, фразу надо сократить
  expect((await speak('', 'x'.repeat(70_000))).status).toBe(413)
  expect((await speak('long')).status).toBe(413)
})

it('зависшая фраза не держит очередь', async () => {
  const speak = await start(60_000, 800)
  const [stuck, next] = await Promise.all([speak('hang'), speak('a')])
  expect(stuck?.status).toBe(503)
  expect(next?.status).toBe(200)
})
