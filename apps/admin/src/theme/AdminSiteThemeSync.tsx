import { adminSiteVariables } from '@averra/tokens/admin-theme'
import { useQuery } from '@tanstack/react-query'
import { useLayoutEffect } from 'react'
import { currentSiteQuery, siteQuery } from '../queries'
import { applyAdminSiteVariables } from './admin-theme'

/** Оболочка и редактор уже запрашивают сайт. Из того же кеша приходят и обновления после публикации. */
export function AdminSiteThemeSync() {
  const { data: installation } = useQuery({ ...currentSiteQuery(), enabled: false })
  const { data: theme } = useQuery({
    ...siteQuery(installation?.id ?? ''),
    enabled: false,
    select: (site) => site.theme,
  })

  useLayoutEffect(() => {
    if (!theme) return
    const variables = adminSiteVariables(theme)
    if (variables) applyAdminSiteVariables(variables)
  }, [theme])
  return null
}
