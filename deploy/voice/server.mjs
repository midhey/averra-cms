// Контейнер озвучки: текст фразы → Ogg Opus. Очередь, повторы и хранение — дело API, здесь нет ни
// базы, ни токенов, ни выхода в интернет (сеть voice в compose.yaml закрытая).
//
// Модель живёт в дочернем процессе: в простое он закрывается, и её память (около 1 ГБ) возвращается
// серверу. Падение внутри ONNX Runtime тоже не роняет сам контейнер
import { fork } from 'node:child_process'
import { createServer } from 'node:http'
import { fileURLToPath } from 'node:url'

const BODY_LIMIT = 64 * 1024

export function createVoiceServer({
  worker = fileURLToPath(new URL('./worker.mjs', import.meta.url)),
  idleMs = 5 * 60_000,
  // Меньше срока ожидания в API: зависшая модель закрывается, а не держит всю очередь
  phraseMs = 4 * 60_000,
  log = console.log,
} = {}) {
  let child
  let job
  let idle
  let queue = Promise.resolve()

  function stopWorker() {
    clearTimeout(idle)
    child?.kill()
    child = undefined
  }

  function startWorker() {
    const started = fork(worker, { serialization: 'advanced' })
    started.on('message', (message) => {
      if (started === child) job?.(message)
    })
    // Процесс мог погибнуть от нехватки памяти: текущая фраза получает ошибку, следующая — новый
    started.on('exit', (code, signal) => {
      if (started !== child) return
      child = undefined
      log(`Модель озвучки закрылась (${signal ?? code})`)
      job?.({ failed: true })
    })
    return started
  }

  // Фразы идут по одной: вторая параллельная сессия удвоила бы память
  function speak(phrase, cancelled) {
    const result = queue.then(() => {
      if (cancelled()) return { failed: true }
      clearTimeout(idle)
      child ??= startWorker()
      return new Promise((resolve) => {
        const { pid } = child
        const stuck = setTimeout(() => {
          log(`Модель озвучки не ответила за ${phraseMs / 1000} с (процесс ${pid})`)
          child?.kill('SIGKILL')
        }, phraseMs)
        job = (message) => {
          clearTimeout(stuck)
          job = undefined
          idle = setTimeout(stopWorker, idleMs)
          idle.unref()
          resolve(message)
        }
        child.send(phrase, (error) => error && job?.({ failed: true }))
      })
    })
    queue = result.catch(() => {})
    return result
  }

  const server = createServer(async (request, response) => {
    const reply = (status, body, type = 'text/plain; charset=utf-8') =>
      response.writeHead(status, { 'Content-Type': type }).end(body)
    if (request.method === 'GET' && request.url === '/health') return reply(200, 'ok')
    if (request.method !== 'POST' || request.url !== '/speak')
      return reply(404, 'Нет такого адреса')
    let phrase
    try {
      const chunks = []
      let size = 0
      for await (const chunk of request) {
        size += chunk.length
        if (size > BODY_LIMIT) return reply(413, 'Слишком длинная фраза')
        chunks.push(chunk)
      }
      const { text, voice, speed } = JSON.parse(Buffer.concat(chunks).toString('utf8'))
      if (typeof text !== 'string' || !text.trim() || typeof voice !== 'string' || !(speed > 0))
        throw new Error()
      phrase = { text, voice, speed }
    } catch {
      return reply(400, 'Нужны text, voice и speed')
    }
    const { audio, rejected, long } = await speak(phrase, () => response.destroyed)
    if (response.destroyed) return
    if (audio) return reply(200, audio, 'audio/ogg')
    if (long) return reply(413, 'Запись вышла слишком длинной')
    if (rejected) return reply(422, 'Фразу не удалось записать')
    reply(503, 'Модель озвучки не запустилась')
  })
  server.on('close', stopWorker)
  return server
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT ?? 4100)
  const server = createVoiceServer()
  server.listen(port, () => console.log(`Озвучка слушает порт ${port}`))
  process.once('SIGTERM', () => {
    server.close(() => process.exit(0))
    server.closeAllConnections()
  })
}
