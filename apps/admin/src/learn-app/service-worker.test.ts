import { runInNewContext } from 'node:vm'
import { expect, it, vi } from 'vitest'
import worker from './service-worker.js?raw'

const origin = 'https://learn.example.test'
const courseUrl = `${origin}/api/learn/app/courses/english`
const lessonUrl = `${courseUrl}/lessons/intro`

function startWorker() {
  const cache = new Map<string, Response>()
  const cacheStorage = {
    open: async () => ({
      match: async (request: Request) => cache.get(request.url)?.clone(),
      put: async (request: Request, response: Response) => cache.set(request.url, response),
      delete: async (request: Request) => cache.delete(request.url),
      keys: async () => [...cache.keys()].map((url) => new Request(url)),
    }),
  }
  type FetchEvent = { request: Request; respondWith: (response: Promise<Response>) => void }
  const listeners = new Map<string, (event: FetchEvent) => void>()
  const fetch = vi.fn<(request: Request) => Promise<Response>>()
  runInNewContext(worker, {
    URL,
    caches: cacheStorage,
    fetch,
    self: {
      location: { origin },
      addEventListener: (type: string, listener: (event: FetchEvent) => void) => {
        listeners.set(type, listener)
      },
    },
  })
  function request(url: string, init: RequestInit = { credentials: 'omit' }, navigate = false) {
    let response: Promise<Response> | undefined
    const request = new Request(url, init)
    if (navigate) Object.defineProperty(request, 'mode', { value: 'navigate' })
    listeners.get('fetch')?.({
      request,
      respondWith: (result) => {
        response = result
      },
    })
    return response
  }
  return { request, fetch, cache }
}

it('сохраняет открытый урок для офлайна и удаляет копию при получении 403', async () => {
  const { request, fetch, cache } = startWorker()
  fetch.mockResolvedValueOnce(Response.json({ title: 'Открытый урок' }))
  expect((await request(lessonUrl))?.status).toBe(200)
  fetch.mockRejectedValueOnce(new Error('Сети нет'))
  expect(await (await request(lessonUrl))?.json()).toEqual({ title: 'Открытый урок' })

  fetch.mockResolvedValueOnce(Response.json({ error: 'Урок закрыт' }, { status: 403 }))
  expect((await request(lessonUrl))?.status).toBe(403)
  expect(cache.has(lessonUrl)).toBe(false)
  fetch.mockRejectedValueOnce(new Error('Сети нет'))
  await expect(request(lessonUrl)).rejects.toThrow('Сети нет')
})

it('сверяет кеш с оглавлением и пропускает запросы с cookie и запросы к админке', async () => {
  const { request, fetch, cache } = startWorker()
  expect(request(lessonUrl, { credentials: 'include' })).toBeUndefined()
  expect(request(courseUrl, { credentials: 'same-origin' })).toBeUndefined()
  expect(request(`${origin}/api/learn/app/me/state`)).toBeUndefined()
  expect(request(`${origin}/api/learn/app/me/export`)).toBeUndefined()
  expect(request(`${origin}/api/sites`)).toBeUndefined()
  expect(
    request(`${origin}/pay/00000000-0000-4000-8000-000000000001`, { credentials: 'include' }, true),
  ).toBeUndefined()
  expect(fetch).not.toHaveBeenCalled()

  fetch.mockResolvedValueOnce(Response.json({ title: 'Открытый урок' }))
  await request(lessonUrl)
  fetch.mockResolvedValueOnce(
    Response.json({ units: [{ lessons: [{ id: 'intro', access: 'locked' }] }] }),
  )
  expect((await request(courseUrl))?.status).toBe(200)
  expect(cache.has(lessonUrl)).toBe(false)
})
