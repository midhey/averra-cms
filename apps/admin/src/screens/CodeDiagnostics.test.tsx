// @vitest-environment happy-dom
import { canCompileScripts, resetCompileCheck } from '@averra/blocks/custom-engine'
import { CustomBlockDraft, defaultTheme, PageContent, starterCustomBlock } from '@averra/schema'
import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { renderWithRouter } from '../test/render-with-router'
import { CustomBlockScreen } from './CustomBlockScreen'
import { SiteScriptScreen } from './SiteScriptScreen'

const siteId = '275e2d57-beea-401f-ba32-10192c3fd5bc'
const base = `/api/sites/${siteId}`
vi.mock('../use-site', () => ({ useSiteId: () => siteId, useSitePageTitle: () => undefined }))
vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  getRouteApi: () => ({ useParams: () => ({ key: 'diagnostics' }) }),
}))

afterEach(() => {
  cleanup()
  resetCompileCheck()
  vi.unstubAllGlobals()
})

it('читает ошибку скрипта своего блока из API при запрете разбора и убирает после правки', async () => {
  resetCompileCheck()
  canCompileScripts(() => {
    throw new EvalError('Разбор запрещён')
  })
  const script = 'const = 1'
  const problem = 'Скрипт не разбирается: ожидалось имя переменной'
  const block = CustomBlockDraft.parse({
    ...starterCustomBlock('diagnostics', 'Диагностика'),
    script,
  })
  respondWith({
    [`${base}/custom-blocks/diagnostics`]: {
      key: block.key,
      draft: block,
      published: null,
      unpublished: true,
      usage: [],
      problems: [{ part: 'script', level: 'error', message: problem, line: 1 }],
    },
  })
  await renderWithRouter(<CustomBlockScreen />)
  fireEvent.click(await screen.findByRole('button', { name: 'Показать' }))
  const list = await screen.findByRole('list', { name: 'Замечания' })
  expect(screen.getByRole('tab', { name: 'Скрипт · 1', selected: true })).toBeTruthy()
  expect(within(list).getByText(problem)).toBeTruthy()
  const code = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Скрипт блока' })
  expect(code.value).toBe(script)
  fireEvent.change(code, { target: { value: 'const number = 1' } })
  expect(screen.queryByText(problem)).toBeNull()
})

function respondWith(responses: Record<string, unknown>) {
  vi.stubGlobal('fetch', async (input: string | URL) => {
    const path = new URL(input, window.location.origin).pathname
    if (path === base) return Response.json({ theme: defaultTheme, name: 'Сайт' })
    if (path === `${base}/media`) return Response.json({ items: [] })
    if (path === `${base}/custom-blocks`) return Response.json({ blocks: [] })
    const data = responses[path]
    return data instanceof Promise ? data : Response.json(data)
  })
}

it('переходит от счётчика ошибок скрипта к списку замечаний', async () => {
  respondWith({
    [`${base}/script`]: {
      draft: { script: 'const = 1', origins: [] },
      published: { script: '', origins: [] },
      unpublished: true,
    },
    [`${base}/pages/index`]: { draft: PageContent.parse({ blocks: [] }) },
  })
  await renderWithRouter(<SiteScriptScreen />)
  fireEvent.click(await screen.findByRole('button', { name: 'Показать' }))
  const list = screen.getByRole('list', { name: 'Замечания' })
  expect(document.activeElement).toBe(list)
  expect(within(list).getByText(/Скрипт не разбирается/)).toBeTruthy()
})

it('открывает вкладку с ошибкой блока, фокусирует список и выделяет строку', async () => {
  const invalidLine = '<p>{{ unknown_field }}</p>'
  const block = CustomBlockDraft.parse({
    ...starterCustomBlock('diagnostics', 'Диагностика'),
    template: `<h2>{{ title }}</h2>\n${invalidLine}`,
  })
  respondWith({
    [`${base}/custom-blocks/diagnostics`]: {
      key: block.key,
      draft: block,
      published: null,
      unpublished: true,
      usage: [],
    },
  })
  await renderWithRouter(<CustomBlockScreen />)
  expect((await screen.findByRole('tab', { name: 'Поля' })).getAttribute('aria-selected')).toBe(
    'true',
  )
  fireEvent.click(await screen.findByRole('button', { name: 'Показать' }))
  const list = await screen.findByRole('list', { name: 'Замечания' })
  expect(screen.getByRole('tab', { name: /^Шаблон/, selected: true })).toBeTruthy()
  expect(document.activeElement).toBe(list)
  const code = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Шаблон Liquid' })
  expect(code.value.slice(code.selectionStart, code.selectionEnd)).toBe(invalidLine)
  fireEvent.click(within(list).getByRole('button', { name: 'Строка 2' }))
  expect(document.activeElement).toBe(code)
})

it('показывает скелетон предпросмотра до главной и затем открывает её черновик', async () => {
  const main = Promise.withResolvers<Response>()
  respondWith({
    [`${base}/script`]: { draft: {}, published: {}, unpublished: false },
    [`${base}/pages/index`]: main.promise,
  })
  await renderWithRouter(<SiteScriptScreen />)
  const region = within(await screen.findByRole('region', { name: 'Предпросмотр главной' }))
  expect(region.getByText('Загружаем предпросмотр страницы')).toBeTruthy()
  expect(region.queryByTitle('Предпросмотр главной')).toBeNull()
  main.resolve(Response.json({ draft: PageContent.parse({ blocks: [] }) }))
  expect(await region.findByTitle('Предпросмотр главной')).toBeTruthy()
  expect(region.queryByText('Загружаем предпросмотр страницы')).toBeNull()
})
