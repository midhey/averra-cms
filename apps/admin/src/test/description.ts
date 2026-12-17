/**
 * Доступное описание поля — тексты элементов из aria-describedby через пробел, как его читает
 * диктор. В happy-dom нет toHaveAccessibleDescription из Playwright, поэтому собираем сами
 */
export function descriptionOf(element: Element) {
  return (element.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .filter(Boolean)
    .map((id) => document.getElementById(id)?.textContent?.trim() ?? '')
    .filter(Boolean)
    .join(' ')
}
