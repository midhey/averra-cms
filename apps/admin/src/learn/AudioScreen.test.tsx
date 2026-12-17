// @vitest-environment happy-dom

import { LearnAudioSettings } from '@averra/schema'
import { cleanup, screen, within } from '@testing-library/react'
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

it('показывает покрытие, сохраняет голос и выдаёт команду для подключения', async () => {
  let settings: LearnAudioSettings = { voice: 'af_heart', speed: 1, enabled: false }
  let revoked = false
  const base = `/api/sites/${siteId}/learn/audio`
  vi.stubGlobal('fetch', async (input: string | URL, init: RequestInit) => {
    const path = new URL(input, window.location.origin).pathname
    switch (path) {
      case base:
        return Response.json({
          settings,
          queued: 3,
          courses: [{ slug: 'english', title: 'Английский', ready: 1, total: 4 }],
        })
      case `${base}/settings`:
        expect(init.method).toBe('PUT')
        settings = LearnAudioSettings.parse(JSON.parse(String(init.body)))
        return Response.json(settings)
      case `${base}/pairing`:
        expect(init.method).toBe('POST')
        return Response.json(
          { code: 'ABCD-2345', expiresAt: new Date().toISOString() },
          { status: 201 },
        )
      case `${base}/computers`:
        return Response.json(
          revoked
            ? []
            : [{ id: computerId, name: 'Озвучка: ПК', createdAt: new Date().toISOString() }],
        )
      case `${base}/computers/${computerId}`:
        expect(init.method).toBe('DELETE')
        revoked = true
        return new Response(null, { status: 204 })
      default:
        throw new Error(`Неожиданный путь: ${path}`)
    }
  })
  await renderWithRouter(<AudioScreen />, '/learn/audio')
  const user = userEvent.setup()
  expect(
    (await screen.findByRole('progressbar', { name: 'Английский' })).getAttribute('value'),
  ).toBe('1')
  expect(screen.getByText('1 из 4')).toBeTruthy()
  await user.click(screen.getByRole('checkbox', { name: 'Включить озвучку уроков' }))
  await user.selectOptions(screen.getByLabelText('Голос Kokoro'), 'bf_emma')
  await user.clear(screen.getByLabelText('Скорость'))
  await user.type(screen.getByLabelText('Скорость'), '0.85')
  const save = screen.getByRole('button', { name: 'Сохранить' })
  await user.click(save)
  expect(await screen.findByText('Настройки сохранены')).toBeTruthy()
  expect(settings).toEqual({ voice: 'bf_emma', speed: 0.85, enabled: true })
  // Правок больше нет: кнопка недоступна, но не disabled — фокус остался на ней
  expect(save.getAttribute('aria-disabled')).toBe('true')
  expect(document.activeElement).toBe(save)
  await user.click(screen.getByRole('button', { name: 'Подключить компьютер' }))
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
  await user.click(screen.getByRole('button', { name: 'Отозвать доступ «Озвучка: ПК»' }))
  const confirm = within(await screen.findByRole('alertdialog'))
  await user.click(confirm.getByRole('button', { name: 'Отозвать' }))
  expect(await screen.findByText('Подключённых компьютеров пока нет.')).toBeTruthy()
})
