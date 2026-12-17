// @vitest-environment happy-dom
import { defaultFooter, defaultHeader, defaultTheme, PageContent } from '@averra/schema'
import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { renderWithRouter } from '../test/render-with-router'
import { HeaderScreen } from './HeaderScreen'
import { MediaScreen } from './MediaScreen'

const siteId = '275e2d57-beea-401f-ba32-10192c3fd5bc'
const site = `/api/sites/${siteId}`
vi.mock('../use-site', () => ({ useSiteId: () => siteId }))

function respond(endpoints: Record<string, unknown>) {
  vi.stubGlobal('fetch', async (input: string | URL) => {
    const path = new URL(input, window.location.origin).pathname
    if (path === site) return Response.json({ name: 'Сайт', access: 'owner', theme: defaultTheme })
    if (!Object.hasOwn(endpoints, path)) return new Response(null, { status: 404 })
    return Response.json(endpoints[path])
  })
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('фильтрует файлы по имени и учитывает использование даже в черновике', async () => {
  const common = {
    mimeType: 'image/png',
    width: 128,
    height: 128,
    size: 2048,
    createdAt: '2026-11-29T12:00:00.000Z',
    variants: [],
  }
  respond({
    [`${site}/media`]: {
      maxBytes: 10_000_000,
      items: [
        {
          ...common,
          id: 'used',
          originalName: 'Баннер.png',
          usage: [{ kind: 'page', slug: 'offer', title: 'Оферта', state: 'draft' }],
        },
        { ...common, id: 'free', originalName: 'Баннер-2.png', usage: [] },
        { ...common, id: 'other', originalName: 'avatar.png', usage: [] },
      ],
    },
  })
  await renderWithRouter(<MediaScreen />)
  const list = await screen.findByRole('list', { name: 'Картинки сайта' })
  fireEvent.change(screen.getByRole('searchbox', { name: 'Имя файла' }), {
    target: { value: ' БАННЕР ' },
  })
  expect(within(list).queryByText('avatar.png')).toBeNull()
  const usage = screen.getByRole('combobox', { name: 'Использование' })
  fireEvent.change(usage, { target: { value: 'used' } })
  expect(within(list).getByText('Баннер.png')).toBeTruthy()
  expect(within(list).getByRole('link', { name: 'Страница «Оферта» — черновик' })).toBeTruthy()
  expect(within(list).queryByText('Баннер-2.png')).toBeNull()
  fireEvent.change(usage, { target: { value: 'unused' } })
  expect(within(list).queryByText('Баннер.png')).toBeNull()
  expect(within(list).getByText('Баннер-2.png')).toBeTruthy()
})

it('возвращает из мобильного предпросмотра на вкладку и подписывает опубликованный вид', async () => {
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: media.includes('width'),
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
  respond({
    [`${site}/header`]: {
      draft: defaultHeader,
      published: { ...defaultHeader, custom: { key: 'sample-header', props: {} } },
      targets: [],
      contacts: null,
      unpublished: true,
    },
    [`${site}/footer`]: {
      draft: defaultFooter,
      published: defaultFooter,
      unpublished: false,
      policy: { slug: 'policy', published: false },
      consent: { slug: 'consent', published: false },
      cookieSettings: false,
      contacts: null,
    },
    [`${site}/pages/index`]: { draft: PageContent.parse({ blocks: [] }) },
    [`${site}/media`]: { items: [] },
    [`${site}/custom-blocks`]: { blocks: [] },
  })
  await renderWithRouter(<HeaderScreen />)
  expect(await screen.findByRole('button', { name: 'Убрать свою шапку с сайта' })).toBeTruthy()
  const user = userEvent.setup()
  const footer = screen.getByRole('tab', { name: 'Подвал' })
  await user.click(footer)
  expect(screen.getByRole('button', { name: 'Убрать подвал с сайта' })).toBeTruthy()
  const preview = screen.getByRole('button', { name: 'Предпросмотр' })
  await user.click(preview)
  const dialog = await screen.findByRole<HTMLDialogElement>('dialog', {
    name: 'Предпросмотр подвала',
  })
  expect(dialog.open).toBe(true)
  await user.click(within(dialog).getByRole('button', { name: 'К настройкам' }))
  expect(dialog.open).toBe(false)
  expect(document.activeElement).toBe(preview)
  expect(footer.getAttribute('aria-selected')).toBe('true')
})

it('предпросмотр на телефоне возвращает на ту же вкладку — и «Шапка», и «Подвал»', async () => {
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: media.includes('width'),
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
  respond({
    [`${site}/header`]: {
      draft: defaultHeader,
      published: defaultHeader,
      targets: [],
      contacts: null,
      unpublished: false,
    },
    [`${site}/footer`]: {
      draft: defaultFooter,
      published: defaultFooter,
      unpublished: false,
      policy: { slug: 'policy', published: false },
      consent: { slug: 'consent', published: false },
      cookieSettings: false,
      contacts: null,
    },
    [`${site}/pages/index`]: { draft: PageContent.parse({ blocks: [] }) },
    [`${site}/media`]: { items: [] },
    [`${site}/custom-blocks`]: { blocks: [] },
  })
  await renderWithRouter(<HeaderScreen />)
  const user = userEvent.setup()
  const preview = await screen.findByRole('button', { name: 'Предпросмотр' })
  for (const [tab, label] of [
    ['Шапка', 'Предпросмотр шапки'],
    ['Подвал', 'Предпросмотр подвала'],
  ] as const) {
    const fieldTab = screen.getByRole('tab', { name: tab })
    await user.click(fieldTab)
    await user.click(preview)
    const dialog = await screen.findByRole<HTMLDialogElement>('dialog', { name: label })
    expect(dialog.open).toBe(true)
    expect(within(dialog).getByRole('region', { name: label })).toBeTruthy()
    await user.click(within(dialog).getByRole('button', { name: 'К настройкам' }))
    expect(dialog.open).toBe(false)
    expect(document.activeElement).toBe(preview)
    expect(fieldTab.getAttribute('aria-selected')).toBe('true')
  }
})
