// @vitest-environment happy-dom
import { SiteSettings } from '@averra/schema'
import { cleanup, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Suspense } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { renderWithRouter } from '../test/render-with-router'
import { VerificationSection } from './SeoSections'
import type { SettingsView } from './use-settings-form'

const siteId = '275e2d57-beea-401f-ba32-10192c3fd5bc'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('карточка SEO не затирает правку, набранную, пока шло сохранение', async () => {
  let view = {
    settings: SiteSettings.parse({ name: 'Школа' }),
    installationUrl: null,
    url: null,
  } as unknown as SettingsView
  let answer: () => void = () => {}
  vi.stubGlobal('fetch', async (_input: string | URL, init?: RequestInit) => {
    if (init?.method === 'PATCH') {
      const patch = JSON.parse(String(init.body))
      view = { ...view, settings: { ...view.settings, ...patch } }
      // Ответ задерживается: человек продолжает печатать
      await new Promise<void>((resolve) => {
        answer = resolve
      })
    }
    return Response.json(view)
  })
  const user = userEvent.setup()
  await renderWithRouter(
    <Suspense>
      <VerificationSection siteId={siteId} view={view} />
    </Suspense>,
  )
  const yandex = await screen.findByLabelText('Яндекс Вебмастер')
  const google = screen.getByLabelText<HTMLInputElement>('Google Search Console')
  await user.type(yandex, 'abc123')
  await user.click(screen.getByRole('button', { name: 'Сохранить' }))
  await vi.waitFor(() => expect(view.settings.verification.yandex).toBe('abc123'))
  await user.type(google, 'xyz789')
  answer()
  await screen.findByText(/Коды сохранены/)
  expect((yandex as HTMLInputElement).value).toBe('abc123')
  expect(google.value).toBe('xyz789')
})
