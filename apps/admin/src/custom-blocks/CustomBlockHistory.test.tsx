// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ConfirmProvider } from '../ui/Confirm'
import { CustomBlockHistory } from './CustomBlockHistory'

const mocks = vi.hoisted(() => ({
  post: vi.fn(),
  load: vi.fn(),
  restored: vi.fn(),
  fresh: vi.fn(),
}))
vi.mock('../api', () => ({
  api: {
    sites: {
      ':siteId': {
        'custom-blocks': {
          ':key': { revisions: { ':revisionId': { restore: { $post: mocks.post } } } },
        },
      },
    },
  },
}))
vi.mock('../queries', () => ({
  customBlockRevisionsQuery: () => ({ queryKey: ['block-history'], queryFn: mocks.load }),
}))

const revisions = [
  { id: 'new', version: 2, publishedAt: '2026-12-16T12:00:00Z', author: 'Анна' },
  { id: 'old', version: 1, publishedAt: '2026-12-15T12:00:00Z', author: null },
]
const restoredView = { key: 'le-hero', version: 'v2' }

beforeEach(() => {
  vi.resetAllMocks()
  mocks.load.mockResolvedValue(revisions)
  mocks.post.mockResolvedValue(Response.json(restoredView))
  mocks.fresh.mockResolvedValue(true)
})
afterEach(cleanup)

function setup(props: { unsaved?: boolean } = {}) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  render(
    <QueryClientProvider client={client}>
      <ConfirmProvider>
        <CustomBlockHistory
          siteId="site"
          blockKey="le-hero"
          unsaved={false}
          version={() => 'v-draft'}
          onRestored={mocks.restored}
          onLoadFresh={mocks.fresh}
          {...props}
        />
      </ConfirmProvider>
    </QueryClientProvider>,
  )
}

async function selectOld() {
  fireEvent.click(await screen.findByRole('button', { name: /Версия 1/ }))
}

it('версии — карточками, как у страницы: верхняя на сайте, выбранная возвращается в черновик', async () => {
  setup()
  const latest = await screen.findByRole('button', { name: /Версия 2/ })
  expect(latest.textContent).toContain('на сайте')
  expect(latest.textContent).toContain('Анна')
  // Строки — выбор версии, а не кнопка возврата в каждой строке
  expect(screen.queryByRole('button', { name: 'Вернуть в черновик' })).toBeNull()
  await selectOld()
  expect(screen.getByRole('button', { name: /Версия 1/ }).getAttribute('aria-pressed')).toBe('true')
  expect(screen.getByRole('button', { name: /Версия 1/ }).textContent).toContain('автор неизвестен')
  expect(screen.getByText(/Черновик заменится версией 1/)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Вернуть в черновик' }))
  await waitFor(() => expect(mocks.restored).toHaveBeenCalledOnce())
  // Версия черновика экрана уходит в запрос: возврат не затрёт чужой черновик
  expect(mocks.post).toHaveBeenCalledWith({
    param: { siteId: 'site', key: 'le-hero', revisionId: 'old' },
    query: { version: 'v-draft' },
  })
  expect(mocks.restored.mock.calls[0]?.[0]).toEqual(restoredView)
})

it('несохранённые правки — тот же вопрос, что в истории страницы; отмена их сохраняет', async () => {
  setup({ unsaved: true })
  await selectOld()
  fireEvent.click(screen.getByRole('button', { name: 'Вернуть в черновик' }))
  const dialog = await screen.findByRole('alertdialog')
  expect(dialog.textContent).toContain('Заменить черновик версией 1')
  fireEvent.click(within(dialog).getByRole('button', { name: 'Отмена' }))
  expect(mocks.post).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Вернуть в черновик' }))
  const next = await screen.findByRole('alertdialog')
  fireEvent.click(within(next).getByRole('button', { name: 'Вернуть в черновик' }))
  await waitFor(() => expect(mocks.restored).toHaveBeenCalledOnce())
})

it('черновик изменили в другом месте: «Загрузить свежую версию», затем фокус на возврат', async () => {
  mocks.post.mockResolvedValue(
    Response.json(
      { error: { code: 'draft_changed', message: 'Черновик блока изменили' } },
      { status: 409 },
    ),
  )
  setup()
  await selectOld()
  fireEvent.click(screen.getByRole('button', { name: 'Вернуть в черновик' }))
  await screen.findByText(/Черновик блока изменили\. Загрузите свежую версию/)
  expect(mocks.restored).not.toHaveBeenCalled()

  fireEvent.click(screen.getByRole('button', { name: 'Загрузить свежую версию' }))
  await screen.findByText('Загружена свежая версия черновика')
  expect(mocks.fresh).toHaveBeenCalledOnce()
  expect(screen.queryByRole('button', { name: 'Загрузить свежую версию' })).toBeNull()
  await waitFor(() =>
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Вернуть в черновик' })),
  )
})

it('пока идёт возврат, кнопка в фокусе, но второй запрос не уходит', async () => {
  mocks.post.mockReturnValue(new Promise(() => {}))
  setup()
  await selectOld()
  const button = screen.getByRole('button', { name: 'Вернуть в черновик' }) as HTMLButtonElement
  fireEvent.click(button)
  await waitFor(() => expect(button.getAttribute('aria-disabled')).toBe('true'))
  expect(button.disabled).toBe(false)
  fireEvent.click(button)
  expect(mocks.post).toHaveBeenCalledOnce()
})

it('блок ещё не публиковали — пояснение вместо списка', async () => {
  mocks.load.mockResolvedValue([])
  setup()
  expect(await screen.findByText('Блок ещё не публиковали: истории нет.')).toBeTruthy()
})
