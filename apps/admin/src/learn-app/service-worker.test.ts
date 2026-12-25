import { runInNewContext } from 'node:vm'
import { expect, it, vi } from 'vitest'
import worker from './service-worker.js?raw'

const origin = 'https://learn.example.test'
const courseUrl = `${origin}/api/learn/app/courses/english`
const lessonUrl = `${courseUrl}/lessons/intro`
const themeUrl = `${origin}/api/learn/app/theme.js`
const logoUrl = `${origin}/api/learn/app/logo/00000000-0000-4000-8000-000000000001`
const badgeUrl = `${origin}/api/learn/app/achievement-image/00000000-0000-4000-8000-000000000002`
const audioPath = `/api/learn/app/audio/${'a'.repeat(64)}`
const shellCache = 'averra-learn-shell-v2'

function startWorker() {
  const cache = new Map<string, Response>()
  const shell = new Map<string, Response>()
  const recordings = new Map<string, Response>()
  const addAll = vi.fn(async (requests: Request[]) => {
    for (const request of requests) shell.set(request.url, new Response(request.url))
  })
  const existing = [
    shellCache,
    'averra-learn-shell-v1',
    'averra-learn-public-v1',
    'averra-learn-fonts-v1',
  ]
  const cacheStorage = {
    open: async (name: string) => {
      const entries =
        name === shellCache ? shell : name === 'averra-learn-audio-v1' ? recordings : cache
      return {
        addAll,
        match: async (request: Request | string) =>
          entries
            .get(typeof request === 'string' ? new URL(request, origin).href : request.url)
            ?.clone(),
        put: async (request: Request, response: Response) => entries.set(request.url, response),
        delete: async (request: Request) => entries.delete(request.url),
        keys: async () => [...entries.keys()].map((url) => new Request(url)),
      }
    },
    keys: async () => existing,
    delete: vi.fn(),
  }
  type LifecycleEvent = { waitUntil: (work: Promise<unknown>) => void }
  type FetchEvent = LifecycleEvent & {
    request: Request
    respondWith: (response: Promise<Response>) => void
  }
  const background: Promise<unknown>[] = []
  const listeners = new Map<string, (event: FetchEvent | LifecycleEvent) => void>()
  const fetch = vi.fn<(request: Request) => Promise<Response>>()
  const skipWaiting = vi.fn()
  const claim = vi.fn()
  const script = worker
    .replace("'__LEARN_VERSION__'", "'v2'")
    .replace("['__LEARN_SHELL__']", "['/learn.html', '/assets/learn.js']")
  runInNewContext(script, {
    Response,
    Headers,
    URL,
    Request: class extends Request {
      constructor(input: string | Request, init?: RequestInit) {
        super(typeof input === 'string' ? new URL(input, origin) : input, init)
      }
    },
    caches: cacheStorage,
    fetch,
    self: {
      location: { origin },
      skipWaiting,
      clients: { claim },
      addEventListener: (type: string, listener: (event: FetchEvent | LifecycleEvent) => void) => {
        listeners.set(type, listener)
      },
    },
  })
  function request(
    url: string,
    init: RequestInit = { credentials: 'omit' },
    navigate = false,
    destination?: RequestDestination,
  ) {
    let response: Promise<Response> | undefined
    const request = new Request(url, init)
    if (navigate) Object.defineProperty(request, 'mode', { value: 'navigate' })
    if (destination) Object.defineProperty(request, 'destination', { value: destination })
    listeners.get('fetch')?.({
      request,
      waitUntil: (work) => background.push(work),
      respondWith: (result) => {
        response = result
      },
    })
    return response
  }
  function lifecycle(type: 'install' | 'activate') {
    let work: Promise<unknown> | undefined
    listeners.get(type)?.({
      waitUntil: (promise) => {
        work = promise
      },
    })
    return work
  }
  return {
    request,
    fetch,
    cache,
    lifecycle,
    addAll,
    skipWaiting,
    claim,
    deleteCache: cacheStorage.delete,
    settle: () => Promise.all(background.splice(0)),
  }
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

it('пропускает загрузку справочника и файлов для поисковиков мимо оболочки кабинета', () => {
  const { request } = startWorker()
  for (const path of ['/grammar', '/grammar/', '/grammar/to-be/', '/robots.txt', '/sitemap.xml']) {
    expect(request(`${origin}${path}`, { credentials: 'same-origin' }, true)).toBeUndefined()
  }
})

it('кеширует звук открытого урока целиком и отдаёт запрошенный диапазон без сети', async () => {
  const { request, fetch, settle } = startWorker()
  fetch.mockResolvedValueOnce(
    Response.json({
      title: 'Открытый урок',
      audio: { urls: { ['a'.repeat(64)]: audioPath, ignored: 'https://other.test/recording.mp3' } },
    }),
  )
  fetch.mockResolvedValueOnce(
    new Response('audio bytes', { headers: { 'Content-Type': 'audio/mpeg' } }),
  )
  expect((await request(lessonUrl))?.status).toBe(200)
  await settle()
  expect(fetch.mock.calls).toHaveLength(2)
  expect(fetch.mock.calls[1]?.[0]).toMatchObject({ url: origin + audioPath, credentials: 'omit' })
  fetch.mockRejectedValue(new Error('Нет сети'))
  const fragment = await request(
    origin + audioPath,
    { headers: { range: 'bytes=0-4' } },
    false,
    'audio',
  )
  expect(fragment?.status).toBe(206)
  expect(fragment?.headers.get('Content-Range')).toBe('bytes 0-4/11')
  expect(await fragment?.text()).toBe('audio')
  expect(fetch).toHaveBeenCalledTimes(2)
})

it('ревалидирует публичный сценарий и картинки без cookie и использует их при сбое сети', async () => {
  const { request, fetch, cache } = startWorker()
  const script = (body: string) =>
    new Response(body, { headers: { 'Content-Type': 'text/javascript' } })
  const getTheme = () => request(themeUrl, { credentials: 'include' }, false, 'script')
  expect(
    request(`${themeUrl}?other=1`, { credentials: 'include' }, false, 'script'),
  ).toBeUndefined()
  expect(request(themeUrl, { credentials: 'same-origin' })).toBeUndefined()
  fetch.mockResolvedValueOnce(script('Первая тема')).mockResolvedValueOnce(script('Новая тема'))
  expect(await (await getTheme())?.text()).toBe('Первая тема')
  expect(await (await getTheme())?.text()).toBe('Новая тема')
  expect(fetch.mock.calls[0]?.[0]).toMatchObject({ credentials: 'omit', cache: 'no-cache' })
  fetch.mockRejectedValueOnce(new Error('Офлайн'))
  expect(await (await getTheme())?.text()).toBe('Новая тема')
  fetch.mockResolvedValueOnce(Response.json({}, { status: 503 }))
  expect(await (await getTheme())?.text()).toBe('Новая тема')

  for (const image of [logoUrl, badgeUrl]) {
    const getImage = () => request(image, { credentials: 'include' }, false, 'image')
    fetch.mockResolvedValueOnce(
      new Response('Изображение', { headers: { 'Content-Type': 'image/svg+xml' } }),
    )
    expect(await (await getImage())?.text()).toBe('Изображение')
    fetch.mockRejectedValueOnce(new Error('Офлайн'))
    expect(await (await getImage())?.text()).toBe('Изображение')
  }

  fetch.mockResolvedValueOnce(Response.json({}, { status: 404 }))
  expect((await getTheme())?.status).toBe(404)
  expect(cache.has(themeUrl)).toBe(false)
  fetch.mockRejectedValueOnce(new Error('Офлайн'))
  await expect(getTheme()).rejects.toThrow('Офлайн')
})

it('собирает оболочку новой версии до активации и сохраняет материалы и шрифты', async () => {
  const { request, fetch, lifecycle, addAll, skipWaiting, claim, deleteCache } = startWorker()
  await lifecycle('install')
  expect(addAll.mock.calls[0]?.[0].map(({ url, cache }) => [url, cache])).toEqual([
    [`${origin}/learn.html`, 'reload'],
    [`${origin}/assets/learn.js`, 'reload'],
  ])
  expect(skipWaiting).toHaveBeenCalledOnce()
  await lifecycle('activate')
  expect(deleteCache.mock.calls).toEqual([['averra-learn-shell-v1']])
  expect(claim).toHaveBeenCalledOnce()
  expect(await (await request(`${origin}/courses/english`, undefined, true))?.text()).toBe(
    `${origin}/learn.html`,
  )
  expect(fetch).not.toHaveBeenCalled()
})

it('заполняет кеш оболочки после очистки, если вкладкой ещё управляет тот же worker', async () => {
  const { request, fetch } = startWorker()
  const navigate = () => request(`${origin}/courses/english`, undefined, true)
  fetch.mockResolvedValueOnce(new Response('Свежая оболочка'))
  expect(await (await navigate())?.text()).toBe('Свежая оболочка')
  expect(fetch.mock.calls[0]?.[0]).toMatchObject({
    url: `${origin}/learn.html`,
    credentials: 'omit',
  })
  expect(await (await navigate())?.text()).toBe('Свежая оболочка')
  expect(fetch).toHaveBeenCalledOnce()
})

it('сверяет кеш с оглавлением и пропускает запросы с cookie и запросы к админке', async () => {
  const { request, fetch, cache } = startWorker()
  expect(request(lessonUrl, { credentials: 'include' })).toBeUndefined()
  expect(request(courseUrl, { credentials: 'same-origin' })).toBeUndefined()
  expect(request(`${origin}/api/learn/app/me/state`)).toBeUndefined()
  expect(request(`${origin}/api/learn/app/me/access`, { credentials: 'include' })).toBeUndefined()
  expect(request(`${origin}/api/learn/app/auth/register`, { method: 'POST' })).toBeUndefined()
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

it('открывает регистрацию из офлайн-оболочки и отправляет запросы входа в сеть', async () => {
  const { request, fetch } = startWorker()
  fetch.mockResolvedValueOnce(new Response('Кабинет'))
  expect(await (await request(`${origin}/register`, undefined, true))?.text()).toBe('Кабинет')
  expect(fetch.mock.calls[0]?.[0]).toMatchObject({
    url: `${origin}/learn.html`,
    credentials: 'omit',
  })
  for (const path of ['request', 'verify', 'register'])
    expect(request(`${origin}/api/learn/app/auth/${path}`, { method: 'POST' })).toBeUndefined()
  expect(fetch).toHaveBeenCalledOnce()
})

it('скачивает материал целиком, если офлайн-копии с такой меткой нет', async () => {
  const { request, fetch, cache } = startWorker()
  // Сервер с меткой: на совпавший If-None-Match отвечает без тела
  let version = '"1"'
  fetch.mockImplementation(async (sent) =>
    sent.headers.get('If-None-Match') === version
      ? new Response(null, { status: 304 })
      : Response.json({ title: `Урок ${version}` }, { headers: { ETag: version } }),
  )
  const open = (tag: string) =>
    request(lessonUrl, { credentials: 'omit', headers: { 'If-None-Match': tag } })

  // Вкладка уже скачала урок до того, как service worker начал её обслуживать
  expect((await open(version))?.status).toBe(200)
  expect(await cache.get(lessonUrl)?.clone().json()).toEqual({ title: 'Урок "1"' })
  // Копия есть — метку проверяет сервер, тело второй раз не скачивается
  expect((await open(version))?.status).toBe(304)

  // Копия осталась от прежней версии урока, а вкладка держит новую
  version = '"2"'
  expect((await open(version))?.status).toBe(200)
  expect(await cache.get(lessonUrl)?.clone().json()).toEqual({ title: 'Урок "2"' })
})
