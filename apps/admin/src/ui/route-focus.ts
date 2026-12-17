/** Событие роутера после отрисовки нового экрана: из TanStack нужны только эти поля */
type RenderedEvent = { pathChanged: boolean; fromLocation?: unknown }

type RouterLike = {
  subscribe: (eventType: 'onRendered', fn: (event: RenderedEvent) => void) => () => void
}

type RouteFocusOptions = {
  /** Блок содержимого, который переживает смену экрана: `#content` админки, `main` кабинета */
  content: () => HTMLElement | null
  /** Отложить до конца эффектов экрана; тесты подменяют, чтобы не ждать таймер */
  defer?: ((run: () => void) => void) | undefined
}

/**
 * Переход внутри приложения не перезагружает страницу: ссылка, по которой нажали, исчезает вместе
 * со старым экраном, фокус падает на body, диктор молчит, а следующий Tab начинается с начала
 * документа. После отрисовки нового экрана ставим фокус на его h1 — диктор прочитает, куда пришёл
 * человек. Экран, который поставил фокус сам (словарь, итог урока, форма входа), и ссылку внутри
 * содержимого, которая осталась на месте (вкладки), не трогаем. Первую отрисовку — тоже: страницу
 * открыли, а не перешли на неё. Возвращает отписку
 */
export function focusOnRouteChange(router: RouterLike, options: RouteFocusOptions): () => void {
  const defer = options.defer ?? ((run: () => void) => window.setTimeout(run, 0))
  return router.subscribe('onRendered', (event) => {
    if (!event.pathChanged || !event.fromLocation) return
    // Эффекты экрана (свой фокус) идут после отрисовки: ждём их
    defer(() => focusScreenHeading(options.content()))
  })
}

/** Фокус на h1 экрана, если он сейчас на body, вне содержимого или на самом блоке содержимого */
export function focusScreenHeading(content: HTMLElement | null): void {
  if (!content) return
  const active = document.activeElement
  if (active && active !== document.body && active !== content && content.contains(active)) return
  const heading = content.querySelector<HTMLElement>('h1')
  const target = heading ?? (content.hasAttribute('tabindex') ? content : null)
  if (!target) return
  // Заголовок получает фокус только скриптом; Tab на нём не останавливается
  if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1')
  target.focus({ preventScroll: true })
}
