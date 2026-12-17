type Candidate = HTMLElement | null | undefined
/** Элемент или функция, которая найдёт его после обновления (заголовок пустого списка) */
type Target = Candidate | (() => Candidate)

/**
 * Куда перевести фокус, когда пункт списка уходит: такой же элемент (по селектору) у следующего
 * пункта, иначе у предыдущего. Порядок важен: следующий пункт встаёт на место удалённого
 */
export function neighbourTargets(item: Element | null | undefined, selector: string): Candidate[] {
  if (!item) return []
  const pick = (sibling: Element | null) => sibling?.querySelector<HTMLElement>(selector) ?? null
  return [pick(item.nextElementSibling), pick(item.previousElementSibling)]
}

/**
 * Элемент с фокусом сейчас исчезнет (удалили пункт, форма пересоздалась): без этого фокус упал бы
 * на body, и человек с клавиатуры начинал бы с начала страницы, а диктор молчал бы. Ставит фокус
 * на первый из `targets`, который остался на странице: соседний пункт, потом «Добавить…» или
 * заголовок раздела (ему нужен `tabIndex={-1}`).
 *
 * Пробует несколько кадров: окно подтверждения закрывается в том же обновлении, что и список, а
 * пока оно открыто, страница под ним инертна и фокус не принимает
 */
export function focusAfterRemoval(targets: readonly Target[], frames = 10): void {
  const attempt = (left: number) => {
    const target = targets
      .map((candidate) => (typeof candidate === 'function' ? candidate() : candidate))
      .find((element) => element?.isConnected)
    if (!target) return
    target.focus()
    if (document.activeElement !== target && left > 0) {
      requestAnimationFrame(() => attempt(left - 1))
    }
  }
  requestAnimationFrame(() => attempt(frames))
}
