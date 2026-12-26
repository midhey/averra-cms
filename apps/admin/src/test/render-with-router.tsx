import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router'
import { render } from '@testing-library/react'
import type { ReactNode } from 'react'
import { ConfirmProvider } from '../ui/Confirm'

/**
 * Компонент со ссылками роутера и запросами — в роутере в памяти: корень рисует компонент на
 * любом адресе, чтобы Link строил настоящие href и ставил aria-current. Для тестов (happy-dom).
 * route — адрес маршрута админки ('/records/$type'), если экран берёт параметры из него
 */
export async function renderWithRouter(ui: ReactNode, path = '/', route?: string) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const rootRoute = createRootRoute({ component: () => (route ? <Outlet /> : ui) })
  const anyRoute = createRoute({ getParentRoute: () => rootRoute, path: '$' })
  // Как в админке: экраны лежат под маршрутом без адреса _app, отсюда их id — '/_app/records/$type'
  const appRoute = createRoute({ getParentRoute: () => rootRoute, id: '_app' })
  const screenRoute = createRoute({
    getParentRoute: () => appRoute,
    path: route ?? '/_screen',
    component: () => ui,
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([anyRoute, appRoute.addChildren([screenRoute])]),
    history: createMemoryHistory({ initialEntries: [path] }),
  })
  await router.load()
  const result = render(
    <QueryClientProvider client={queryClient}>
      <ConfirmProvider>
        {/* biome-ignore lint/suspicious/noExplicitAny: роутер теста — не тип Register админки */}
        <RouterProvider router={router as any} />
      </ConfirmProvider>
    </QueryClientProvider>,
  )
  return { ...result, router, queryClient }
}
