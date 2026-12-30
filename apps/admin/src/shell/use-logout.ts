import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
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
  return useMutation({
    mutationFn: async () => {
      if (!(await confirmLeaving())) return false
      await signOut()
      return true
    },
    onSuccess: async (left) => {
      if (!left) return
      await switchUser(queryClient, false)
      await navigate({ to: '/login', search: {}, ignoreBlocker: true })
    },
  })
}
