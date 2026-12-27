import {
  breadcrumbHomeLabel,
  SEARCH_PAGES_KEY,
  SEARCH_SLUG,
  type SearchEntry,
  type SearchIndex,
} from '@averra/schema'
import { html, raw } from 'hono/html'
import type { HtmlEscapedString } from 'hono/utils/html'
import { type Found, highlight, QUERY_MAX, type Query, snippetOf } from './match'
import { searchPageCss } from './page-css'

// Содержимое страницы поиска: обычный HTML без скриптов — форма, ссылки-фильтры и список. Всё из
// запроса и указателя подставляет html`…` с экранированием. Разметка кнопки и крошек — как у
// мастеров блоков (ui/Button.tsx, breadcrumbs/Breadcrumbs.tsx): их CSS подключён в page.scss

type Html = HtmlEscapedString | Promise<HtmlEscapedString>

export const SHOW_STEP = 20
export const SHOW_MAX = 200
/** «Всё» в фильтре */
const ALL = ''

/** Адрес выдачи. Параметров по умолчанию в нём нет: одна выдача — один адрес */
function searchHref(q: string, { kind = ALL, show = SHOW_STEP } = {}) {
  const params = new URLSearchParams({ q })
  if (kind !== ALL) params.set('in', kind)
  if (show !== SHOW_STEP) params.set('show', String(show))
  return `/${SEARCH_SLUG}?${params}`
}

const magnifier = raw(
  '<svg width="20" height="20" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><circle cx="8" cy="8" r="4.75"/><path d="M11.6 11.6 15 15"/></svg>',
)
const separator = raw(
  '<svg class="separator" width="12" height="12" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 4.5 11.5 9 7 13.5"/></svg>',
)

const marked = (text: string, query: Query) =>
  highlight(text, query).map((piece) =>
    piece.mark ? html`<mark>${piece.text}</mark>` : piece.text,
  )

const photo = ({ url, webp, width, height }: NonNullable<SearchEntry['photo']>) =>
  html`<picture>${webp ? html`<source type="image/webp" srcset="${webp}">` : ''}<img src="${url}" width="${width}" height="${height}" alt="" loading="lazy" decoding="async"></picture>`

const result = (found: Found, query: Query, index: number) => {
  const { entry } = found
  const text = snippetOf(found, query)
  return html`<li id="result-${index + 1}"><a href="${entry.href}">
<span class="what"><span class="place">${entry.place}</span><span class="name">${marked(entry.title, query)}</span>${text ? html`<span class="text">${marked(text, query)}</span>` : ''}</span>
${entry.photo ? photo(entry.photo) : ''}</a></li>`
}

/** Виды находок по порядку указателя: типы записей, потом страницы */
function kindsOf(found: readonly Found[], index: SearchIndex) {
  const counts = new Map<string, number>()
  for (const { entry } of found) counts.set(entry.in, (counts.get(entry.in) ?? 0) + 1)
  const labels = new Map(
    index.entries.map((entry) => [
      entry.in,
      entry.in === SEARCH_PAGES_KEY ? 'Страницы' : entry.place,
    ]),
  )
  return [...labels].flatMap(([key, label]) => {
    const count = counts.get(key)
    return count ? [{ key, label, count }] : []
  })
}

const chip = (href: string, label: string, count: number, current: boolean) =>
  html`<a class="pill" href="${href}"${current ? html` aria-current="true"` : ''}>${label} <span>${count}</span></a>`

function results({ index, query, found, kind: asked, show }: ResultsInput) {
  const kinds = kindsOf(found, index)
  const kind = kinds.some(({ key }) => key === asked) ? asked : ALL
  const chosen = kind === ALL ? found : found.filter(({ entry }) => entry.in === kind)
  const next = Math.min(show + SHOW_STEP, SHOW_MAX)
  return html`${
    kinds.length > 1
      ? html`<nav class="chips" aria-label="Где искать">${chip(searchHref(query.text), 'Всё', found.length, kind === ALL)}${kinds.map(({ key, label, count }) => chip(searchHref(query.text, { kind: key }), label, count, kind === key))}</nav>`
      : ''
  }
<section class="results">
<h2>По запросу «${query.text}» нашлось ${found.length}</h2>
<ul role="list">${chosen.slice(0, show).map((item, at) => result(item, query, at))}</ul>
${chosen.length > show && next > show ? html`<p><a class="button more" data-appearance="outline" href="${searchHref(query.text, { kind, show: next })}#result-${show + 1}">Показать ещё</a></p>` : ''}
</section>`
}

const nothing = (query: Query, { sections }: SearchIndex) => html`<section class="nothing">
<h2>По запросу «${query.text}» ничего не нашлось</h2>
<p>Попробуйте другое слово${sections.length > 0 ? ' или откройте раздел:' : '.'}</p>
${sections.length > 0 ? html`<nav aria-label="Разделы">${sections.map(({ label, href }) => html`<a class="link" href="${href}">${label}</a>`)}</nav>` : ''}
</section>`

type ResultsInput = {
  index: SearchIndex
  query: Query
  found: readonly Found[]
  /** Ключ вида из адреса; незнакомый и без находок — «Всё» */
  kind: string
  show: number
}

function shell({ homeLabel, query, body }: { homeLabel: string; query: string; body: Html | '' }) {
  return html`<style>${raw(searchPageCss)}</style><div class="site-search">
<div class="trail"><nav class="crumbs" aria-label="Хлебные крошки"><ol role="list" class="list"><li class="item"><a class="link" href="/">${homeLabel}</a></li><li class="item">${separator}<span class="current" aria-current="page">Поиск</span></li></ol></nav></div>
<div class="body">
<h1>Поиск</h1>
<form role="search" action="/${SEARCH_SLUG}">
<label>${magnifier}<input type="search" name="q" value="${query}" maxlength="${QUERY_MAX}" aria-label="Что найти" autocomplete="off"></label>
<button type="submit" class="button" data-appearance="filled">Найти</button>
</form>
${body}
</div>
</div>`
}

/** Страница поиска: форма, а с запросом — и что нашлось */
export async function searchPage(input: ResultsInput) {
  const { index, query, found } = input
  const body =
    query.words.length === 0 ? '' : found.length > 0 ? results(input) : nothing(query, index)
  const heading = query.words.length === 0 ? 'Поиск' : `${query.text} — поиск`
  return {
    content: String(
      await shell({ homeLabel: index.homeLabel || breadcrumbHomeLabel, query: query.text, body }),
    ),
    // Указателя нет — названия сайта не знаем, остаётся заголовок рамки
    title: index.siteName
      ? String(await html`<title>${heading} — ${index.siteName}</title>`)
      : undefined,
  }
}

/** Слишком частые запросы: та же страница, но без поиска */
export const busyPage = async (query: string) =>
  String(
    await shell({
      homeLabel: breadcrumbHomeLabel,
      query,
      body: html`<section class="nothing" role="alert"><h2>Слишком много запросов</h2>
<p>Подождите минуту и нажмите «Найти» ещё раз.</p></section>`,
    }),
  )
