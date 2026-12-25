// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ConfirmProvider } from '../ui/Confirm'
import { SiteHistory } from './SiteHistory'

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
        theme: { revisions: { ':revisionId': { restore: { $post: mocks.post } } } },
      },
    },
  },
}))
vi.mock('../queries', () => ({
  siteRevisionsQuery: () => ({ queryKey: ['history'], queryFn: mocks.load }),
}))

const revisions = [
  {
    id: 'new',
    version: 2,
    current: true,
    publishedAt: '2026-11-16T12:00:00Z',
    author: { kind: 'user', name: 'Анна' },
  },
  { id: 'old', version: 1, current: false, publishedAt: '2026-11-15T12:00:00Z', author: null },
]

beforeEach(() => {
  vi.resetAllMocks()
  mocks.load.mockResolvedValue(revisions)
  mocks.post.mockResolvedValue(new Response('{}', { status: 200 }))
  mocks.restored.mockResolvedValue(true)
  mocks.fresh.mockResolvedValue(true)
})
afterEach(cleanup)

function setup(props: { canRestore?: boolean; unsaved?: boolean; busy?: boolean } = {}) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  const tree = (version = 'v-draft') => (
    <QueryClientProvider client={client}>
      <ConfirmProvider>
        <SiteHistory
          siteId="site"
          entity="theme"
          canRestore
          unsaved={false}
          busy={false}
          onRestored={mocks.restored}
          onLoadFresh={mocks.fresh}
          version={() => version}
          {...props}
        />
      </ConfirmProvider>
    </QueryClientProvider>
  )
  const { rerender } = render(tree())
  /** Экран взял черновик другой версии помимо истории: кнопкой у «Сохранить» */
  return { showVersion: (version: string) => rerender(tree(version)) }
}
async function selectFirst() {
  fireEvent.click(screen.getByRole('button', { name: 'История' }))
  fireEvent.click(await screen.findByRole('button', { name: /Версия 1/ }))
}

it('загружает историю по кнопке, показывает автора и текущую версию; возвращает выбранную в черновик', async () => {
  setup()
  expect(mocks.load).not.toHaveBeenCalled()
  await selectFirst()
  expect(screen.getByRole('button', { name: /Версия 2/ }).textContent).toContain('Анна')
  expect(screen.getByText('текущая')).toBeTruthy()
  expect(screen.getByRole('button', { name: /Версия 1/ }).textContent).toContain('автор неизвестен')
  fireEvent.click(screen.getByRole('button', { name: 'Вернуть в черновик' }))
  await screen.findByText(/Версия 1 возвращена в черновик/)
  // Версия черновика экрана уходит в запрос: возврат не затрёт чужой черновик
  expect(mocks.post).toHaveBeenCalledWith({
    param: { siteId: 'site', revisionId: 'old' },
    query: { version: 'v-draft' },
  })
  expect(mocks.restored).toHaveBeenCalledOnce()
  expect(screen.getByText(/На сайт она попадёт после публикации/)).toBeTruthy()
})

it('версия вернулась, а экран не обновился — не «готово», а выход «Загрузить свежую версию»', async () => {
  mocks.restored.mockResolvedValue(false)
  setup()
  await selectFirst()
  fireEvent.click(screen.getByRole('button', { name: 'Вернуть в черновик' }))
  await screen.findByText(/Версия 1 возвращена в черновик, но экран показывает прежние данные/)
  expect(screen.queryByText(/На сайт она попадёт после публикации/)).toBeNull()

  // Снова не загрузилось — кнопка остаётся
  mocks.fresh.mockResolvedValueOnce(false)
  fireEvent.click(screen.getByRole('button', { name: 'Загрузить свежую версию' }))
  await waitFor(() => expect(mocks.fresh).toHaveBeenCalledOnce())
  fireEvent.click(await screen.findByRole('button', { name: 'Загрузить свежую версию' }))
  await screen.findByText(/Версия 1 возвращена в черновик\. На сайт она попадёт/)
  expect(screen.queryByRole('button', { name: 'Загрузить свежую версию' })).toBeNull()
  expect(mocks.post).toHaveBeenCalledOnce()
})

it('экран загрузил черновик помимо истории — предупреждение уходит и не возвращается', async () => {
  mocks.restored.mockResolvedValue(false)
  const { showVersion } = setup()
  await selectFirst()
  fireEvent.click(screen.getByRole('button', { name: 'Вернуть в черновик' }))
  await screen.findByText(/экран показывает прежние данные/)
  showVersion('v-draft')
  expect(screen.getByText(/экран показывает прежние данные/)).toBeTruthy()
  for (const version of ['v-fresh', 'v-draft']) {
    showVersion(version)
    expect(screen.queryByText(/экран показывает прежние данные/)).toBeNull()
    expect(screen.queryByRole('button', { name: 'Загрузить свежую версию' })).toBeNull()
  }
})

it('роль только для чтения видит версии без возврата', async () => {
  setup({ canRestore: false })
  await selectFirst()
  expect(screen.queryByRole('button', { name: 'Вернуть в черновик' })).toBeNull()
})

it('несохранённые правки требуют подтверждения, отмена сохраняет их', async () => {
  setup({ unsaved: true })
  await selectFirst()
  fireEvent.click(screen.getByRole('button', { name: 'Вернуть в черновик' }))
  const dialog = await screen.findByRole('alertdialog')
  expect(dialog.textContent).toContain('несохранённые правки')
  fireEvent.click(within(dialog).getByRole('button', { name: 'Отмена' }))
  expect(mocks.post).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Вернуть в черновик' }))
  const next = await screen.findByRole('alertdialog')
  fireEvent.click(within(next).getByRole('button', { name: 'Вернуть в черновик' }))
  await waitFor(() => expect(mocks.restored).toHaveBeenCalledOnce())
})

it('ошибка API остаётся у истории и не заменяет форму', async () => {
  mocks.post.mockResolvedValue(
    new Response(JSON.stringify({ error: { code: 'conflict', message: 'Картинка удалена' } }), {
      status: 409,
    }),
  )
  setup()
  await selectFirst()
  fireEvent.click(screen.getByRole('button', { name: 'Вернуть в черновик' }))
  await screen.findByText(/Не удалось вернуть версию: Картинка удалена/)
  expect(mocks.restored).not.toHaveBeenCalled()
})

it('черновик изменили в другом месте: тот же итог, что при сохранении, и «Загрузить свежую версию»', async () => {
  mocks.post.mockResolvedValue(
    new Response(
      JSON.stringify({ error: { code: 'draft_changed', message: 'Черновик темы изменили' } }),
      { status: 409 },
    ),
  )
  setup()
  await selectFirst()
  fireEvent.click(screen.getByRole('button', { name: 'Вернуть в черновик' }))
  await screen.findByText(/Черновик темы изменили\. Загрузите свежую версию/)
  expect(screen.queryByText(/Не удалось вернуть версию/)).toBeNull()
  expect(mocks.restored).not.toHaveBeenCalled()

  fireEvent.click(screen.getByRole('button', { name: 'Загрузить свежую версию' }))
  await screen.findByText('Загружена свежая версия черновика')
  expect(mocks.fresh).toHaveBeenCalledOnce()
  // Конфликт снят: кнопки загрузки больше нет, фокус — на «Вернуть в черновик», чтобы вернуть снова
  expect(screen.queryByRole('button', { name: 'Загрузить свежую версию' })).toBeNull()
  await waitFor(() =>
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Вернуть в черновик' })),
  )
})

it('черновик изменили в другом месте, а свежий загрузили помимо истории — ошибка уходит', async () => {
  mocks.post.mockResolvedValue(
    new Response(
      JSON.stringify({ error: { code: 'draft_changed', message: 'Черновик темы изменили' } }),
      { status: 409 },
    ),
  )
  const { showVersion } = setup()
  await selectFirst()
  fireEvent.click(screen.getByRole('button', { name: 'Вернуть в черновик' }))
  await screen.findByText(/Черновик темы изменили/)
  showVersion('v-fresh')
  expect(screen.queryByText(/Черновик темы изменили/)).toBeNull()
  expect(screen.queryByRole('button', { name: 'Загрузить свежую версию' })).toBeNull()
})

it('во время сохранения или публикации возврат недоступен, но кнопка остаётся в фокусе', async () => {
  setup({ busy: true })
  await selectFirst()
  const button = screen.getByRole('button', { name: 'Вернуть в черновик' }) as HTMLButtonElement
  expect(button.disabled).toBe(false)
  expect(button.getAttribute('aria-disabled')).toBe('true')
  fireEvent.click(button)
  expect(mocks.post).not.toHaveBeenCalled()
})
