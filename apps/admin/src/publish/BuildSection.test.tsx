// @vitest-environment happy-dom
import { cleanup, screen, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { renderWithRouter } from '../test/render-with-router'
import { BuildSection } from './BuildSection'

const siteId = '275e2d57-beea-401f-ba32-10192c3fd5bc'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

/** Прошлая удачная сборка: на сайте она и осталась */
const liveBuild = {
  id: 'b1',
  status: 'succeeded',
  release: '20261016T080000Z-aaaaaa',
  error: null,
  peakRssBytes: 360 * 2 ** 20,
  requestedAt: '2026-10-16T08:00:00.000Z',
  startedAt: '2026-10-16T08:00:00.000Z',
  finishedAt: '2026-10-16T08:00:02.000Z',
}

/** Упавшая сборка. Уронить настоящий Astro нечем — ответ API о сборке подменён */
const failedBuild = {
  ...liveBuild,
  id: 'b2',
  status: 'failed',
  release: null,
  error: 'Сборка упала (код выхода 1):\n[ERROR] блок «hero» без заголовка',
  finishedAt: '2026-10-16T09:00:00.000Z',
}

async function renderBuild(build: unknown) {
  vi.stubGlobal('fetch', async (input: string | URL) =>
    new URL(input, window.location.origin).pathname === `/api/sites/${siteId}/build`
      ? Response.json(build)
      : Response.json({}, { status: 404 }),
  )
  await renderWithRouter(<BuildSection siteId={siteId} canBuild />, '/settings')
  const section = screen.getByRole('region', { name: 'Сайт на сервере' })
  return { section, alert: await within(section).findByRole('alert') }
}

it('упавшая сборка — причина и память, а на сайте прежняя версия', async () => {
  const { section, alert } = await renderBuild({
    enabled: true,
    live: liveBuild,
    latest: failedBuild,
  })
  expect(alert.textContent).toContain('Последняя сборка упала')
  expect(alert.textContent).toContain('На сайте осталась прежняя версия')
  expect(alert.textContent).toContain('[ERROR] блок «hero» без заголовка')
  // Число и единицу разделяет неразрывный пробел (build-format.ts)
  expect(section.textContent).toContain('сборка заняла 360\u00a0МБ памяти')
})

it('удачная сборка с невыведенным блоком — список причин, а не молчание', async () => {
  vi.stubGlobal('fetch', async (input: string | URL) =>
    new URL(input, window.location.origin).pathname === `/api/sites/${siteId}/build`
      ? Response.json({
          enabled: true,
          live: { ...liveBuild, warnings: ['Страница index, свой блок #b1 не выведен: нет поля'] },
          latest: {
            ...liveBuild,
            warnings: ['Страница index, свой блок #b1 не выведен: нет поля'],
          },
        })
      : Response.json({}, { status: 404 }),
  )
  await renderWithRouter(<BuildSection siteId={siteId} canBuild />, '/settings')
  const section = screen.getByRole('region', { name: 'Сайт на сервере' })
  expect(await within(section).findByText('Не вышло на сайт: 1')).toBeTruthy()
  expect(within(section).getByRole('listitem').textContent).toBe(
    'Страница index, свой блок #b1 не выведен: нет поля',
  )
})

it('удачная сборка без предупреждений — без плашки', async () => {
  vi.stubGlobal('fetch', async (input: string | URL) =>
    new URL(input, window.location.origin).pathname === `/api/sites/${siteId}/build`
      ? Response.json({ enabled: true, live: liveBuild, latest: { ...liveBuild, warnings: [] } })
      : Response.json({}, { status: 404 }),
  )
  await renderWithRouter(<BuildSection siteId={siteId} canBuild />, '/settings')
  const section = screen.getByRole('region', { name: 'Сайт на сервере' })
  expect(await within(section).findByText(/версия, собранная/)).toBeTruthy()
  expect(within(section).queryByText(/Не вышло на сайт/)).toBeNull()
})

it('первая сборка сайта упала — не обещает «прежнюю версию», которой нет', async () => {
  const { section, alert } = await renderBuild({
    enabled: true,
    live: null,
    latest: { ...failedBuild, id: 'b1', error: 'Сборка упала (код выхода 1)', peakRssBytes: null },
  })
  expect(section.textContent).toContain('Сайт ещё не собран')
  expect(alert.textContent).toContain('Последняя сборка упала')
  expect(alert.textContent).toContain('Сайт пока не собран.')
  expect(alert.textContent).not.toContain('прежняя версия')
})
