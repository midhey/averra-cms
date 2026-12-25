// @vitest-environment happy-dom
import { defaultTheme, PageContent } from '@averra/schema'
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { cabinetTestTimeout } from '../learn-app/test-timeout'
import { renderWithRouter } from '../test/render-with-router'
import { SiteScriptScreen } from './SiteScriptScreen'

const siteId = '275e2d57-beea-401f-ba32-10192c3fd5bc'
const base = `/api/sites/${siteId}`
vi.mock('../use-site', () => ({ useSiteId: () => siteId, useSitePageTitle: () => undefined }))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const state = (script: string, version: string) => ({
  draft: { script, origins: [] },
  published: { script: '', origins: [] },
  unpublished: true,
  version,
  problems: [],
})

it('черновик сменили до публикации: код на экране остаётся, свежую версию берут кнопкой', {
  timeout: cabinetTestTimeout,
}, async () => {
  const calls: string[] = []
  let answer = () => Response.json(state('const a = 1', 'v1'))
  vi.stubGlobal('fetch', async (input: string | URL, init?: RequestInit) => {
    const path = new URL(input, window.location.origin).pathname
    const method = init?.method ?? 'GET'
    if (path.startsWith(`${base}/script`)) calls.push(`${method} ${path.slice(base.length)}`)
    if (path === `${base}/script` && method === 'GET') return answer()
    if (path === `${base}/script`) {
      return Response.json(state(JSON.parse(String(init?.body)).script, 'v2'))
    }
    if (path === `${base}/script/publish`) {
      const error = { code: 'draft_changed', message: 'Черновик скрипта изменили', issues: [] }
      return Response.json({ error }, { status: 409 })
    }
    if (path === base) return Response.json({ theme: defaultTheme, name: 'Сайт' })
    if (path === `${base}/pages/index`) {
      return Response.json({ draft: PageContent.parse({ blocks: [] }) })
    }
    if (path === `${base}/media`) return Response.json({ items: [] })
    return Response.json({ blocks: [] })
  })
  await renderWithRouter(<SiteScriptScreen />)
  const code = await screen.findByRole<HTMLTextAreaElement>(
    'textbox',
    { name: 'Скрипт' },
    { timeout: cabinetTestTimeout },
  )
  fireEvent.change(code, { target: { value: 'const mine = 1' } })
  calls.length = 0
  fireEvent.click(screen.getByRole('button', { name: 'Опубликовать' }))
  await screen.findByText(/Черновик скрипта изменили\. Загрузите свежую версию/)
  expect(code.value).toBe('const mine = 1')
  expect(calls).toEqual(['PUT /script', 'POST /script/publish'])

  answer = () => Response.json(state('const colleague = 1', 'v3'))
  fireEvent.click(screen.getByRole('button', { name: 'Загрузить свежую версию' }))
  await waitFor(() => expect(code.value).toBe('const colleague = 1'))
})
