import { tabTitle } from '@averra/schema'
import { useEffect } from 'react'

/** Имя приложения в конце заголовка: вкладки админки отличаются от вкладок сайта и кабинета */
const appName = 'Averra CMS'

/**
 * Заголовок вкладки: «Заявки — Мой сайт — Averra CMS». Формат общий с кабинетом и справочником
 * (tabTitle). Экран сайта передаёт его название — для этого есть useSitePageTitle; экраны
 * установки (вход, почта, профиль) — без него. По заголовку различаются вкладки и записи истории
 * браузера, а диктор объявляет смену экрана
 */
export function usePageTitle(screen: string, siteName?: string | undefined) {
  const title = tabTitle(screen, siteName, appName)
  useEffect(() => {
    document.title = title
  }, [title])
}
