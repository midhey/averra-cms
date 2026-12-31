import { useCallback, useSyncExternalStore } from 'react'

/**
 * Совпадает ли окно с медиазапросом сейчас; перерисовка — когда совпадение меняется. Для того,
 * что CSS не решит: разметки и ролей, которые есть только на узком экране (вкладки редактора).
 * Границу берём ту же, что у `ui.breakpoint()` в стилях. Без `matchMedia` (старый браузер,
 * часть тестов) — «не совпадает».
 *
 * Запрос пишем без сравнений `<` и `>=`: Safari до 16.4 такую запись не разбирает и молча отвечает
 * «не совпадает» — телефон получал разметку широкого экрана. «Уже 64rem» — это
 * `not all and (min-width: 64rem)`: граница остаётся точной и на дробной ширине
 */
export function useMediaQuery(query: string) {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const list = window.matchMedia?.(query)
      list?.addEventListener('change', onChange)
      return () => list?.removeEventListener('change', onChange)
    },
    [query],
  )
  return useSyncExternalStore(subscribe, () => window.matchMedia?.(query).matches ?? false)
}

/**
 * Узкий экран — уже `ui.breakpoint(medium)` (64rem): на нём у оболочки меню, у редактора вкладки
 */
export const NARROW_SCREEN = 'not all and (min-width: 64rem)'

/** Телефон: граница `ui.breakpoint(small)` */
export const PHONE_SCREEN = 'not all and (min-width: 40rem)'

/**
 * Средний экран — уже 80rem (1280 px): полосе редактора с подписями у всех кнопок не хватает места,
 * и «SEO» с «Историей» становятся иконками
 */
export const COMPACT_SCREEN = 'not all and (min-width: 80rem)'
