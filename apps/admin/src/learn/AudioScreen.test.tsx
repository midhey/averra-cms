// @vitest-environment happy-dom

import { DRAFT_CHANGED_CODE, LearnAudioSettings, settingsVersion } from '@averra/schema'
import { cleanup, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { renderWithRouter } from '../test/render-with-router'
import { AudioScreen } from './AudioScreen'

const siteId = '275e2d57-beea-401f-ba32-10192c3fd5bc'
const computerId = '275e2d57-beea-401f-ba32-10192c3fd5bd'
vi.mock('../use-site', () => ({ useSiteId: () => siteId, useSitePageTitle: () => undefined }))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const base = `/api/sites/${siteId}/learn/audio`
const ready = {
  state: 'ready',
  installed: true,
  cpus: 2,
  memoryGb: 4,
  freeDiskGb: 18,
  problems: [],
  trialMs: 2100,
  checkedAt: new Date().toISOString(),
}

/** API озвучки в памяти: экран читает его и пишет в него */
function fakeApi(over: Record<string, unknown> = {}) {
  const state = {
    settings: { voice: 'af_heart', speed: 1, enabled: true } as LearnAudioSettings,
    engine: 'computer',
    server: ready as unknown,
    computers: [
      { id: computerId, name: 'Озвучка: ПК', createdAt: new Date().toISOString() },
    ] as object[],
    checks: 0,
  }
  vi.stubGlobal('fetch', async (input: string | URL, init: RequestInit) => {
    const path = new URL(input, window.location.origin).pathname
    switch (path) {
      case base:
        return Response.json({
          settings: state.settings,
          engine: state.engine,
          queued: 3,
          total: 4,
          ready: 1,
          workers: [],
          failed: { total: 0, phrases: [] },
          courses: [{ slug: 'english', title: 'Английский', ready: 1, total: 4 }],
          server: state.server,
          ...over,
        })
      case `${base}/settings`: {
        expect(init.method).toBe('PUT')
        const body = JSON.parse(String(init.body))
        const { engine, ...settings } = body
        const saved = { ...state.settings, engine: state.engine }
        const { searchParams } = new URL(input, window.location.origin)
        if (searchParams.get('version') !== settingsVersion(saved, Object.keys(body))) {
          return Response.json(
            { error: { code: DRAFT_CHANGED_CODE, message: 'Настройки изменили', issues: [] } },
            { status: 409 },
          )
        }
        state.settings = LearnAudioSettings.parse(settings)
        state.engine = engine ?? state.engine
        return Response.json({ ...settings, engine: state.engine })
      }
      case `${base}/server/check`:
        state.checks++
        return Response.json(state.server, { status: 202 })
      case `${base}/pairing`:
        expect(init.method).toBe('POST')
        return Response.json(
          { code: 'ABCD-2345', expiresAt: new Date().toISOString() },
          { status: 201 },
        )
      case `${base}/computers`:
        return Response.json(state.computers)
      case `${base}/computers/${computerId}`:
        expect(init.method).toBe('DELETE')
        state.computers = []
        return new Response(null, { status: 204 })
      default:
        throw new Error(`Неожиданный путь: ${path}`)
    }
  })
  return state
}

it('показывает готовность, сохраняет место, голос и скорость, выключает озвучку сразу', async () => {
  const state = fakeApi()
  await renderWithRouter(<AudioScreen />, '/learn/audio')
  const user = userEvent.setup()
  expect(await screen.findByRole('heading', { name: 'Готово 1 из 4 фраз' })).toBeTruthy()
  expect(screen.getByRole('progressbar', { name: 'Английский' }).getAttribute('value')).toBe('1')
  expect(screen.getByText('1 из 4')).toBeTruthy()
  expect(
    screen.getByText(/2 ядра, 4 ГБ памяти, свободно 18 ГБ\. Пробная фраза заняла 2,1/),
  ).toBeTruthy()

  await user.click(screen.getByRole('radio', { name: /^Оба/ }))
  await user.click(screen.getByRole('radio', { name: /^Emma/ }))
  expect(screen.getByText(/Все фразы запишутся заново/)).toBeTruthy()
  await user.clear(screen.getByLabelText('Скорость'))
  await user.type(screen.getByLabelText('Скорость'), '0.85')

  // Переключатель в шапке пишет только себя: правки голоса ждут «Сохранить»
  await user.click(screen.getByRole('checkbox', { name: 'Озвучивать уроки' }))
  expect(await screen.findByRole('heading', { name: 'Озвучка выключена' })).toBeTruthy()
  expect(state.settings).toEqual({ voice: 'af_heart', speed: 1, enabled: false })
  expect(state.engine).toBe('computer')

  const save = screen.getByRole('button', { name: 'Сохранить' })
  await user.click(save)
  expect(await screen.findByText('Настройки сохранены')).toBeTruthy()
  expect(state.settings).toEqual({ voice: 'bf_emma', speed: 0.85, enabled: false })
  expect(state.engine).toBe('both')
  // Правок больше нет: кнопка недоступна, но не disabled — фокус остался на ней
  expect(save.getAttribute('aria-disabled')).toBe('true')
  expect(document.activeElement).toBe(save)
})

it('голос сменили в другом месте: правки не затирают его без спроса', async () => {
  const state = fakeApi()
  await renderWithRouter(<AudioScreen />, '/learn/audio')
  const user = userEvent.setup()
  await user.click(await screen.findByRole('radio', { name: /^Emma/ }))
  state.settings = { ...state.settings, speed: 0.9 }
  await user.click(screen.getByRole('button', { name: 'Сохранить' }))
  await screen.findByText('Настройки изменили')
  expect(state.settings).toMatchObject({ voice: 'af_heart', speed: 0.9 })
  await user.click(screen.getByRole('button', { name: 'Загрузить свежую версию' }))
  await waitFor(() => expect(screen.getByLabelText<HTMLInputElement>('Скорость').value).toBe('0.9'))

  // Включение — одно нажатие: экран показывает свежее и просит нажать ещё раз
  state.settings = { ...state.settings, speed: 1.1 }
  await user.click(screen.getByRole('checkbox', { name: 'Озвучивать уроки' }))
  await screen.findByText(/нажмите ещё раз/)
  expect(state.settings).toMatchObject({ speed: 1.1, enabled: true })
  await user.click(screen.getByRole('checkbox', { name: 'Озвучивать уроки' }))
  await waitFor(() => expect(state.settings).toMatchObject({ speed: 1.1, enabled: false }))
})

it('показывает, какие фразы не записались и почему', async () => {
  fakeApi({
    failed: {
      total: 3,
      phrases: [
        { key: 'a', text: 'Good morning. How are you?', reason: 'long' },
        { key: 'b', text: 'Nice to meet you.', reason: 'failed' },
      ],
    },
  })
  await renderWithRouter(<AudioScreen />, '/learn/audio')
  expect(await screen.findByText('Не записались 3 фразы')).toBeTruthy()
  const items = within(screen.getByRole('list', { name: 'Фразы без записи' }))
    .getAllByRole('listitem')
    .map((item) => item.textContent)
  expect(items).toEqual([
    expect.stringMatching(/^Good morning.*длиннее 2 минут.*Разделите/),
    expect.stringMatching(/^Nice to meet you.*через час/),
  ])
  expect(screen.getByText('И ещё 1 фраза.')).toBeTruthy()
})

it('слабый сервер выбрать нельзя, а проверку можно повторить', async () => {
  const state = fakeApi()
  state.server = { ...ready, state: 'unfit', memoryGb: 2, problems: ['memory'] }
  await renderWithRouter(<AudioScreen />, '/learn/audio')
  const user = userEvent.setup()
  const server = await screen.findByRole<HTMLInputElement>('radio', {
    name: /^Сервер/,
  })
  expect(server.disabled).toBe(true)
  expect(screen.getByRole<HTMLInputElement>('radio', { name: /^Компьютер/ }).checked).toBe(true)
  expect(screen.getByText(/на сервере 2 ГБ, для озвучки нужно 4 ГБ/)).toBeTruthy()
  await user.click(screen.getByRole('button', { name: 'Проверить ещё раз' }))
  expect(state.checks).toBe(1)
})

it('озвучка не установлена: команда для сервера', async () => {
  const state = fakeApi()
  state.server = { ...ready, state: 'missing', installed: false }
  await renderWithRouter(<AudioScreen />, '/learn/audio')
  expect(await screen.findByText('./averra.sh voice on')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Проверить ещё раз' })).toBeNull()
})

it('выдаёт команды для подключения компьютера и отзывает его', async () => {
  fakeApi()
  await renderWithRouter(<AudioScreen />, '/learn/audio')
  const user = userEvent.setup()
  await user.click(await screen.findByRole('button', { name: 'Подключить компьютер' }))
  const dialog = within(await screen.findByRole('dialog', { name: 'Подключить компьютер' }))
  expect(dialog.getByLabelText<HTMLInputElement>('Код привязки').value).toBe('ABCD-2345')
  const download = `irm ${window.location.origin}/api/learn/audio/connector.mjs -OutFile averra-voice.mjs`
  const connect = `node averra-voice.mjs connect ${window.location.origin} --code ABCD-2345`
  expect(dialog.getByLabelText<HTMLInputElement>('Шаг 1. Скачать файл').value).toBe(download)
  expect(dialog.getByLabelText<HTMLInputElement>('Шаг 2. Подключить компьютер').value).toBe(connect)
  await user.click(dialog.getByRole('button', { name: 'Скопировать команду скачивания' }))
  expect(await navigator.clipboard.readText()).toBe(download)
  await user.click(dialog.getByRole('button', { name: 'Скопировать команду подключения' }))
  expect(await navigator.clipboard.readText()).toBe(connect)
  await user.click(dialog.getByText('Закрыть', { selector: 'button' }))
  await user.click(screen.getByRole('button', { name: 'Отозвать доступ «ПК»' }))
  const confirm = within(await screen.findByRole('alertdialog'))
  await user.click(confirm.getByRole('button', { name: 'Отозвать' }))
  await waitFor(() => expect(screen.queryByText('ПК')).toBeNull())
})
