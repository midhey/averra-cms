import { type RefObject, useEffect } from 'react'

/**
 * Липкая полоса внизу экрана не должна закрывать поле, на которое ушёл фокус с клавиатуры
 * (WCAG 2.4.11). scroll-padding тут не помогает: браузер не прокручивает, если поле целиком в окне,
 * пусть и под полосой, — поэтому при фокусе подкручиваем страницу сами
 */
export function useFocusAboveBar(bar: RefObject<HTMLElement | null>, enabled = true) {
  useEffect(() => {
    if (!enabled) return
    const onFocusIn = (event: FocusEvent) => {
      const element = bar.current
      const target = event.target
      if (!element || !(target instanceof HTMLElement) || element.contains(target)) return
      // Закрыто — только если прямоугольники пересекаются: ссылки панели слева полосы не касаются,
      // а в конце страницы полоса стоит на своём месте и кнопки под ней видны
      const box = target.getBoundingClientRect()
      const cover = element.getBoundingClientRect()
      const overlaps =
        box.bottom > cover.top &&
        box.top < cover.bottom &&
        box.right > cover.left &&
        box.left < cover.right
      if (overlaps) window.scrollBy({ top: box.bottom - cover.top + 8, behavior: 'instant' })
    }
    document.addEventListener('focusin', onFocusIn)
    return () => document.removeEventListener('focusin', onFocusIn)
  }, [bar, enabled])
}
