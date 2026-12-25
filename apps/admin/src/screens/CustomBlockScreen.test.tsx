// @vitest-environment happy-dom
import { CustomBlockDraft, defaultTheme } from '@averra/schema'
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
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

/** Экран блока, черновик которого меняют со стороны. get — ответ на чтение блока */
function stubBlock(calls: string[], get: () => Promise<Response> | Response) {
  const site = `/api/sites/${siteId}`
  const path = `${site}/custom-blocks/le-hero`
  const conflict = { error: { code: 'draft_changed', message: 'Черновик изменили', issues: [] } }
  const responses: Record<string, unknown> = {
    [site]: { name: 'Школа', theme: defaultTheme, access: 'owner' },
    [`${site}/custom-blocks`]: { blocks: [] },
    [`${path}/revisions`]: [
      { id: 'r1', version: 1, publishedAt: '2026-12-01T10:00:00.000Z', author: null },
    ],
    [`${site}/media`]: { items: [] },
  }
  vi.stubGlobal('fetch', async (input: string | URL, init?: RequestInit) => {
    const at = new URL(input, window.location.origin).pathname
    const method = init?.method ?? 'GET'
    if (at.startsWith(path)) calls.push(`${method} ${at.slice(path.length)}`)
    if (at === path && method === 'GET') return get()
    // Черновик сохранили, но к публикации его уже сменили
    if (at === path && method === 'PUT') {
      return Response.json(blockView(JSON.parse(String(init?.body)), 'v2'))
    }
    if (at === `${path}/publish`) return Response.json(conflict, { status: 409 })
    const body = responses[at]
    return body === undefined ? Response.json({}, { status: 404 }) : Response.json(body)
  })
}

const blockView = (next: unknown, version: string) => ({
  key: 'le-hero',
  draft: next,
  published: draft,
  unpublished: true,
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
  publishedAt: '2026-12-01T10:00:00.000Z',
  version,
  problems: [],
  usage: [],
})

it('черновик сменили до публикации: правки остаются, свежую версию берут кнопкой, поля на это время закрыты', {
  timeout: cabinetTestTimeout,
}, async () => {
  const calls: string[] = []
  let answer: () => Promise<Response> | Response = () => Response.json(blockView(draft, 'v1'))
  stubBlock(calls, () => answer())
  await renderWithRouter(<CustomBlockScreen />, '/blocks/le-hero')
  fireEvent.click(
    await screen.findByRole('tab', { name: 'Основное' }, { timeout: cabinetTestTimeout }),
  )
  const title = () => screen.getByRole<HTMLInputElement>('textbox', { name: /^Название/ })
  fireEvent.change(title(), { target: { value: 'Моя правка' } })
  calls.length = 0
  fireEvent.click(screen.getByRole('button', { name: 'Опубликовать' }))
  await screen.findByText(/Черновик изменили\. Загрузите свежую версию/)
  expect(title().value).toBe('Моя правка')
  expect(calls).toEqual(['PUT ', 'POST /publish'])

  // Загрузить не вышло — об этом сказано, правки на месте
  answer = () => Response.json({}, { status: 502 })
  fireEvent.click(screen.getByRole('button', { name: 'Загрузить свежую версию' }))
  await screen.findByText(/Не удалось загрузить/)
  expect(title().value).toBe('Моя правка')

  fireEvent.click(screen.getByRole('button', { name: 'Опубликовать' }))
  await screen.findByText(/Черновик изменили\. Загрузите свежую версию/)
  const fresh = Promise.withResolvers<Response>()
  answer = () => fresh.promise
  fireEvent.click(screen.getByRole('button', { name: 'Загрузить свежую версию' }))
  await waitFor(() => expect(title().closest('[inert]')).toBeTruthy())
  fresh.resolve(Response.json(blockView({ ...draft, title: 'Правка коллеги' }, 'v3')))
  await waitFor(() => expect(title().value).toBe('Правка коллеги'))
  expect(title().closest('[inert]')).toBeNull()
  expect(screen.getByText('Загружена свежая версия черновика')).toBeTruthy()
})

it('пока версия возвращается из истории, поля блока закрыты', {
  timeout: cabinetTestTimeout,
}, async () => {
  const calls: string[] = []
  stubBlock(calls, () => Response.json(blockView(draft, 'v1')))
  const stubbed = fetch
  const restored = Promise.withResolvers<Response>()
  vi.stubGlobal('fetch', (input: string | URL, init?: RequestInit) =>
    String(input).includes('/restore') ? restored.promise : stubbed(input, init),
  )
  await renderWithRouter(<CustomBlockScreen />, '/blocks/le-hero')
  fireEvent.click(
    await screen.findByRole('tab', { name: 'История' }, { timeout: cabinetTestTimeout }),
  )
  fireEvent.click(await screen.findByRole('button', { name: /Версия 1/ }))
  fireEvent.click(screen.getByRole('button', { name: 'Вернуть в черновик' }))
  // Саму историю не закрываем: с нажатой кнопки ушёл бы фокус
  await waitFor(() =>
    expect(
      screen.getByRole('button', { name: 'Вернуть в черновик' }).getAttribute('aria-disabled'),
    ).toBe('true'),
  )
  expect(screen.getByRole('button', { name: 'Вернуть в черновик' }).closest('[inert]')).toBeNull()
  fireEvent.click(screen.getByRole('tab', { name: 'Основное' }))
  const title = () => screen.getByRole<HTMLInputElement>('textbox', { name: /^Название/ })
  expect(title().closest('[inert]')).toBeTruthy()
  restored.resolve(Response.json(blockView({ ...draft, title: 'Из истории' }, 'v2')))
  await waitFor(() => expect(title().value).toBe('Из истории'))
  expect(title().closest('[inert]')).toBeNull()
})
