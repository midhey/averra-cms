import { afterEach, describe, expect, it } from 'vitest'
import { buildsRepo } from '../modules/builds/repo'
import { createTestApi, type TestApi } from '../testing'
import { type BuildResult, createPublishQueue, type PublishQueue, type SiteBuild } from './queue'
import { requestBuildAndWait } from './request-build'

// Команда сервера (импорт шаблона) не собирает сайт сама: заводит сборку в журнале, а собирает
// очередь работающего API — по одной сборке на установку, без второй рядом с его сборкой

const apis: TestApi[] = []
const queues: PublishQueue[] = []
afterEach(async () => {
  for (const queue of queues.splice(0)) await queue.stop()
  for (const api of apis.splice(0)) await api.close()
})

/** Сборка-подделка: тест отпускает её сам и видит, сколько сборок шло одновременно */
function controlledBuild() {
  const started: string[] = []
  const pending: ((error?: Error) => void)[] = []
  let running = 0
  let maxRunning = 0
  const build: SiteBuild = (siteId, signal) => {
    started.push(siteId)
    running += 1
    maxRunning = Math.max(maxRunning, running)
    return new Promise<BuildResult>((resolve, reject) => {
      const finish = (error?: Error) => {
        running -= 1
        if (error) reject(error)
        else resolve({ release: `r${started.length}` })
      }
      // Остановка очереди в конце теста прерывает недоотпущенную сборку
      signal.addEventListener('abort', () => finish(new Error('прервана')))
      pending.push(finish)
    })
  }
  return { build, started, pending, maxRunning: () => maxRunning }
}

async function waitFor(condition: () => boolean, ms = 5000) {
  const deadline = Date.now() + ms
  while (!condition()) {
    if (Date.now() > deadline) throw new Error('Не дождались')
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

async function setup() {
  const api = await createTestApi()
  apis.push(api)
  const control = controlledBuild()
  const queue = createPublishQueue({
    db: api.db,
    build: control.build,
    log: () => {},
    pollMs: 10,
  })
  queues.push(queue)
  // Старт API: очередь смотрит в журнал, когда сервер уже слушает порт
  await queue.recover()
  return { api, queue, control, siteId: api.demoSiteId }
}

describe('сборка по просьбе команды сервера', () => {
  it('собирает очередь API, а не сама команда; итог — из журнала', {
    timeout: 90_000,
  }, async () => {
    const { api, control, siteId } = await setup()
    const result = requestBuildAndWait(api.db, siteId, { timeoutMs: 10_000, pollMs: 5 })
    await waitFor(() => control.pending.length === 1)
    expect(control.started).toEqual([siteId])
    control.pending.shift()?.()
    expect(await result).toEqual({ outcome: 'succeeded' })
    expect(await buildsRepo(api.db).latest(siteId)).toMatchObject({ status: 'succeeded' })
  })

  it('пока API собирает сайт, команда ждёт следующую сборку — не параллельную', async () => {
    const { api, queue, control, siteId } = await setup()
    // Публикация в админке: API уже собирает
    await queue.request(siteId)
    await waitFor(() => control.pending.length === 1)
    const result = requestBuildAndWait(api.db, siteId, { timeoutMs: 10_000, pollMs: 5 })
    // Очередь видит ждущую сборку из журнала, но не начинает её рядом с идущей
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(control.started).toHaveLength(1)
    control.pending.shift()?.()
    await waitFor(() => control.pending.length === 1)
    expect(control.started).toEqual([siteId, siteId])
    control.pending.shift()?.(new Error('нет памяти'))
    expect(await result).toEqual({ outcome: 'failed', error: 'нет памяти' })
    expect(control.maxRunning()).toBe(1)
  })

  it('API не работает — срок выходит, сборка ждёт в журнале до его запуска', async () => {
    const api = await createTestApi()
    apis.push(api)
    const result = await requestBuildAndWait(api.db, api.demoSiteId, { timeoutMs: 30, pollMs: 5 })
    expect(result).toEqual({ outcome: 'pending', started: false })
    expect(await buildsRepo(api.db).latest(api.demoSiteId)).toMatchObject({ status: 'queued' })
    // Запуск API берёт её из журнала
    const control = controlledBuild()
    const queue = createPublishQueue({ db: api.db, build: control.build, log: () => {} })
    queues.push(queue)
    await queue.recover()
    await waitFor(() => control.started.length === 1)
    expect(control.started).toEqual([api.demoSiteId])
  })
})
