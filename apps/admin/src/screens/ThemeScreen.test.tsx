// @vitest-environment happy-dom
import {
  defaultTheme,
  defaultThemePalette,
  demoPage,
  PageContent,
  type Theme,
  ThemeInput,
  themePresets,
} from '@averra/schema'
import { cleanup, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { cabinetTestTimeout } from '../learn-app/test-timeout'
import { renderWithRouter } from '../test/render-with-router'
import { ThemeScreen } from './ThemeScreen'

const siteId = '275e2d57-beea-401f-ba32-10192c3fd5bc'
vi.mock('../use-site', () => ({ useSiteId: () => siteId }))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('сохраняет собственную палитру темы и сбрасывает её к умолчанию', {
  timeout: cabinetTestTimeout,
}, async () => {
  let draft = defaultTheme
  const writes: Theme[] = []
  const site = `/api/sites/${siteId}`
  vi.stubGlobal('fetch', async (input: string | URL, init?: RequestInit) => {
    switch (new URL(input, window.location.origin).pathname) {
      case site:
        return Response.json({ name: 'Школа', theme: defaultTheme, access: 'owner' })
      case `${site}/theme`:
        if (init?.method === 'PUT') {
          draft = ThemeInput.parse(JSON.parse(String(init.body)))
          writes.push(draft)
        }
        return Response.json({ draft, published: defaultTheme, unpublished: !!draft.palette })
      case `${site}/pages`:
        return Response.json([{ slug: 'index', title: 'Главная' }])
      case `${site}/pages/index`:
        return Response.json({ draft: { blocks: [] } })
      case `${site}/media`:
        return Response.json({ items: [] })
      case `${site}/custom-blocks`:
        return Response.json({ blocks: [] })
      default:
        return Response.json({}, { status: 404 })
    }
  })

  const user = userEvent.setup()
  await renderWithRouter(<ThemeScreen />)
  // Под нагрузкой (pnpm check) экран темы грузится дольше секунды по умолчанию
  await user.click(await screen.findByText('Палитра стикеров и уровней', {}, { timeout: 15_000 }))
  const sticker = screen.getByRole<HTMLInputElement>('textbox', { name: 'Стикер 1' })
  expect(sticker.value).toBe(defaultThemePalette.stickers[0])
  expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Уровень C2' }).value).toBe(
    defaultThemePalette.levels[5],
  )
  const save = screen.getByRole('button', { name: 'Сохранить' })
  expect(save.getAttribute('aria-disabled')).toBe('true')
  await user.clear(sticker)
  await user.type(sticker, '#fedcba')
  await user.click(save)
  await screen.findByText('Тема сохранена. На сайте она появится после публикации')
  expect(writes).toEqual([
    {
      ...defaultTheme,
      palette: {
        ...defaultThemePalette,
        stickers: ['#fedcba', ...defaultThemePalette.stickers.slice(1)],
      },
    },
  ])

  await user.click(screen.getByRole('button', { name: 'Сбросить к умолчанию' }))
  expect(sticker.value).toBe(defaultThemePalette.stickers[0])
  await user.click(save)
  await screen.findByText('Тема сохранена. На сайте она появится после публикации')
  expect(writes[1]).toEqual(defaultTheme)
})

it('не затирает правку, набранную, пока шло сохранение', {
  timeout: cabinetTestTimeout,
}, async () => {
  let draft = defaultTheme
  let answer: () => void = () => {}
  const site = `/api/sites/${siteId}`
  vi.stubGlobal('fetch', async (input: string | URL, init?: RequestInit) => {
    switch (new URL(input, window.location.origin).pathname) {
      case site:
        return Response.json({ name: 'Школа', theme: defaultTheme, access: 'owner' })
      case `${site}/theme`:
        if (init?.method === 'PUT') {
          draft = ThemeInput.parse(JSON.parse(String(init.body)))
          // Ответ задерживается: человек продолжает печатать
          await new Promise<void>((resolve) => {
            answer = resolve
          })
        }
        return Response.json({ draft, published: defaultTheme, unpublished: !!draft.palette })
      case `${site}/pages`:
        return Response.json([{ slug: 'index', title: 'Главная' }])
      case `${site}/pages/index`:
        return Response.json({ draft: { blocks: [] } })
      case `${site}/media`:
        return Response.json({ items: [] })
      case `${site}/custom-blocks`:
        return Response.json({ blocks: [] })
      default:
        return Response.json({}, { status: 404 })
    }
  })

  const user = userEvent.setup()
  await renderWithRouter(<ThemeScreen />)
  await user.click(await screen.findByText('Палитра стикеров и уровней', {}, { timeout: 15_000 }))
  const first = screen.getByRole<HTMLInputElement>('textbox', { name: 'Стикер 1' })
  const second = screen.getByRole<HTMLInputElement>('textbox', { name: 'Стикер 2' })
  await user.clear(first)
  await user.type(first, '#fedcba')
  await user.click(screen.getByRole('button', { name: 'Сохранить' }))
  await vi.waitFor(() => expect(draft.palette).toBeDefined())
  // Пока запрос идёт, правим второй стикер
  await user.clear(second)
  await user.type(second, '#abcdef')
  answer()
  await screen.findByText('Тема сохранена. На сайте она появится после публикации')
  expect(first.value).toBe('#fedcba')
  expect(second.value).toBe('#abcdef')
  // Вторая правка ещё не сохранена: кнопка снова доступна
  expect(screen.getByRole('button', { name: 'Сохранить' }).getAttribute('aria-disabled')).toBeNull()
})

it('сохраняет со своей версией черновика; чужая правка — 409 и «Загрузить свежую версию»', {
  timeout: cabinetTestTimeout,
}, async () => {
  const fresh = { ...defaultTheme, radius: 'large' as const }
  let server = { draft: defaultTheme, version: 'v1' }
  let load = () => {}
  let loading: Promise<void> | undefined
  const versions: (string | null)[] = []
  const site = `/api/sites/${siteId}`
  vi.stubGlobal('fetch', async (input: string | URL, init?: RequestInit) => {
    const url = new URL(input, window.location.origin)
    switch (url.pathname) {
      case site:
        return Response.json({ name: 'Школа', theme: defaultTheme, access: 'owner' })
      case `${site}/theme`:
        if (init?.method === 'PUT') {
          versions.push(url.searchParams.get('version'))
          // Пока экран был открыт, черновик сохранили в другом месте
          server = { draft: fresh, version: 'v2' }
          return Response.json(
            { error: { code: 'draft_changed', message: 'Черновик темы изменили', issues: [] } },
            { status: 409 },
          )
        }
        await loading
        return Response.json({ ...server, published: defaultTheme, unpublished: true })
      case `${site}/pages`:
        return Response.json([{ slug: 'index', title: 'Главная' }])
      case `${site}/pages/index`:
        return Response.json({ draft: { blocks: [] } })
      case `${site}/media`:
        return Response.json({ items: [] })
      case `${site}/custom-blocks`:
        return Response.json({ blocks: [] })
      default:
        return Response.json({}, { status: 404 })
    }
  })

  const user = userEvent.setup()
  await renderWithRouter(<ThemeScreen />)
  await user.click(await screen.findByText('Палитра стикеров и уровней', {}, { timeout: 15_000 }))
  const sticker = screen.getByRole<HTMLInputElement>('textbox', { name: 'Стикер 1' })
  await user.clear(sticker)
  await user.type(sticker, '#fedcba')
  loading = new Promise((resolve) => {
    load = resolve
  })
  await user.click(screen.getByRole('button', { name: 'Сохранить' }))
  await user.click(await screen.findByRole('button', { name: 'Загрузить свежую версию' }))
  // Черновик сейчас заменит форму: набранное за это время пропало бы, поэтому поля закрыты
  await waitFor(() => expect(sticker.closest('[inert]')).toBeTruthy())
  load()
  await screen.findByText('Загружена свежая версия черновика')
  expect(sticker.closest('[inert]')).toBeNull()
  expect(versions).toEqual(['v1'])
  expect(sticker.value).toBe(defaultThemePalette.stickers[0])
  expect(screen.getByRole('button', { name: 'Сохранить' }).getAttribute('aria-disabled')).toBe(
    'true',
  )
})

it('предупреждает, что редактор страницы показывает тему, которая сейчас на сайте', {
  timeout: cabinetTestTimeout,
}, async () => {
  const site = `/api/sites/${siteId}`
  vi.stubGlobal('fetch', async (input: string | URL) => {
    switch (new URL(input, window.location.origin).pathname) {
      case site:
        return Response.json({ name: 'Школа', theme: defaultTheme, access: 'owner' })
      case `${site}/theme`:
        return Response.json({
          draft: { ...defaultTheme, radius: 'large' },
          published: defaultTheme,
          unpublished: true,
        })
      case `${site}/pages`:
        return Response.json([{ slug: 'index', title: 'Главная' }])
      case `${site}/pages/index`:
        return Response.json({ draft: PageContent.parse(demoPage) })
      case `${site}/media`:
        return Response.json({ items: [] })
      case `${site}/custom-blocks`:
        return Response.json({ blocks: [] })
      default:
        return Response.json({}, { status: 404 })
    }
  })
  await renderWithRouter(<ThemeScreen />)
  expect(
    await screen.findByText(
      /Редактор страницы показывает тему, которая сейчас на сайте/,
      {},
      { timeout: 15_000 },
    ),
  ).toBeTruthy()
})

it('акцентный шрифт: выбор уходит в fonts.accent, «Как у заголовков» убирает его из темы', {
  timeout: cabinetTestTimeout,
}, async () => {
  // Сборку шрифта на сайте проверяют tokens, renderer (fonts.test.ts) и site-builder.test.ts:
  // здесь — связка селекта «Акцентный» с полем темы
  let draft = defaultTheme
  const writes: Theme[] = []
  const site = `/api/sites/${siteId}`
  vi.stubGlobal('fetch', async (input: string | URL, init?: RequestInit) => {
    switch (new URL(input, window.location.origin).pathname) {
      case site:
        return Response.json({ name: 'Школа', theme: defaultTheme, access: 'owner' })
      case `${site}/theme`:
        if (init?.method === 'PUT') {
          draft = ThemeInput.parse(JSON.parse(String(init.body)))
          writes.push(draft)
        }
        return Response.json({ draft, published: defaultTheme, unpublished: true })
      case `${site}/pages`:
        return Response.json([{ slug: 'index', title: 'Главная' }])
      case `${site}/pages/index`:
        return Response.json({ draft: { blocks: [] } })
      case `${site}/media`:
        return Response.json({ items: [] })
      case `${site}/custom-blocks`:
        return Response.json({ blocks: [] })
      default:
        return Response.json({}, { status: 404 })
    }
  })

  const user = userEvent.setup()
  await renderWithRouter(<ThemeScreen />)
  const accent = await screen.findByRole<HTMLSelectElement>(
    'combobox',
    { name: 'Акцентный' },
    { timeout: 15_000 },
  )
  expect(accent.value).toBe('')
  const save = screen.getByRole('button', { name: 'Сохранить' })

  await user.selectOptions(accent, 'caveat')
  expect(save.getAttribute('aria-disabled')).toBeNull()
  await user.click(save)
  await screen.findByText('Тема сохранена. На сайте она появится после публикации')
  expect(writes.at(-1)?.fonts.accent).toBe('caveat')

  await user.selectOptions(accent, '')
  expect(accent.value).toBe('')
  await user.click(save)
  await vi.waitFor(() => expect(writes).toHaveLength(2))
  expect(writes[1]?.fonts).not.toHaveProperty('accent')
})

it('готовая тема меняет цвета, шрифты заголовков и текста и скругления, остальное не трогает', {
  timeout: cabinetTestTimeout,
}, async () => {
  const own: Theme = ThemeInput.parse({
    ...defaultTheme,
    fonts: { ...defaultTheme.fonts, accent: 'lora', mono: 'golos-text' },
    palette: { ...defaultThemePalette, stickers: defaultThemePalette.stickers.toReversed() },
    focus: '#1f2e25',
    browserColor: 'accent',
    windowCss: '.title { color: var(--color-accent) }',
  })
  let draft = own
  const site = `/api/sites/${siteId}`
  vi.stubGlobal('fetch', async (input: string | URL, init?: RequestInit) => {
    switch (new URL(input, window.location.origin).pathname) {
      case site:
        return Response.json({ name: 'Школа', theme: own, access: 'owner' })
      case `${site}/theme`:
        if (init?.method === 'PUT') draft = ThemeInput.parse(JSON.parse(String(init.body)))
        return Response.json({ draft, published: own, unpublished: draft !== own })
      case `${site}/pages`:
        return Response.json([{ slug: 'index', title: 'Главная' }])
      case `${site}/pages/index`:
        return Response.json({ draft: { blocks: [] } })
      case `${site}/media`:
        return Response.json({ items: [] })
      case `${site}/custom-blocks`:
        return Response.json({ blocks: [] })
      default:
        return Response.json({}, { status: 404 })
    }
  })
  const user = userEvent.setup()
  await renderWithRouter(<ThemeScreen />)
  const warm = await screen.findByRole<HTMLInputElement>(
    'radio',
    { name: 'Тёплая' },
    { timeout: 15_000 },
  )
  await user.click(warm)
  // Карточка выбрана, хотя у темы есть ещё и свои настройки
  expect(warm.checked).toBe(true)
  expect(screen.getByText(/Сейчас — «Тёплая»/)).toBeTruthy()
  await user.click(screen.getByRole('button', { name: 'Сохранить' }))
  await screen.findByText('Тема сохранена. На сайте она появится после публикации')
  const preset = themePresets.find((item) => item.id === 'warm')?.theme
  expect(draft).toEqual({
    ...own,
    colors: preset?.colors,
    fonts: { ...own.fonts, ...preset?.fonts },
    radius: preset?.radius,
  })
})
