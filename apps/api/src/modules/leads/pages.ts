import { defaultTheme, type Theme } from '@averra/schema'
import { themeToCss } from '@averra/tokens'
import { html, raw } from 'hono/html'
import { leadPageCss } from './page-css'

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
<style>${raw(themeToCss(theme) + leadPageCss)}</style>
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
