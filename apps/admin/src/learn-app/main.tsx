import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from '@tanstack/react-router'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { LearnRequestError } from './api'
import { router } from './router'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Запросы при отсутствии сети обслуживает service worker.
      networkMode: 'always',
      retry: (failures, error) =>
        !(error instanceof LearnRequestError && error.status < 500) && failures < 1,
    },
  },
})

const root = document.getElementById('root')
if (!root) throw new Error('Не найден элемент #root')

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  // При первом открытии запрос мог уйти до активации worker. Повтор заполнит офлайн-кеш.
  if (!navigator.serviceWorker.controller) {
    navigator.serviceWorker.addEventListener(
      'controllerchange',
      () => {
        void queryClient.refetchQueries({ type: 'all' })
      },
      { once: true },
    )
  }
  void navigator.serviceWorker.register('/learn-sw.js').catch(() => {
    // В браузерах с ограниченным хранилищем кабинет остаётся доступен через сеть.
  })
}

createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
)
