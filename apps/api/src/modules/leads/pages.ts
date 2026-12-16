import { defaultTheme, type Theme } from '@averra/schema'
import { themeToCss } from '@averra/tokens'
import { html, raw } from 'hono/html'

// Страницы, которые API показывает посетителю сайта после отправки формы без JavaScript:
// ошибка (что не так и как вернуться) или «Заявка отправлена», если вернуть его на сайт нечем.
// Всё, что пришло извне (подписи полей, тексты блока, адрес страницы), подставляет html`…`
// с экранированием. Скриптов, внешних стилей и картинок нет: их запрещает и заголовок CSP.
// Вид — в теме сайта (как страница оплаты): посетитель не должен попадать на чужую серую
// страницу. Шрифты темы не грузятся (CSP), остаётся их запасной системный стек

/** Заголовки ответа-страницы: только встроенные стили, ничего не грузить и никуда не слать */
export const PAGE_HEADERS = {
  'Content-Security-Policy':
    "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'no-store',
} as const

type PageInput = {
  title: string
  message: string
  /** Что не так, по пунктам: «Телефон — …» */
  problems?: readonly string[]
  /** Куда вернуться: страница с формой. Нет — только совет нажать «Назад» */
  back?: string | undefined
  /** Подпись ссылки back */
  backLabel?: string
  /** Опубликованная тема сайта. Сайт ещё не известен (форма не найдена) — тема по умолчанию */
  theme?: Theme | undefined
}

// Только переменные темы (themeToCss): ни одного своего цвета. Ссылка — цветом текста с
// подчёркиванием, как ссылки блоков сайта, а не браузерным синим
const css = `
*{box-sizing:border-box}
body{margin:0;font:1rem/1.55 var(--font-body);color:var(--color-text);background:var(--color-background)}
main{width:min(36rem,100% - 2rem);margin:clamp(1rem,8vw,3rem) auto;padding:1.5rem;background:var(--color-surface);border:1px solid var(--color-border);border-radius:var(--radius);overflow-wrap:anywhere}
h1{margin:0 0 1rem;font:var(--font-heading-weight) 1.5rem/1.2 var(--font-heading)}
p,ul{margin:0 0 1rem}
a{color:var(--color-text);text-decoration-thickness:1px;text-underline-offset:.2em}
a:hover{text-decoration-thickness:2px}
a:focus-visible{outline:2px solid var(--color-focus);outline-offset:3px}
`

export function messagePage({
  title,
  message,
  problems = [],
  back,
  backLabel = 'Вернуться к форме',
  theme = defaultTheme,
}: PageInput) {
  return html`<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${title}</title>
<style>${raw(themeToCss(theme) + css)}</style>
</head>
<body>
<main>
<h1>${title}</h1>
<p>${message}</p>
${problems.length > 0 ? html`<ul>${problems.map((problem) => html`<li>${problem}</li>`)}</ul>` : ''}
${back ? html`<p><a href="${back}">${backLabel}</a></p>` : ''}
</main>
</body>
</html>`
}
