// @vitest-environment happy-dom
import { CustomBlockDraft, defaultTheme } from '@averra/schema'
import { cleanup, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { cabinetTestTimeout } from '../learn-app/test-timeout'
import { renderWithRouter } from '../test/render-with-router'
import { CustomBlockScreen } from './CustomBlockScreen'

const siteId = '275e2d57-beea-401f-ba32-10192c3fd5bc'
vi.mock('../use-site', () => ({ useSiteId: () => siteId }))
vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  getRouteApi: () => ({ useParams: () => ({ key: 'le-hero' }) }),
}))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const draft = CustomBlockDraft.parse({
  key: 'le-hero',
  title: 'Первый экран',
  description: 'Свой первый экран с заголовком h1',
  category: 'about',
  fields: [{ type: 'text', name: 'title', label: 'Заголовок', required: true }],
  template: '<section class="hero"><h1>{{ title | accent }}</h1></section>',
  css: '.hero { padding: 2rem }',
  example: { title: 'Привет, я *Лера*' },
})

// Как в редакторе, «Теме» и «Шапке»: предпросмотр начинается с десктопа, на узком экране — с телефона
it.each([
  [false, 'Десктоп'],
  [true, 'Телефон'],
])(
  'экран своего блока: узкий экран — %s, предпросмотр — «%s»',
  {
    timeout: cabinetTestTimeout,
  },
  async (narrow, device) => {
    vi.stubGlobal('matchMedia', (media: string) => ({
      media,
      matches: narrow && media.includes('width'),
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
    const site = `/api/sites/${siteId}`
    const responses: Record<string, unknown> = {
      [site]: { name: 'Школа', theme: defaultTheme, access: 'owner' },
      [`${site}/custom-blocks/le-hero`]: {
        key: 'le-hero',
        draft,
        published: draft,
        unpublished: false,
        createdAt: '2026-12-01T10:00:00.000Z',
        updatedAt: '2026-12-01T10:00:00.000Z',
        publishedAt: '2026-12-01T10:00:00.000Z',
        version: 'v1',
        problems: [],
        usage: [],
      },
      [`${site}/custom-blocks`]: { blocks: [] },
      [`${site}/media`]: { items: [] },
    }
    vi.stubGlobal('fetch', async (input: string | URL) => {
      const body = responses[new URL(input, window.location.origin).pathname]
      return body === undefined ? Response.json({}, { status: 404 }) : Response.json(body)
    })
    await renderWithRouter(<CustomBlockScreen />, '/blocks/le-hero')
    const radio = await screen.findByRole<HTMLInputElement>(
      'radio',
      { name: device, hidden: true },
      { timeout: 15_000 },
    )
    expect(radio.checked).toBe(true)
  },
)
