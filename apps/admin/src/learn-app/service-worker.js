const shellPrefix = 'averra-learn-shell-'
const shellVersion = '__LEARN_VERSION__'
const shellCache = `${shellPrefix}${shellVersion}`
const precache = ['__LEARN_SHELL__']
const publicDataCache = 'averra-learn-public-v1'
const fontsCache = 'averra-learn-fonts-v1'
const audioCache = 'averra-learn-audio-v1'
const themeScript = '/api/learn/app/theme.js'
const imagePath = /^\/api\/learn\/app\/(?:logo|achievement-image|course-cover)\/[a-f0-9-]+$/i
const publicRead =
  /^\/api\/learn\/app\/(?:theme|courses(?:\/[a-z0-9-]+(?:\/placement|\/lessons\/[a-z0-9-]+)?)?)$/
const coursePath = /^\/api\/learn\/app\/courses\/[a-z0-9-]+$/
const audioPath = /^\/api\/learn\/app\/audio\/[a-f0-9]{64}$/
const audioMaterials = /^\/api\/learn\/app\/courses\/[a-z0-9-]+\/(?:lessons\/[a-z0-9-]+|placement)$/

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(shellCache)
      .then((cache) =>
        cache.addAll(
          precache.map((path) => new Request(path, { cache: 'reload', credentials: 'omit' })),
        ),
      )
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith(shellPrefix) && key !== shellCache)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  )
})

async function shellFile(path) {
  const cache = await caches.open(shellCache).catch(() => undefined)
  const request = new Request(path, { cache: 'no-cache', credentials: 'omit' })
  const saved = await cache?.match(request)
  if (saved) return saved
  const response = await fetch(request)
  // Ручное обновление могло очистить кеш, пока этот worker ещё управляет вкладкой.
  if (response.ok && !response.redirected)
    await cache?.put(request, response.clone()).catch(() => {})
  return response
}

async function font(request) {
  const cache = await caches.open(fontsCache).catch(() => undefined)
  const cached = await cache?.match(request)
  if (cached) return cached
  const response = await fetch(request)
  if (response.ok) await cache?.put(request, response.clone()).catch(() => {})
  return response
}

async function audioFile(path) {
  const cache = await caches.open(audioCache).catch(() => undefined)
  const request = new Request(path, { credentials: 'omit' })
  const cached = await cache?.match(request)
  if (cached) return cached
  const response = await fetch(request)
  if (
    response.status === 200 &&
    !response.redirected &&
    ['audio/ogg', 'audio/mpeg'].includes(response.headers.get('Content-Type'))
  )
    await cache?.put(request, response.clone()).catch(() => {})
  return response
}

async function audioResponse(request, path) {
  const response = await audioFile(path)
  const match = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('Range') ?? '')
  const ifRange = request.headers.get('If-Range')
  if (
    response.status !== 200 ||
    !match ||
    !(match[1] || match[2]) ||
    (ifRange && ifRange !== response.headers.get('ETag'))
  )
    return response
  // Cache API хранит полный ответ, а Safari и Chromium могут запрашивать только часть записи.
  const bytes = await response.arrayBuffer()
  const size = bytes.byteLength
  const from = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]))
  const to = match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1
  if (from > to)
    return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } })
  const headers = new Headers(response.headers)
  headers.delete('Content-Encoding')
  headers.set('Content-Range', `bytes ${from}-${to}/${size}`)
  headers.set('Content-Length', String(to - from + 1))
  return new Response(bytes.slice(from, to + 1), { status: 206, headers })
}

async function cacheMaterialAudio(response) {
  if (!response.ok) return
  const { audio } = await response.clone().json()
  const paths = [...new Set(Object.values(audio?.urls ?? {}))].filter((path) =>
    audioPath.test(path),
  )
  for (let from = 0; from < paths.length; from += 4)
    await Promise.allSettled(paths.slice(from, from + 4).map(audioFile))
}

async function refreshCourseCache(cache, path, { units = [], hasPlacement = false } = {}) {
  const open = new Set(
    units.flatMap(({ lessons }) =>
      lessons.filter(({ access }) => access === 'free').map(({ id }) => `${path}/lessons/${id}`),
    ),
  )
  for (const request of await cache.keys()) {
    const { pathname } = new URL(request.url)
    const closedLesson = pathname.startsWith(`${path}/lessons/`) && !open.has(pathname)
    const removedTest = !hasPlacement && pathname === `${path}/placement`
    if (closedLesson || removedTest) await cache.delete(request)
  }
}

/**
 * Вкладка могла скачать материал до того, как worker начал её обслуживать, и повторяет запрос с
 * меткой того ответа. На 304 без тела сохранять для офлайна нечего: если копии с этой меткой нет,
 * просим полный ответ
 */
async function withoutStaleTag(cache, request) {
  const tag = request.headers.get('If-None-Match')
  if (!cache || !tag) return request
  const saved = await cache.match(request).catch(() => undefined)
  if (saved?.headers.get('ETag') === tag) return request
  const headers = new Headers(request.headers)
  headers.delete('If-None-Match')
  return new Request(request, { headers })
}

async function publicData(request, path, contentType = 'application/json') {
  const cache = await caches.open(publicDataCache).catch(() => undefined)
  let response
  try {
    response = await fetch(await withoutStaleTag(cache, request))
  } catch (error) {
    const saved = await cache?.match(request)
    if (saved) return saved
    throw error
  }
  if (!cache) return response
  if (contentType !== 'application/json' && response.status >= 500) {
    return (await cache.match(request)) ?? response
  }
  // Отказ сервера главнее офлайн-копии. Обновлённое оглавление тоже снимает закрытые уроки с кеша.
  if (response.status === 403 || response.status === 404) {
    try {
      if (path === '/api/learn/app/courses') await caches.delete(publicDataCache)
      else if (coursePath.test(path)) await refreshCourseCache(cache, path)
      await cache.delete(request)
    } catch {
      // Даже при недоступном кеше возвращаем отказ сервера.
    }
  } else if (
    response.ok &&
    !response.redirected &&
    response.headers.get('Content-Type')?.startsWith(contentType)
  ) {
    try {
      if (coursePath.test(path))
        await refreshCourseCache(cache, path, await response.clone().json())
      await cache.put(request, response.clone())
    } catch {
      // Если квота исчерпана, читаем свежий ответ как обычно.
    }
  }
  return response
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  const { origin, pathname, search } = new URL(request.url)
  if (request.method !== 'GET' || origin !== self.location.origin) return
  // Статус платежа проверяется с сессией на сервере, даже при навигации из офлайн-кабинета.
  if (pathname.startsWith('/pay/')) return
  // HTML справочника и файлы для поисковиков отдаёт API при каждом переходе.
  if (/^\/(?:grammar(?:\/|$)|sitemap\.xml$|robots\.txt$)/.test(pathname)) return
  if (pathname === '/api' || pathname.startsWith('/api/')) {
    if (search) return
    // Теги script и img на своём домене сами отправляют cookie. Эти ресурсы публичные.
    const isPublic = request.credentials === 'omit'
    const theme = pathname === themeScript && (request.destination === 'script' || isPublic)
    const image = imagePath.test(pathname) && (request.destination === 'image' || isPublic)
    if (audioPath.test(pathname)) {
      event.respondWith(audioResponse(request, pathname))
    } else if (theme || image) {
      const publicRequest = new Request(request, { credentials: 'omit', cache: 'no-cache' })
      event.respondWith(publicData(publicRequest, pathname, theme ? 'text/javascript' : 'image/'))
    } else if (isPublic && publicRead.test(pathname)) {
      const response = publicData(request, pathname)
      if (audioMaterials.test(pathname))
        event.waitUntil(response.then(cacheMaterialAudio).catch(() => {}))
      event.respondWith(response)
    }
    return
  }
  if (precache.includes(pathname)) {
    event.respondWith(shellFile(pathname))
  } else if (pathname.startsWith('/assets/')) {
    if (request.destination === 'font') event.respondWith(font(request))
  } else if (request.mode === 'navigate') {
    event.respondWith(shellFile('/learn.html'))
  }
})
