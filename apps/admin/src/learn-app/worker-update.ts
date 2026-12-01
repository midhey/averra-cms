const workerUrl = '/learn-sw.js'
const shellPrefix = 'averra-learn-shell-'
export const themeScriptUrl = '/api/learn/app/theme.js'

export function connectLearnWorker({
  workers,
  onFirstControl,
  hasUnsavedWork,
  canReload,
  onNavigate,
  reload,
}: {
  workers: Pick<ServiceWorkerContainer, 'controller' | 'addEventListener' | 'register'>
  onFirstControl: () => void
  hasUnsavedWork: () => boolean
  canReload: () => boolean
  onNavigate: (handler: () => void) => void
  reload: () => void
}) {
  let controller = workers.controller
  const alreadyControlled = controller !== null
  let pending = false
  let reloading = false
  function reloadOnce() {
    if (reloading || !canReload()) return
    reloading = true
    reload()
  }
  workers.addEventListener('controllerchange', () => {
    const next = workers.controller
    if (!next || next === controller) return
    const first = controller === null
    controller = next
    if (first) {
      onFirstControl()
      return
    }
    if (pending) return
    pending = true
    if (!hasUnsavedWork()) reloadOnce()
  })
  onNavigate(() => {
    if (pending) reloadOnce()
  })
  void workers
    .register(workerUrl, { updateViaCache: 'none' })
    .then((registration) => {
      // Повторная регистрация с теми же параметрами может вернуть worker без проверки файла.
      if (alreadyControlled) return registration.update()
    })
    .catch(() => {
      // В браузерах с ограниченным хранилищем кабинет остаётся доступен через сеть.
    })
}

export async function refreshLearnCabinet() {
  // Worker пропускает HEAD в сеть, поэтому можно проверить новую оболочку до очистки старой.
  const shell = await fetch('/learn.html', {
    method: 'HEAD',
    cache: 'no-cache',
    credentials: 'omit',
  })
  if (!shell.ok || !shell.headers.get('Content-Type')?.startsWith('text/html')) {
    throw new Error('Не удалось загрузить оболочку кабинета')
  }
  const registration = await navigator.serviceWorker?.getRegistration().catch(() => undefined)
  if (
    registration &&
    [registration.active, registration.waiting, registration.installing].some(
      (worker) => worker && new URL(worker.scriptURL).pathname === workerUrl,
    )
  ) {
    // После очистки новая регистрация должна снова собрать офлайн-оболочку, даже при той же версии.
    await registration.unregister()
  }
  if ('caches' in window) {
    const keys = await caches.keys().catch(() => [])
    await Promise.all(
      keys.filter((key) => key.startsWith(shellPrefix)).map((key) => caches.delete(key)),
    )
  }
  window.location.reload()
}
