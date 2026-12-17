// @vitest-environment happy-dom
import { type InstallationStatus, NO_RELEASE_STATE, type ReleaseState } from '@averra/schema'
import { act, cleanup, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { cabinetTestTimeout } from '../learn-app/test-timeout'
import { renderWithRouter } from '../test/render-with-router'
import { InstallationScreen } from './InstallationScreen'

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

/** Состояние установки на подменённом API: всё в порядке, проверку версий можно запросить */
function status(release: ReleaseState): InstallationStatus {
  return {
    version: '0.6.0',
    checkedAt: new Date().toISOString(),
    db: { up: true, migrations: 20, serviceDatabases: [] },
    backup: { enabled: true, unreadable: false, last: null, lastOk: null },
    update: null,
    updateUnreadable: false,
    release,
    publish: { enabled: true, last: null, failedSites: 0 },
    mail: {
      enabled: true,
      reason: null,
      failedRecent: 0,
      pending: 0,
      failing: 0,
      failingSince: null,
    },
    disk: [],
    problems: [],
  }
}

it('«Проверить снова» ждёт свежую проверку новых версий опросом', {
  timeout: cabinetTestTimeout,
}, async () => {
  // Опрос раз в 3 с: часы подменены, шаг опроса проматывается, а не ждётся
  vi.useFakeTimers({ shouldAdvanceTime: true })
  let requestedAt: string | null = null
  let polls = 0
  vi.stubGlobal('fetch', async (input: string | URL, init?: RequestInit) => {
    const path = new URL(input, window.location.origin).pathname
    if (path === '/api/status/check-update' && init?.method === 'POST') {
      requestedAt = new Date().toISOString()
      return Response.json({ requestedAt, message: 'Проверяю новые версии…' }, { status: 202 })
    }
    if (path !== '/api/status') return Response.json({}, { status: 404 })
    if (requestedAt) polls += 1
    // Сервер закончил проверку не с первого опроса: экран должен дождаться, а не сдаться
    const finished = requestedAt !== null && polls > 1
    return Response.json(
      status({
        ...NO_RELEASE_STATE,
        mode: 'ready',
        checkAvailable: true,
        checkPending: finished ? null : requestedAt,
        check: {
          checkedAt: finished
            ? new Date(Date.parse(requestedAt ?? '') + 1000).toISOString()
            : '2026-01-01T00:00:00.000Z',
          current: '0.6.0',
          ok: true,
          error: null,
          adminUpdate: true,
          requestsWatched: true,
          checksWatched: true,
        },
      }),
    )
  })

  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  await renderWithRouter(<InstallationScreen />, '/status')
  await user.click(await screen.findByRole('button', { name: 'Проверить снова' }))
  expect(await screen.findByText('Проверяю новые версии…', { exact: true })).toBeTruthy()
  expect(screen.queryByText('Проверка новых версий завершена.')).toBeNull()

  await vi.waitFor(
    async () => {
      await act(() => vi.advanceTimersByTimeAsync(3_100))
      expect(screen.getByText('Проверка новых версий завершена.', { exact: true })).toBeTruthy()
    },
    { timeout: 15_000, interval: 50 },
  )
  expect(polls).toBeGreaterThan(1)
  expect(screen.queryByText('Проверяю новые версии…', { exact: true })).toBeNull()
})
