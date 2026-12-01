import { afterEach, expect, it, vi } from 'vitest'
import { connectLearnWorker, refreshLearnCabinet } from './worker-update'

afterEach(() => vi.unstubAllGlobals())

function setup(initial: ServiceWorker | null = null) {
  const update = vi
    .fn<ServiceWorkerRegistration['update']>()
    .mockResolvedValue({} as ServiceWorkerRegistration)
  const workers = Object.assign(new EventTarget(), {
    controller: initial,
    register: vi
      .fn<ServiceWorkerContainer['register']>()
      .mockResolvedValue(Object.assign({} as ServiceWorkerRegistration, { update })),
  })
  const onFirstControl = vi.fn()
  const reload = vi.fn()
  const state = { attempt: false, volatile: false }
  let navigate = () => {}
  connectLearnWorker({
    workers,
    onFirstControl,
    reload,
    hasUnsavedWork: () => state.attempt,
    canReload: () => !state.volatile,
    onNavigate: (handler) => {
      navigate = handler
    },
  })
  function change(controller = {} as ServiceWorker) {
    workers.controller = controller
    workers.dispatchEvent(new Event('controllerchange'))
  }
  return { workers, onFirstControl, change, reload, navigate, state, update }
}

it('первое подключение заполняет офлайн-кеш, новая версия обновляет вкладку только один раз', () => {
  const { workers, onFirstControl, change, reload, navigate } = setup()
  expect(workers.register).toHaveBeenCalledWith('/learn-sw.js', { updateViaCache: 'none' })
  change()
  expect(onFirstControl).toHaveBeenCalledOnce()
  expect(reload).not.toHaveBeenCalled()
  change()
  change()
  navigate()
  expect(reload).toHaveBeenCalledOnce()
})

it('ждёт перехода на другую страницу, если открыт незавершённый урок или тест', () => {
  const { state, change, reload, navigate } = setup({} as ServiceWorker)
  state.attempt = true
  change()
  change()
  expect(reload).not.toHaveBeenCalled()
  state.attempt = false
  change()
  expect(reload).not.toHaveBeenCalled()
  navigate()
  navigate()
  expect(reload).toHaveBeenCalledOnce()
})

it('проверяет обновление worker при открытии уже управляемой вкладки', async () => {
  const { update } = setup({} as ServiceWorker)
  await Promise.resolve()
  expect(update).toHaveBeenCalledOnce()
})

it('сохраняет вкладку, пока прогресс можно прочитать только из её памяти', () => {
  const { state, change, reload, navigate } = setup({} as ServiceWorker)
  state.volatile = true
  change()
  navigate()
  expect(reload).not.toHaveBeenCalled()
  state.volatile = false
  navigate()
  expect(reload).toHaveBeenCalledOnce()
})

it('проверяет доступность новой оболочки перед очисткой и сохраняет офлайн-материалы', async () => {
  const unregister = vi.fn(async () => true)
  vi.stubGlobal('navigator', {
    serviceWorker: {
      getRegistration: async () => ({
        active: { scriptURL: 'https://learn.example.test/learn-sw.js' },
        unregister,
      }),
    },
  })
  const remove = vi.fn(async () => true)
  const cacheStorage = {
    keys: async () => ['averra-learn-shell-old', 'averra-learn-public-v1', 'averra-learn-fonts-v1'],
    delete: remove,
  }
  const reload = vi.fn()
  vi.stubGlobal('window', { caches: cacheStorage, location: { reload } })
  vi.stubGlobal('caches', cacheStorage)
  const fetch = vi
    .fn()
    .mockRejectedValueOnce(new Error('Сети нет'))
    .mockResolvedValueOnce(new Response(null, { headers: { 'Content-Type': 'text/html' } }))
  vi.stubGlobal('fetch', fetch)

  await expect(refreshLearnCabinet()).rejects.toThrow('Сети нет')
  expect(unregister).not.toHaveBeenCalled()
  expect(remove).not.toHaveBeenCalled()
  expect(reload).not.toHaveBeenCalled()

  await refreshLearnCabinet()
  expect(fetch).toHaveBeenLastCalledWith('/learn.html', {
    method: 'HEAD',
    credentials: 'omit',
    cache: 'no-cache',
  })
  expect(unregister).toHaveBeenCalledOnce()
  expect(remove.mock.calls).toEqual([['averra-learn-shell-old']])
  expect(reload).toHaveBeenCalledOnce()
})
