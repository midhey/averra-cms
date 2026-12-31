import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useRouter } from '@tanstack/react-router'
import { signOut } from '../auth'
import { confirmLeaving } from '../forms/leave-guard'
import { switchUser } from '../queries'

/**
 * «Выйти»: сначала вопрос о несохранённом, потом сессия завершается, кеш прошлого пользователя
 * сбрасывается, дальше — экран входа
 */
export function useLogout() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const router = useRouter()
  return useMutation({
    mutationFn: async () => {
      if (!(await confirmLeaving())) return false
      // До ответа нельзя начать другую правку. Блокируем также «Назад» в браузере.
      const unblock = router.history.block({ blockerFn: () => true })
      const root = document.body
      const wasInert = root.inert
      const stopInput = (event: Event) => event.preventDefault()
      root.inert = true
      root.addEventListener('beforeinput', stopInput, true)
      try {
        await signOut()
        await switchUser(queryClient, false)
        await navigate({ to: '/login', search: {}, ignoreBlocker: true })
        return true
      } finally {
        root.removeEventListener('beforeinput', stopInput, true)
        root.inert = wasInert
        unblock()
      }
    },
  })
}
