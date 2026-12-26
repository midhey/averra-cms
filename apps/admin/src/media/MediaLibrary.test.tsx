// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { renderWithRouter } from '../test/render-with-router'
import { ConfirmProvider } from '../ui/Confirm'
import { MediaLibrary, MediaUsage } from './MediaLibrary'

const siteId = '9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d'

function image(id: string, originalName: string) {
  return {
    id,
    originalName,
    mimeType: 'image/png',
    width: 240,
    height: 80,
    size: 2048,
    alt: '',
    createdAt: '2026-10-20T12:00:00.000Z',
    variants: [{ format: 'png', width: 240, height: 80, size: 2048, url: `/api/media/${id}` }],
    usage: [],
  }
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function mount(names: string[]) {
  let items = names.map((name, index) => image(`m${index}`, name))
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string | URL, init?: RequestInit) => {
      const path = new URL(String(input), window.location.origin).pathname
      if (path === `/api/sites/${siteId}/media`) return Response.json({ items, maxBytes: 1024 })
      if (init?.method === 'DELETE') {
        items = items.filter((item) => !path.endsWith(`/${item.id}`))
        return new Response(null, { status: 204 })
      }
      if (path === `/api/sites/${siteId}`) return Response.json({ access: 'owner' })
      throw new Error(`Неизвестный маршрут ${path}`)
    }),
  )
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={queryClient}>
      <ConfirmProvider>
        <MediaLibrary siteId={siteId} canDelete />
      </ConfirmProvider>
    </QueryClientProvider>,
  )
}

async function removeImage(name: RegExp) {
  fireEvent.click(await screen.findByRole('button', { name }))
  const dialog = await screen.findByRole('alertdialog')
  fireEvent.click(within(dialog).getByRole('button', { name: 'Удалить картинку' }))
}

it('после удаления картинки фокус — на «Удалить» соседней, а в пустой медиатеке — на загрузку', async () => {
  mount(['first.png', 'second.png'])
  await removeImage(/^Удалить .*first\.png/)
  await screen.findByText('Картинка «first.png» удалена')
  // Карточка ушла из сетки, фокус не на body: на соседней карточке
  await waitFor(() =>
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: /^Удалить .*second\.png/ }),
    ),
  )

  await removeImage(/^Удалить .*second\.png/)
  await screen.findByText('Картинка «second.png» удалена')
  await waitFor(() =>
    expect(document.activeElement).toBe(screen.getByLabelText('Загрузить картинку')),
  )
})

it.each([true, false])(
  'шаблон записи — ссылкой, только если его можно править: %s',
  async (template) => {
    await renderWithRouter(
      <MediaUsage
        usage={[
          { kind: 'page', slug: 'o-nas', title: 'О нас', state: 'published' },
          { kind: 'page', slug: '-uslugi', title: 'Услуги', state: 'published' },
        ]}
        links={{ header: false, seo: false, block: false, template }}
      />,
    )
    expect(screen.getByRole('link', { name: /О нас/ })).toBeTruthy()
    expect(screen.getByText(/Услуги/)).toBeTruthy()
    expect(screen.queryAllByRole('link', { name: /Услуги/ })).toHaveLength(template ? 1 : 0)
  },
)
