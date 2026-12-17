// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { ProviderSettings } from './ProductsScreen'
import type { SalesSettings } from './sales-api'

const siteId = '275e2d57-beea-401f-ba32-10192c3fd5bc'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('«Сохранить оферту» без правок недоступна, но не disabled, и форму не отправляет', async () => {
  const fetch = vi.fn(async () => Response.json({ ok: true }))
  vi.stubGlobal('fetch', fetch)
  const data = {
    enabled: true,
    environmentKeys: [],
    shopId: '12345',
    test: true,
    notificationUrl: null,
    offerPath: '/oferta/',
  } as unknown as SalesSettings
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={queryClient}>
      <ProviderSettings siteId={siteId} data={data} />
    </QueryClientProvider>,
  )
  const save = screen.getByRole('button', { name: 'Сохранить оферту' }) as HTMLButtonElement
  expect(save.disabled).toBe(false)
  expect(save.getAttribute('aria-disabled')).toBe('true')
  fireEvent.click(save)
  expect(fetch).not.toHaveBeenCalled()

  fireEvent.change(screen.getByRole('textbox', { name: 'Путь к оферте' }), {
    target: { value: '/dogovor/' },
  })
  expect(save.getAttribute('aria-disabled')).toBeNull()
  fireEvent.click(save)
  await waitFor(() => expect(fetch).toHaveBeenCalledOnce())
})
