import { useSuspenseQuery } from '@tanstack/react-query'
import { currentSiteQuery } from './queries'
import { usePageTitle } from './ui/use-page-title'

/**
 * Сайт установки: id, название, адрес. Его заранее загружает загрузчик маршрута (router.tsx),
 * поэтому экран получает его сразу, без своего ожидания
 */
export function useCurrentSite() {
  return useSuspenseQuery(currentSiteQuery()).data
}

/** Id сайта установки: в адресах экранов его нет, а запросам в API он нужен */
export const useSiteId = () => useCurrentSite().id

/** Заголовок вкладки экрана сайта: «Курсы — Мой сайт — Averra CMS», название сайта — само */
export function useSitePageTitle(screen: string) {
  usePageTitle(screen, useCurrentSite().name)
}
