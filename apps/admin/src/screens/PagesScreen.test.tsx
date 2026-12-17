// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { queryKeys } from '../queries'
import { ConfirmProvider } from '../ui/Confirm'
import { OverviewScreen } from './OverviewScreen'
import { PagesScreen } from './PagesScreen'

const siteId = '00000000-0000-4000-8000-000000000001'

const site = {
  id: siteId,
  name: 'Тестовый сайт',
  access: 'editor',
  hiddenFromSearch: false,
  setup: null,
  newLeads: null,
}

async function renderScreen(
  ui: ReactNode,
  studentCount?: number,
  { build = true }: { build?: boolean } = {},
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  })
  queryClient.setQueryData(queryKeys.currentSite, {
    id: siteId,
    name: site.name,
    url: null,
    otherSites: 0,
  })
  queryClient.setQueryData(
    queryKeys.site(siteId),
    studentCount === undefined ? site : { ...site, access: 'client', studentCount },
  )
  queryClient.setQueryData(queryKeys.pages(siteId), [])
  // Без готового ответа сборку спросит сам экран — у fetch теста
  if (build) queryClient.setQueryData(queryKeys.build(siteId), { enabled: false, latest: null })
  queryClient.setQueryData(queryKeys.me, { role: 'member' })

  const rootRoute = createRootRoute({ component: () => <>{ui}</> })
  const anyRoute = createRoute({ getParentRoute: () => rootRoute, path: '$' })
  const router = createRouter({
    routeTree: rootRoute.addChildren([anyRoute]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  })
  await router.load()
  return render(
    <QueryClientProvider client={queryClient}>
      <ConfirmProvider>
        <RouterProvider router={router} />
      </ConfirmProvider>
    </QueryClientProvider>,
  )
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('пустые списки страниц', () => {
  it('на экране страниц предлагает создать страницу без поиска', async () => {
    await renderScreen(<PagesScreen />)

    expect(screen.getByRole('heading', { name: 'Страниц пока нет' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Создать страницу' }).getAttribute('href')).toBe(
      '/pages#new-page',
    )
  })

  // Поиск без совпадений на «Обзоре» проверяет e2e (tests/overview.spec.ts): экран тянет данные сайта
})

it('показывает на «Обзоре» счётчик учеников включённого модуля', async () => {
  await renderScreen(<OverviewScreen />, 7)
  const card = screen.getByRole('link', { name: /Ученики.*7/ })
  expect(card.getAttribute('href')).toBe('/students')
})

it('сборка не загрузилась — «Обзор» открыт, карточка говорит это и даёт «Повторить»', async () => {
  let failing = true
  vi.stubGlobal('fetch', async (input: string | URL) => {
    if (new URL(input, window.location.origin).pathname !== `/api/sites/${siteId}/build`) {
      return Response.json({}, { status: 404 })
    }
    return failing
      ? Response.json(
          { error: { code: 'forbidden', message: 'Сборка сейчас недоступна' } },
          { status: 403 },
        )
      : Response.json({ enabled: false, latest: null })
  })
  const user = userEvent.setup()
  await renderScreen(<OverviewScreen />, undefined, { build: false })
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(site.name)
  const stats = screen.getByRole('region', { name: 'Коротко' })
  expect(await within(stats).findByText('Не загрузилась')).toBeTruthy()
  expect(stats.textContent).toContain('Сборка сейчас недоступна')

  failing = false
  await user.click(within(stats).getByRole('button', { name: 'Повторить' }))
  await vi.waitFor(() => expect(stats.textContent).not.toContain('Не загрузилась'))
  expect(within(stats).queryByRole('button', { name: 'Повторить' })).toBeNull()
})
