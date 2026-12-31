// @vitest-environment happy-dom
import {
  defaultFooter,
  defaultHeader,
  defaultTheme,
  type Header,
  LOOK_LOCKED_CODE,
} from '@averra/schema'
import { act, cleanup, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cabinetTestTimeout } from '../learn-app/test-timeout'
import { queryKeys } from '../queries'
import { descriptionOf } from '../test/description'
import { renderWithRouter } from '../test/render-with-router'
import { HeaderScreen } from './HeaderScreen'

const siteId = '275e2d57-beea-401f-ba32-10192c3fd5bc'
vi.mock('../use-site', () => ({ useSiteId: () => siteId }))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

type HeaderState = { draft: Header; published: Header | null }

/** Ответ на запрос теста; undefined — обычное чтение */
type Answer = (method: string, path: string, query: URLSearchParams) => unknown

/** Экран «Шапка и подвал» на подменённом API: роль — из ответа о сайте, шапка — из аргумента */
async function renderHeader(
  access: 'owner' | 'client',
  header: HeaderState,
  answer: Answer = () => undefined,
) {
  const site = `/api/sites/${siteId}`
  const responses: Record<string, unknown> = {
    [site]: { name: 'Школа', theme: defaultTheme, access },
    [`${site}/header`]: {
      ...header,
      unpublished: header.published === null,
      version: 'v1',
      targets: [
        {
          slug: 'index',
          title: 'Главная',
          published: true,
          hideHeader: false,
          hideFooter: false,
          overlay: false,
          blocks: [
            { id: 'benefits', type: 'benefits', label: 'Почему мы', draft: true, published: true },
            { id: 'contact', type: 'form', label: 'Связаться', draft: true, published: true },
          ],
        },
      ],
      contacts: null,
      learnMenu: null,
    },
    [`${site}/footer`]: {
      draft: defaultFooter,
      version: 'f1',
      published: null,
      unpublished: false,
      policy: { slug: 'privacy', published: false },
      consent: { slug: 'consent', published: false },
      cookieSettings: false,
      contacts: null,
    },
    [`${site}/pages`]: [{ slug: 'index', title: 'Главная' }],
    [`${site}/pages/index`]: { draft: { blocks: [] } },
    [`${site}/media`]: { items: [] },
    [`${site}/custom-blocks`]: { blocks: [] },
  }
  vi.stubGlobal('fetch', async (input: string | URL, init?: RequestInit) => {
    const url = new URL(input, window.location.origin)
    const own = await answer(
      init?.method ?? 'GET',
      url.pathname.slice(site.length),
      url.searchParams,
    )
    if (own instanceof Response) return own
    const body = responses[url.pathname]
    return body === undefined ? Response.json({}, { status: 404 }) : Response.json(body)
  })
  const { queryClient } = await renderWithRouter(<HeaderScreen />, '/header')
  // Под нагрузкой (pnpm check) экран с предпросмотром грузится дольше секунды по умолчанию
  await screen.findByRole('tab', { name: 'Подвал' }, { timeout: 15_000 })
  return { responses, site, queryClient }
}

// Выключено само поле, его aria-disabled или вся группа (fieldset disabled — так SegmentedControl)
const disabled = (element: HTMLElement) =>
  (element as HTMLInputElement).disabled ||
  element.getAttribute('aria-disabled') === 'true' ||
  element.closest('fieldset[disabled]') !== null

/**
 * Администратор сайта: роль подменена в ответе API о сайте — экран слушается роли. Сам запрет
 * решает API (header.test.ts): правка вида — 403
 */
it('администратор сайта меняет тексты и ссылки шапки, а вид — только читает', {
  timeout: cabinetTestTimeout,
}, async () => {
  const user = userEvent.setup()
  await renderHeader('client', { draft: defaultHeader, published: null })
  expect(
    screen.getByText(/Раскладку, поведение и вид шапки и подвала меняет владелец/),
  ).toBeTruthy()
  expect(disabled(screen.getByRole('radio', { name: /^Классика/ }))).toBe(true)
  expect(disabled(screen.getByRole('switch', { name: 'Липкая шапка' }))).toBe(true)
  expect(disabled(screen.getByRole('switch', { name: 'Линия под шапкой' }))).toBe(true)
  expect(disabled(screen.getByRole('radio', { name: /^В строке шапки/ }))).toBe(true)
  // Тексты и логотип — его
  expect(disabled(screen.getByRole('radio', { name: 'Текст' }))).toBe(false)
  expect(disabled(screen.getByRole('switch', { name: 'Кнопка в шапке' }))).toBe(false)

  await user.click(screen.getByRole('tab', { name: 'Подвал' }))
  expect(disabled(screen.getByRole('radio', { name: 'Как у страницы' }))).toBe(true)
  expect(disabled(screen.getByRole('textbox', { name: 'Свой текст' }))).toBe(false)
  expect(
    disabled(screen.getByRole('switch', { name: 'Ссылка на согласие на обработку данных' })),
  ).toBe(false)
})

it('«Сохранить» шапки и «Сохранить подвал» выключены, пока правок нет', {
  timeout: cabinetTestTimeout,
}, async () => {
  const user = userEvent.setup()
  await renderHeader('owner', { draft: defaultHeader, published: defaultHeader })
  expect(screen.getByRole('button', { name: 'Сохранить' }).getAttribute('aria-disabled')).toBe(
    'true',
  )
  await user.click(screen.getByRole('tab', { name: 'Подвал' }))
  expect(
    screen.getByRole('button', { name: 'Сохранить подвал' }).getAttribute('aria-disabled'),
  ).toBe('true')
})

it('«Поиск по сайту» сохраняется черновиком, занятый адрес — ошибкой у переключателя', {
  timeout: cabinetTestTimeout,
}, async () => {
  const user = userEvent.setup()
  const message = 'Адрес /search занят страницей «Поиск»: удалите её или смените ей адрес'
  const saved: unknown[] = []
  let body: unknown
  await renderHeader('owner', { draft: defaultHeader, published: null }, (method) => {
    if (method !== 'PUT') return undefined
    saved.push(body)
    return Response.json(
      { error: { code: 'conflict', message, issues: [{ path: 'search', message }] } },
      { status: 409 },
    )
  })
  const send = globalThis.fetch
  vi.stubGlobal('fetch', (input: string | URL, init?: RequestInit) => {
    if (init?.method === 'PUT') body = JSON.parse(String(init.body))
    return send(input, init)
  })

  const search = screen.getByRole('switch', { name: 'Поиск по сайту' })
  expect(descriptionOf(search)).toBe(
    'Лупа в шапке и страница /search. Ищет по страницам и записям, кроме закрытых от поисковиков',
  )
  await user.click(search)
  await user.click(screen.getByRole('button', { name: 'Сохранить' }))

  await waitFor(() => expect(descriptionOf(search)).toContain(message))
  expect(saved).toEqual([expect.objectContaining({ search: true })])
})

describe('подсказка у «Разделов» — о меню шапки на сайте, а не о черновике', () => {
  const menu: Header['menu'] = [
    { label: 'Почему мы', mobileLabel: '', page: 'index', block: 'benefits' },
  ]
  const edited: Header['menu'] = [
    ...menu,
    { label: 'Связаться', mobileLabel: '', page: 'index', block: 'contact' },
  ]
  it.each([
    [
      'меню только в черновике',
      { draft: { ...defaultHeader, menu }, published: null },
      /^Шапка не опубликована — на сайте колонки «Разделы» пока не будет/,
    ],
    [
      'то же меню на сайте',
      { draft: { ...defaultHeader, menu }, published: { ...defaultHeader, menu } },
      /^Те же пункты, что в меню шапки/,
    ],
    [
      'меню поменяли, шапку не опубликовали',
      { draft: { ...defaultHeader, menu: edited }, published: { ...defaultHeader, menu } },
      /правки меню попадут в подвал, когда вы опубликуете шапку$/,
    ],
  ])('%s', { timeout: cabinetTestTimeout }, async (_, header, note) => {
    const user = userEvent.setup()
    await renderHeader('owner', header)
    await user.click(screen.getByRole('tab', { name: 'Подвал' }))
    await user.click(screen.getByRole('radio', { name: /^С колонками/ }))
    const sections = screen.getByRole('switch', { name: 'Разделы — пункты меню шапки' })
    expect(descriptionOf(sections)).toMatch(note)
  })
})

const locked = (message: string) =>
  Response.json({ error: { code: LOOK_LOCKED_CODE, message, issues: [] } }, { status: 403 })

/** Что проверяем одинаково у шапки и подвала: поле, кнопки и черновик, который сохранил владелец */
const parts = [
  {
    part: 'header',
    tab: 'Шапка',
    field: 'Подпись',
    key: 'logoText',
    save: 'Сохранить',
    publish: 'Опубликовать',
    changed: /^Черновик шапки изменили в другом месте.*Загрузите свежую версию/,
    draft: { ...defaultHeader, brand: 'text' as const, logoText: 'Школа' },
    look: { sticky: !defaultHeader.sticky },
    texts: { menu: [{ label: 'Цены', mobileLabel: '', page: 'index' }] },
  },
  {
    part: 'footer',
    tab: 'Подвал',
    field: 'Свой текст',
    key: 'text',
    save: 'Сохранить подвал',
    publish: 'Опубликовать подвал',
    changed: /^Черновик подвала изменили в другом месте.*Загрузите свежую версию/,
    draft: { ...defaultFooter, text: 'Школа' },
    look: { divider: !defaultFooter.divider },
    texts: { copyright: !defaultFooter.copyright },
  },
] as const

describe.each(parts)('владелец меняет вид, администратор сайта — тексты: $part', (item) => {
  const draft = { ...defaultHeader, brand: 'text' as const, logoText: 'Школа' }
  const field = () => screen.getByRole<HTMLTextAreaElement>('textbox', { name: item.field })
  const button = (name: string) => screen.getByRole('button', { name })

  /** Открытый экран с правкой текста; сохранение отвечает «вид сменил владелец» версии v2 */
  async function edited(theirs: object) {
    const user = userEvent.setup()
    const versions: (string | null)[] = []
    const ready = await renderHeader(
      'client',
      { draft, published: draft },
      (method, path, query) => {
        if (method !== 'PUT' || path !== `/${item.part}`) return undefined
        versions.push(query.get('version'))
        if (query.get('version') !== 'v2') return locked('Вид меняет владелец')
        return Response.json({ ...item.draft, draft: item.draft, version: 'v3', unpublished: true })
      },
    )
    const path = `${ready.site}/${item.part}`
    const state = ready.responses[path] as object
    await act(async () => {
      ready.responses[path] = { ...state, draft: item.draft }
      await ready.queryClient.invalidateQueries()
    })
    await user.click(screen.getByRole('tab', { name: item.tab }))
    await waitFor(() => expect(field().value).toBe('Школа'))
    await user.type(field(), '!')
    ready.responses[path] = { ...state, draft: { ...item.draft, ...theirs }, version: 'v2' }
    return { ...ready, user, versions }
  }

  it('сменился только вид — экран берёт его, тексты сохраняются со второго раза', {
    timeout: cabinetTestTimeout,
  }, async () => {
    const { user, versions } = await edited(item.look)
    await user.click(button(item.save))
    expect(await screen.findByText(/^Вид изменил владелец/)).toBeTruthy()
    expect(field().value).toBe('Школа!')
    await user.click(button(item.save))
    await waitFor(() => expect(versions).toHaveLength(2))
    expect(versions[1]).toBe('v2')
  })

  it.each([
    ['черновик перечитан после отказа', false],
    ['черновик обновился на экране до сохранения', true],
  ])(
    'сменились и тексты — обычный конфликт, чужое не затирается: %s',
    {
      timeout: cabinetTestTimeout,
    },
    async (_, refetched) => {
      const { user, versions, queryClient } = await edited({ ...item.look, ...item.texts })
      if (refetched) {
        await act(() => queryClient.invalidateQueries({ queryKey: queryKeys[item.part](siteId) }))
      }
      await user.click(button(item.save))
      expect(await screen.findByText(item.changed)).toBeTruthy()
      expect(button('Загрузить свежую версию')).toBeTruthy()
      expect(field().value).toBe('Школа!')
      // Повтор без решения человека не уходит с новой версией
      await user.click(button(item.save))
      await waitFor(() => expect(versions).toHaveLength(2))
      expect(versions).not.toContain('v2')
    },
  )

  it('публикацию отклонили — на экране причина из ответа API, форма прежняя', {
    timeout: cabinetTestTimeout,
  }, async () => {
    const user = userEvent.setup()
    const { responses, site, queryClient } = await renderHeader(
      'client',
      { draft, published: null },
      (method, path) =>
        method === 'POST' && path === `/${item.part}/publish`
          ? locked('Опубликовать его может владелец установки')
          : undefined,
    )
    const path = `${site}/${item.part}`
    await act(async () => {
      responses[path] = { ...(responses[path] as object), draft: item.draft, unpublished: true }
      await queryClient.invalidateQueries()
    })
    await user.click(screen.getByRole('tab', { name: item.tab }))
    await waitFor(() => expect(field().value).toBe('Школа'))
    await user.click(button(item.publish))
    expect(await screen.findByText(/Опубликовать его может владелец установки/)).toBeTruthy()
    expect(screen.queryByText(/^Вид изменил владелец/)).toBeNull()
  })

  it('во время сохранения вернули прежний текст: он остаётся правкой', {
    timeout: cabinetTestTimeout,
  }, async () => {
    const user = userEvent.setup()
    const reply = Promise.withResolvers<Response>()
    await renderHeader('owner', { draft, published: draft }, (method, path) => {
      if (path !== `/${item.part}`) return
      if (method === 'PUT') return reply.promise
      if (item.part === 'footer')
        return Response.json({
          draft: item.draft,
          version: 'v1',
          published: null,
          unpublished: true,
          policy: { slug: 'privacy', published: false },
          consent: { slug: 'consent', published: false },
          cookieSettings: false,
          contacts: null,
        })
    })
    await user.click(screen.getByRole('tab', { name: item.tab }))
    expect(field().value).toBe('Школа')
    await user.clear(field())
    await user.type(field(), 'Курсы')
    await user.click(button(item.save))
    await user.clear(field())
    await user.type(field(), 'Школа')
    reply.resolve(
      Response.json({
        draft: { ...item.draft, [item.key]: 'Курсы' },
        version: 'v2',
        unpublished: true,
      }),
    )
    await waitFor(() => expect(button(item.save).getAttribute('aria-busy')).toBeNull())
    expect(field().value).toBe('Школа')
    expect(disabled(button(item.save))).toBe(false)
  })

  it('вернули версию из истории и набрали прежний текст — на сайт идёт набранное', {
    timeout: cabinetTestTimeout,
  }, async () => {
    const user = userEvent.setup()
    const requests: [string, string | null][] = []
    const ready = await renderHeader(
      'owner',
      { draft, published: draft },
      async (method, own, query) => {
        if (own === `/${item.part}/revisions`)
          return Response.json([
            {
              id: 'c0000000-0000-4000-8000-000000000001',
              version: 1,
              current: false,
              publishedAt: '2026-11-15T12:00:00Z',
              author: null,
            },
          ])
        if (method === 'POST' && own.endsWith('/restore')) {
          serve({ draft: { ...item.draft, [item.key]: 'Курсы' }, version: 'v2' })
          return Response.json({})
        }
        if (method === 'GET' || !own.startsWith(`/${item.part}`)) return undefined
        requests.push([`${method} ${own}`, query.get('version')])
        return Response.json(serve({ draft: item.draft, version: 'v3' }))
      },
    )
    const path = `${ready.site}/${item.part}`
    const serve = (state: object) => {
      ready.responses[path] = { ...(ready.responses[path] as object), unpublished: true, ...state }
      return ready.responses[path]
    }
    serve({ draft: item.draft, version: 'v1' })
    await act(() => ready.queryClient.invalidateQueries())
    await user.click(screen.getByRole('tab', { name: item.tab }))
    await waitFor(() => expect(field().value).toBe('Школа'))
    await user.click(button('История'))
    await user.click(await screen.findByRole('button', { name: /Версия 1/ }))
    await user.click(button('Вернуть в черновик'))
    await waitFor(() => expect(field().value).toBe('Курсы'))
    await user.clear(field())
    await user.type(field(), 'Школа')
    await user.click(button(item.publish))
    await waitFor(() =>
      expect(requests).toEqual([
        [`PUT /${item.part}`, 'v2'],
        [`POST /${item.part}/publish`, 'v3'],
      ]),
    )
  })

  it('пока возвращается версия из истории, поля правок не принимают', {
    timeout: cabinetTestTimeout,
  }, async () => {
    const user = userEvent.setup()
    let finish = () => {}
    const restored = new Promise<void>((resolve) => {
      finish = resolve
    })
    const revision = {
      id: 'c0000000-0000-4000-8000-000000000001',
      version: 1,
      current: false,
      publishedAt: '2026-11-15T12:00:00Z',
      author: null,
    }
    const { responses, site, queryClient } = await renderHeader(
      'owner',
      { draft, published: draft },
      async (method, path) => {
        if (path === `/${item.part}/revisions`) return Response.json([revision])
        if (method !== 'POST' || !path.endsWith('/restore')) return undefined
        await restored
        return Response.json({})
      },
    )
    const path = `${site}/${item.part}`
    await act(async () => {
      responses[path] = { ...(responses[path] as object), draft: item.draft }
      await queryClient.invalidateQueries()
    })
    await user.click(screen.getByRole('tab', { name: item.tab }))
    await waitFor(() => expect(field().value).toBe('Школа'))
    await user.click(button('История'))
    await user.click(await screen.findByRole('button', { name: /Версия 1/ }))
    expect(field().closest('[inert]')).toBeNull()
    await user.click(button('Вернуть в черновик'))
    await waitFor(() => expect(field().closest('[inert]')).toBeTruthy())
    // Кнопка, на которой фокус, остаётся доступной
    expect(button('Вернуть в черновик').closest('[inert]')).toBeNull()
    finish()
    await waitFor(() => expect(field().closest('[inert]')).toBeNull())
  })
})
