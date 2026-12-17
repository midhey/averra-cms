import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from '@tanstack/react-router'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './learn-global.scss'
import { focusOnRouteChange } from '../ui/route-focus'
import { LearnRequestError, LearnVersionError, learnQueries } from './api'
import { createLearnRouter } from './router'
import { studentStore } from './student-store'
import { connectLearnWorker, themeScriptUrl } from './worker-update'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Запросы при отсутствии сети обслуживает service worker.
      networkMode: 'always',
      retry: (failures, error) =>
        !(
          error instanceof LearnVersionError ||
          (error instanceof LearnRequestError && error.status < 500)
        ) && failures < 1,
    },
  },
})

const router = createLearnRouter()
// Новый экран объявляется заголовком, а фокус не теряется вместе со старой ссылкой
focusOnRouteChange(router, { content: () => document.getElementById('learn-content') })

const root = document.getElementById('root')
if (!root) throw new Error('Не найден элемент #root')

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  connectLearnWorker({
    workers: navigator.serviceWorker,
    onFirstControl: () => {
      // Сценарий из head и запросы при первом открытии могли уйти до установки worker.
      const publicRequest = { credentials: 'omit' } as const
      void fetch(themeScriptUrl, publicRequest).catch(() => {})
      const brand = queryClient.getQueryData(learnQueries.theme.queryKey)?.brand
      for (const logo of new Set([brand?.logoUrl, brand?.inverseUrl])) {
        if (logo) void fetch(logo, publicRequest).catch(() => {})
      }
      void queryClient.refetchQueries({ type: 'all' })
    },
    hasUnsavedWork: () => Boolean(document.querySelector('[data-learn-reload-deferred]')),
    canReload: () => !studentStore.getSnapshot().volatile,
    onNavigate: (handler) => {
      router.subscribe('onResolved', ({ pathChanged }) => {
        if (pathChanged) handler()
      })
    },
    reload: () => window.location.reload(),
  })
}

createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
)
