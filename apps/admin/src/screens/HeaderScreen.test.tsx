// @vitest-environment happy-dom
import { defaultFooter, defaultHeader, defaultTheme, type Header } from '@averra/schema'
import { cleanup, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cabinetTestTimeout } from '../learn-app/test-timeout'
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

/** Экран «Шапка и подвал» на подменённом API: роль — из ответа о сайте, шапка — из аргумента */
async function renderHeader(access: 'owner' | 'client', header: HeaderState) {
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
  vi.stubGlobal('fetch', async (input: string | URL) => {
    const body = responses[new URL(input, window.location.origin).pathname]
    return body === undefined ? Response.json({}, { status: 404 }) : Response.json(body)
  })
  await renderWithRouter(<HeaderScreen />, '/header')
  // Под нагрузкой (pnpm check) экран с предпросмотром грузится дольше секунды по умолчанию
  await screen.findByRole('tab', { name: 'Подвал' }, { timeout: 15_000 })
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
