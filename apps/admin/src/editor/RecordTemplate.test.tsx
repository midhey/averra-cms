// @vitest-environment happy-dom
import {
  PageContent,
  PORTFOLIO_TYPE_KEY,
  recordPresetFields,
  recordTemplateContent,
  type SiteRecords,
} from '@averra/schema'
import { defaultTheme } from '@averra/tokens'
import { cleanup, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { servicesType } from '../records/record-samples'
import { renderWithRouter } from '../test/render-with-router'
import { Editor, type EditorPage, type EditorSite } from './Editor'

// Шаблон страницы записи в редакторе страниц: предпросмотр на записи, без адреса и SEO

const site: EditorSite = {
  id: 'd0000000-0000-4000-8000-000000000001',
  name: 'Ремонт у Ивана',
  theme: defaultTheme,
  access: 'owner',
  seo: {
    titleTemplate: '',
    description: '',
    ogImage: null,
    url: 'https://remont.example',
    hideFromSearch: false,
  },
}
const fields = recordPresetFields('services', new Set([PORTFOLIO_TYPE_KEY]))
const type = servicesType({ fields })
const draft = PageContent.parse(recordTemplateContent({ ...type, key: 'uslugi' }))
const template: EditorPage = {
  id: '10000000-0000-4000-8000-000000000001',
  slug: '-uslugi',
  title: 'Услуги',
  draft,
  publishedTitle: 'Услуги',
  published: draft,
  publishedAt: '2026-12-20T10:00:00.000Z',
  updatedAt: '2026-12-20T10:00:00.000Z',
}
const record = (id: string, title: string, publishedAt: string | null) => ({
  id,
  type: 'uslugi',
  title,
  slug: `uslugi/${id}`,
  values: { price: `Цена: ${title}` },
  publishedAt,
})

let records: SiteRecords['records']
let asked: string[]

beforeEach(() => {
  records = [
    record('remont', 'Ремонт квартир', template.updatedAt),
    record('vanna', 'Ванная', null),
  ]
  asked = []
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      const url = String(input)
      asked.push(url)
      if (url.includes('/record-types/preview')) {
        const { key, title } = type
        return Response.json({
          types: [
            { key, title, section: { slug: 'uslugi', title: 'Услуги' }, fields, template: null },
          ],
          records,
        })
      }
      if (url.endsWith('/record-types')) return Response.json([type])
      return Response.json({ items: [], maxBytes: 1024 })
    }),
  )
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const rail = () => screen.getByRole('region', { name: 'Публикация' })

describe('шаблон страницы записи', () => {
  it('вместо заголовка страницы — имя шаблона, назад — к типу; адреса и SEO нет', async () => {
    const user = userEvent.setup()
    await renderWithRouter(<Editor site={site} page={template} />)
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Шаблон записи: Услуги' }),
    ).toBeTruthy()
    expect(screen.queryByLabelText('Заголовок страницы')).toBeNull()
    expect(screen.getByRole('link', { name: 'Назад к типу записей' }).getAttribute('href')).toBe(
      '/record-types/uslugi',
    )
    await user.click(screen.getByRole('button', { name: 'Шапка и подвал' }))
    const panel = screen.getByRole('complementary', { name: 'Шапка и подвал на страницах записей' })
    expect(within(panel).getByRole('group', { name: 'Шапка на страницах записей' })).toBeTruthy()
    expect(within(panel).queryByLabelText('SEO-заголовок')).toBeNull()
    expect(within(panel).queryByText('Проверки')).toBeNull()
    expect(within(panel).queryByRole('button', { name: /адрес/i })).toBeNull()
  })

  it('предпросмотр — на первой записи, её можно сменить; ссылка — только на открытую', async () => {
    const user = userEvent.setup()
    await renderWithRouter(<Editor site={site} page={template} />)
    const select = (await screen.findByLabelText('Запись в предпросмотре')) as HTMLSelectElement
    expect(select.value).toBe('remont')
    await waitFor(() =>
      expect(
        within(rail())
          .getByRole('link', { name: /Открыть на сайте/ })
          .getAttribute('href'),
      ).toMatch(/^https:\/\/remont\.example\/uslugi\/remont\/?$/),
    )
    await user.selectOptions(select, 'vanna')
    expect(within(rail()).queryByRole('link', { name: /Открыть на сайте/ })).toBeNull()
    // Выбор записи — не правка шаблона
    expect(within(rail()).getByRole('status').textContent).toBe('Опубликовано')
  })

  it('записей нет — пример и пояснение', async () => {
    records = []
    await renderWithRouter(<Editor site={site} page={template} />)
    expect(await screen.findByText(/шаблон показан на примере/)).toBeTruthy()
    expect(screen.queryByLabelText('Запись в предпросмотре')).toBeNull()
  })

  it('администратору сайта «назад» — к записям: настройка типа ему закрыта', async () => {
    await renderWithRouter(<Editor site={{ ...site, access: 'editor' }} page={template} />)
    expect(screen.getByRole('link', { name: 'Назад к типу записей' }).getAttribute('href')).toBe(
      '/records/uslugi',
    )
  })
})

describe('обычная страница', () => {
  const page = (blocks: unknown[]): EditorPage => ({
    ...template,
    slug: 'index',
    title: 'Главная',
    draft: PageContent.parse({ blocks }),
  })
  const hero = { id: 'hero', type: 'hero', props: { title: 'Ремонт' } }

  it('без блоков записей о записях не спрашивает, блоков шаблона в каталоге нет', async () => {
    const user = userEvent.setup()
    await renderWithRouter(<Editor site={site} page={page([hero])} />)
    await user.click(screen.getByRole('button', { name: 'Добавить блок' }))
    const dialog = screen.getByRole('dialog', { name: 'Добавить блок' })
    expect(within(dialog).getByRole('button', { name: /Список записей/ })).toBeTruthy()
    expect(within(dialog).queryByRole('button', { name: /Запись: / })).toBeNull()
    expect(asked.filter((url) => url.includes('record-types'))).toEqual([])
  })

  it('старая страница с адресом вида -uslugi — страница, а не шаблон', async () => {
    const old = { ...page([hero]), slug: '-uslugi', recordTypeId: null }
    await renderWithRouter(<Editor site={site} page={old} />)
    expect(screen.getByRole('heading', { name: /^Редактор страницы/ })).toBeTruthy()
    expect(screen.queryByLabelText('Запись в предпросмотре')).toBeNull()
    expect(screen.queryByRole('link', { name: 'Назад к типу записей' })).toBeNull()
  })

  it('со списком записей берёт черновики его типа', async () => {
    const list = { id: 'list', type: 'record-list', props: { recordType: 'uslugi' } }
    await renderWithRouter(<Editor site={site} page={page([hero, list])} />)
    await waitFor(() =>
      expect(asked.some((url) => url.endsWith('/record-types/preview?types=uslugi'))).toBe(true),
    )
    expect(screen.queryByLabelText('Запись в предпросмотре')).toBeNull()
  })
})
