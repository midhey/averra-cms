import { setupZodMessages } from '@averra/schema'
import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from '@tanstack/react-router'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { reportCaughtError } from './caught-error'
import { ApiRequestError } from './errors'
import { forgetForbidden, queryKeys } from './queries'
import { createAdminRouter } from './router'
import globalCss from './styles/global.scss?inline'
import { installGlobalStyle } from './styles/global-style'
import { AdminSiteThemeSync } from './theme/AdminSiteThemeSync'
import { ConfirmProvider } from './ui/Confirm'
import { focusOnRouteChange } from './ui/route-focus'

setupZodMessages()
installGlobalStyle(document, globalCss)

/**
 * 401 из любого запроса или мутации — сессия кончилась или её отозвали. Ведём на вход
 * и запоминаем, где был человек. Несохранённые правки редактора защищает его же вопрос
 * перед уходом: отказавшись, можно остаться и скопировать текст
 */
function onApiError(error: unknown) {
  if (!(error instanceof ApiRequestError) || error.status !== 401) return
  queryClient.setQueryData(queryKeys.me, null)
  const { pathname, href } = router.state.location
  if (pathname === '/login') return
  void router.navigate({ to: '/login', search: { redirect: href } })
}

const queryClient = new QueryClient({
  queryCache: new QueryCache({
    onError: (error, query) => {
      onApiError(error)
      forgetForbidden(error, query)
    },
  }),
  mutationCache: new MutationCache({ onError: onApiError }),
  defaultOptions: {
    queries: {
      // Ответ API 4xx повтором не исправить (сайта нет — его и не будет): сразу показываем
      // ошибку. Сетевой сбой и 5xx повторяем пару раз
      retry: (failures, error) =>
        !(error instanceof ApiRequestError && error.status < 500) && failures < 2,
    },
  },
})
const router = createAdminRouter(queryClient)
// Новый экран объявляется заголовком, а фокус не теряется вместе со старой ссылкой
focusOnRouteChange(router, { content: () => document.getElementById('content') })

const root = document.getElementById('root')
if (!root) throw new Error('Не найден элемент #root')

// Отказ 403 при загрузке раздела — экран «Нет доступа», а не сбой: в консоль не пишем
createRoot(root, { onCaughtError: reportCaughtError }).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <AdminSiteThemeSync />
      <ConfirmProvider>
        <RouterProvider router={router} />
      </ConfirmProvider>
    </QueryClientProvider>
  </StrictMode>,
)
