const shellPrefix = 'averra-learn-shell-'
const shellVersion = '__LEARN_VERSION__'
const shellCache = `${shellPrefix}${shellVersion}`
const precache = ['__LEARN_SHELL__']
const publicDataCache = 'averra-learn-public-v1'
const fontsCache = 'averra-learn-fonts-v1'
const themeScript = '/api/learn/app/theme.js'
const imagePath = /^\/api\/learn\/app\/(?:logo|achievement-image)\/[a-f0-9-]+$/i
const publicRead =
  /^\/api\/learn\/app\/(?:theme|courses(?:\/[a-z0-9-]+(?:\/placement|\/lessons\/[a-z0-9-]+)?)?)$/
const coursePath = /^\/api\/learn\/app\/courses\/[a-z0-9-]+$/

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

async function publicData(request, path, contentType = 'application/json') {
  const cache = await caches.open(publicDataCache).catch(() => undefined)
  let response
  try {
    response = await fetch(request)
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
    if (theme || image) {
      const publicRequest = new Request(request, { credentials: 'omit', cache: 'no-cache' })
      event.respondWith(publicData(publicRequest, pathname, theme ? 'text/javascript' : 'image/'))
    } else if (isPublic && publicRead.test(pathname)) {
      event.respondWith(publicData(request, pathname))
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
