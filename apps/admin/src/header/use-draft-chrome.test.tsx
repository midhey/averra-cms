// @vitest-environment happy-dom
import { defaultFooter, defaultHeader, type HeaderTargetPage, PageContent } from '@averra/schema'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useDraftChrome } from './use-draft-chrome'

const siteId = 'd0000000-0000-4000-8000-000000000001'

const target = (slug: string, title: string, publishedTitle: string | null): HeaderTargetPage => ({
  slug,
  title,
  publishedTitle,
  published: publishedTitle !== null,
  hideHeader: false,
  hideFooter: false,
  overlay: false,
  blocks: [],
})

function hook(slug: string, window?: PageContent['window']) {
  vi.stubGlobal('fetch', async (input: string | URL) =>
    String(input).includes('/header')
      ? Response.json({
          draft: defaultHeader,
          published: null,
          unpublished: false,
          version: 'v1',
          targets: [
            target('uslugi', 'Все услуги', 'Услуги'),
            target('uslugi/remont', 'Ремонт', null),
          ],
        })
      : Response.json({
          draft: defaultFooter,
          published: null,
          unpublished: false,
          version: 'v1',
          policy: { slug: 'privacy', published: false },
          consent: { slug: 'consent', published: false },
        }),
  )
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return renderHook(
    () =>
      useDraftChrome({
        siteId,
        siteName: 'Ремонт',
        slug,
        title: 'Ванная',
        homeLabel: 'Начало',
        content: { ...PageContent.parse({ blocks: [] }), window },
        media: {},
        customBlocks: {},
      }),
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    },
  )
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('крошки предпросмотра редактора', () => {
  it('разделы — опубликованные и с заголовком, что на сайте; сама страница — с набранным', async () => {
    const { result } = hook('uslugi/remont/vannaya')
    await waitFor(() => expect(result.current.pending).toBe(false))
    await waitFor(() =>
      expect(result.current.crumbs.map(({ label }) => label)).toEqual([
        'Начало',
        'Услуги',
        'Ванная',
      ]),
    )
  })

  it('у страницы верхнего уровня крошек нет', async () => {
    const { result } = hook('uslugi')
    await waitFor(() => expect(result.current.pending).toBe(false))
    expect(result.current.crumbs).toEqual([])
  })
})
