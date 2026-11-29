// Загрузчик страницы изолированного предпросмотра (public/sandbox.html). Рамка грузится по адресу
// /sandbox.html, а не srcdoc: документ srcdoc наследует CSP админки (script-src 'self'), и скрипты
// предпросмотра из data: в нём бы не выполнились. У /sandbox.html своя политика (deploy/Caddyfile):
// скрипты — только data:. Поэтому и сам загрузчик лежит в sandbox.html data:-модулем, а его текст —
// здесь, чтобы его можно было читать и проверять (sandbox-loader.test.ts сверяет файл с ним)

/** Рамка готова принять документ: шлёт родителю при каждой загрузке /sandbox.html */
export const SANDBOX_READY = 'averra-sandbox-ready'

/**
 * Документ принимается один раз и только от родителя. Собирается через DOMParser, а не
 * document.open(): open/close даёт рамке лишнее событие load, а по счёту load предпросмотр замечает,
 * что рамку увели. Скрипты из DOMParser не выполняются — их пересоздаём в том же порядке
 * (async = false: модули выполняются по очереди, как на сайте)
 */
export const SANDBOX_LOADER = `const READY = ${JSON.stringify(SANDBOX_READY)}
addEventListener('message', (event) => {
  if (event.source !== parent || typeof event.data?.html !== 'string') return
  const next = new DOMParser().parseFromString(event.data.html, 'text/html')
  const scripts = [...next.querySelectorAll('script')]
  for (const script of scripts) script.remove()
  document.documentElement.replaceWith(document.adoptNode(next.documentElement))
  for (const old of scripts) {
    const script = document.createElement('script')
    for (const attr of old.attributes) script.setAttribute(attr.name, attr.value)
    script.async = false
    script.textContent = old.textContent
    document.body.append(script)
  }
}, { once: true })
parent.postMessage(READY, '*')`

/** Тег загрузчика для public/sandbox.html */
export const sandboxLoaderTag = () =>
  `<script type="module" src="data:text/javascript;charset=utf-8,${encodeURIComponent(SANDBOX_LOADER)}"></script>`
