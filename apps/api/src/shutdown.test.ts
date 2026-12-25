import { type AddressInfo, connect } from 'node:net'
import { serve } from '@hono/node-server'
import { Hono } from 'hono'
import { afterEach, describe, expect, it } from 'vitest'
import { shutdownApi } from './shutdown'

type Server = Parameters<typeof shutdownApi>[0]['server']
const servers: Server[] = []
afterEach(() => {
  for (const server of servers.splice(0)) {
    server.close()
    server.closeAllConnections()
  }
})

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** Настоящий сервер с маршрутом, который дважды ходит «в базу» с паузой между обращениями */
async function start() {
  const state = { closed: false, entered: 0, release: () => {} }
  const query = async () => {
    if (state.closed) throw new Error('база закрыта')
  }
  const app = new Hono()
    .get('/fast', (c) => c.text('готово'))
    .get('/slow', async (c) => {
      await query()
      state.entered += 1
      await new Promise<void>((resolve) => {
        state.release = resolve
      })
      await query()
      return c.text('сохранено')
    })
  const server = serve({ fetch: app.fetch, port: 0, hostname: '127.0.0.1' }) as Server
  servers.push(server)
  await new Promise<void>((resolve) => server.once('listening', () => resolve()))
  const { port } = server.address() as AddressInfo
  return { server, state, port, url: `http://127.0.0.1:${port}` }
}

const refused = (port: number) =>
  new Promise<boolean>((resolve) => {
    const socket = connect(port, '127.0.0.1')
    socket.once('connect', () => {
      socket.destroy()
      resolve(false)
    })
    socket.once('error', () => resolve(true))
  })

async function until(check: () => boolean) {
  for (let i = 0; i < 500 && !check(); i++) await pause(10)
  expect(check()).toBe(true)
}

describe('остановка API', () => {
  it('новые запросы не принимаются, начатый получает ответ, база закрывается после него', async () => {
    const { server, state, port, url } = await start()
    // Соединение, оставленное после ответа открытым, остановку не держит
    await (await fetch(`${url}/fast`)).text()
    const slow = fetch(`${url}/slow`)
    await until(() => state.entered === 1)

    const stopping = shutdownApi({
      server,
      workers: [],
      close: async () => {
        state.closed = true
      },
      log: () => {},
    })
    await pause(150)
    expect(await refused(port)).toBe(true)
    expect(state.closed).toBe(false)

    state.release()
    const response = await slow
    expect(response.status).toBe(200)
    expect(await response.text()).toBe('сохранено')
    expect(await stopping).toBe(true)
    expect(state.closed).toBe(true)
  })

  it('обработчики останавливаются сразу все: зависший не даёт остальным брать новое', async () => {
    const { server } = await start()
    const stopped: string[] = []
    const logs: string[] = []
    const started = Date.now()
    const clean = await shutdownApi({
      server,
      workers: [
        [
          'наблюдение',
          () => {
            stopped.push('наблюдение')
            return new Promise<void>(() => {})
          },
        ],
        [
          'письма',
          async () => {
            stopped.push('письма')
            throw new Error('сбой остановки')
          },
        ],
        [
          'уведомления',
          async () => {
            stopped.push('уведомления')
          },
        ],
      ],
      close: async () => {
        stopped.push('база')
      },
      log: (message) => logs.push(message),
      deadlineMs: 300,
    })
    expect(stopped).toEqual(['наблюдение', 'письма', 'уведомления', 'база'])
    expect(clean).toBe(false)
    expect(Date.now() - started).toBeLessThan(2000)
    expect(logs.join('\n')).toContain('Не дождались: наблюдение')
  })

  it('срок вышел: зависший запрос обрывается, а закрытие базы тоже не ждут вечно', async () => {
    const { server, state, url } = await start()
    const slow = fetch(`${url}/slow`).then(
      () => 'ответ',
      () => 'обрыв',
    )
    await until(() => state.entered === 1)
    const clean = await shutdownApi({
      server,
      workers: [],
      close: () => new Promise<void>(() => {}),
      log: () => {},
      deadlineMs: 100,
      closeMs: 100,
    })
    expect(clean).toBe(false)
    expect(await slow).toBe('обрыв')
  })
})
