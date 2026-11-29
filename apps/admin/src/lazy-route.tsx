import {
  type AsyncRouteComponent,
  lazyRouteComponent as routerLazyRouteComponent,
} from '@tanstack/react-router'

function preloadBeforeRender<Props extends object>(route: AsyncRouteComponent<Props>) {
  const Route = route
  let started = false
  let loading: Promise<void> | undefined

  function preload() {
    if (loading) return loading
    started = true
    const pending = Route.preload?.()
    if (pending)
      loading = pending.finally(() => {
        loading = undefined
      })
    return loading
  }

  function Screen(props: Props) {
    // TanStack вызывал React.use только до загрузки компонента. Ждём тот же промис заранее,
    // чтобы React видел один и тот же набор хуков при повторном рендере.
    const pending = started ? loading : preload()
    if (pending) throw pending
    return <Route {...props} />
  }

  return Object.assign(Screen, { preload })
}

export function lazyRouteComponent<
  Module extends Record<string, unknown>,
  Name extends keyof Module,
>(importer: () => Promise<Module>, name: Name) {
  const route = routerLazyRouteComponent(importer, name)
  return preloadBeforeRender(route) as typeof route
}
