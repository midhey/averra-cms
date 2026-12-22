import {
  type FooterContacts,
  type LeadSource,
  type LeadStatus,
  leadFormLabel,
  type Theme,
} from '@averra/schema'
import { themeToCss } from '@averra/tokens'
import { html, raw } from 'hono/html'
import type { HtmlEscapedString } from 'hono/utils/html'
import type { StoredLeadField } from '../../db/schema'
import { displayValue } from '../leads/service'
import { cabinetPageCss } from './page-css'
import { cabinetConsent } from './service'

// Страницы личного кабинета: обычный HTML и формы, без JavaScript. Рамку — шапку, подвал и тему
// клиента — собирает рендерер вместе с сайтом (/_averra/account), сюда подставляется содержимое.
// Всё, что ввёл человек, подставляет html`…` с экранированием

type Html = HtmlEscapedString | Promise<HtmlEscapedString>

/** Место содержимого в рамке. Тот же текст пишет рендерер (routes/page.astro) */
export const ACCOUNT_SLOT = '<div data-averra-account=""></div>'
const TITLE = /<title>[^<]*<\/title>/

/**
 * Скриптов на страницах кабинета нет вовсе — ни своих, ни счётчиков: сюда попадают персональные
 * данные. Формы уходят только на свой сайт
 */
export const CABINET_HEADERS = {
  'Content-Security-Policy':
    "default-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'same-origin',
  'Cache-Control': 'private, no-store',
} as const

/** Полная страница: рамка сайта, а если она ещё не собрана — простая в той же теме */
export async function cabinetPage({
  frame,
  theme,
  siteName,
  title,
  body,
}: {
  frame: string | undefined
  theme: Theme
  siteName: string
  title: string
  body: Html
}) {
  const content = String(
    await html`<style>${raw(cabinetPageCss)}</style><div class="account">${body}</div>`,
  )
  const heading = String(await html`<title>${title} — ${siteName}</title>`)
  if (frame?.includes(ACCOUNT_SLOT)) {
    // Функцией: в строке замены «$&» из имени или заявки что-нибудь подставил бы сам JavaScript
    return frame.replace(ACCOUNT_SLOT, () => content).replace(TITLE, () => heading)
  }
  return String(
    await html`<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
${raw(heading)}
<style>${raw(`${themeToCss(theme)}body{margin:0;color:var(--color-text);background:var(--color-background);font:1rem/1.55 var(--font-body)}`)}</style>
</head>
<body><main><p class="account-home"><a href="/">${siteName}</a></p>${raw(content)}</main></body>
</html>`,
  )
}

const errorId = (name: string) => `${name}-error`
function field({
  name,
  label,
  value = '',
  error,
  attributes,
}: {
  name: string
  label: string
  value?: string
  error?: string | undefined
  attributes: Html
}) {
  return html`<div class="field">
<label for="${name}">${label}</label>
<input id="${name}" name="${name}" value="${value}" required ${attributes}${error ? html` aria-invalid="true" aria-describedby="${errorId(name)}"` : ''}>
${error ? html`<p class="error" id="${errorId(name)}">${error}</p>` : ''}
</div>`
}

export const loginBody = ({
  email = '',
  error,
}: {
  email?: string
  error?: string | undefined
} = {}) =>
  html`<div class="narrow">
<h1>Вход в кабинет</h1>
<p class="muted">Пришлём на почту код. Аккаунта ещё нет — создадим после кода.</p>
<form method="post" action="/account/code">
${field({ name: 'email', label: 'Почта', value: email, error, attributes: html`type="email" autocomplete="email" maxlength="254"` })}
<button class="button">Получить код</button>
</form>
</div>`

export const codeBody = ({ email, error }: { email: string; error?: string | undefined }) =>
  html`<div class="narrow">
<h1>Введите код</h1>
<p>Отправили на <b>${email}</b>. Код действует 10 минут.</p>
<form method="post" action="/account/enter">
<input type="hidden" name="email" value="${email}">
${field({ name: 'code', label: 'Код из письма', error, attributes: html`class="code" inputmode="numeric" autocomplete="one-time-code" maxlength="12" autofocus` })}
<button class="button">Войти</button>
</form>
<div class="links">
<a href="/account">Другая почта</a>
<form method="post" action="/account/code"><input type="hidden" name="email" value="${email}"><button class="link">Прислать ещё раз</button></form>
</div>
</div>`

export const registerBody = ({
  email,
  confirmation,
  name,
  policyUrl,
  errors = {},
}: {
  email: string
  confirmation: string
  name: string
  policyUrl: string
  errors?: { name?: string | undefined; consent?: string | undefined }
}) => {
  const [before, link, after] = cabinetConsent
  return html`<div class="narrow">
<h1>Последний шаг</h1>
<p class="muted">Почта подтверждена. Осталось познакомиться.</p>
<form method="post" action="/account/register">
<input type="hidden" name="email" value="${email}">
<input type="hidden" name="confirmation" value="${confirmation}">
${field({ name: 'name', label: 'Имя', value: name, error: errors.name, attributes: html`autocomplete="name" maxlength="80"` })}
<div>
<label class="consent"><input type="checkbox" name="consent" value="1" required${errors.consent ? html` aria-invalid="true" aria-describedby="${errorId('consent')}"` : ''}><span>${before}<a href="${policyUrl}">${link}</a>${after}</span></label>
${errors.consent ? html`<p class="error" id="${errorId('consent')}">${errors.consent}</p>` : ''}
</div>
<button class="button">Создать кабинет</button>
</form>
</div>`
}

export const messageBody = ({
  title,
  message,
  link,
}: {
  title: string
  message: string
  link?: { href: string; label: string }
}) => html`<div class="narrow">
<h1>${title}</h1>
<p>${message}</p>
${link ? html`<p><a class="button" href="${link.href}">${link.label}</a></p>` : ''}
</div>`

const tab = (href: string, label: string, current: boolean) =>
  html`<a href="${href}"${current ? html` aria-current="page"` : ''}>${label}</a>`
const tabs = (
  current: 'requests' | 'profile',
) => html`<nav class="tabs" aria-label="Личный кабинет">
${tab('/account', 'Заявки', current === 'requests')}
${tab('/account/profile', 'Профиль', current === 'profile')}
<form method="post" action="/account/logout"><button class="link">Выйти</button></form>
</nav>`

export type CabinetRequest = {
  source: LeadSource
  formTitle: string
  data: StoredLeadField[]
  status: LeadStatus
  createdAt: Date
}

const dateTime = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'Europe/Moscow',
})
const requestCard = (request: CabinetRequest, open: boolean) => {
  const fields = request.data.filter(({ value }) => value !== '')
  return html`<li><details class="card request"${open ? html` open` : ''}>
<summary>
<span class="what"><b>${leadFormLabel(request)}</b><time datetime="${request.createdAt.toISOString()}">${dateTime.format(request.createdAt)} (МСК)</time></span>
<span class="tag" data-status="${request.status}">${request.status === 'new' ? 'Получена' : 'Обработана'}</span>
</summary>
<dl>${fields.map((item) => html`<dt>${item.label}</dt><dd>${displayValue(item)}</dd>`)}</dl>
</details></li>`
}

export function requestsBody({
  name,
  requests,
  formHref,
  contacts,
}: {
  name: string
  requests: CabinetRequest[]
  /** Форма заявки на сайте. Нет формы — не предлагаем */
  formHref: string | undefined
  contacts: { label: string; href: string }[]
}) {
  return html`<h1>${name ? `${name}, здравствуйте!` : 'Здравствуйте!'}</h1>
${tabs('requests')}
<div class="columns" data-aside="${contacts.length > 0}">
${
  requests.length > 0
    ? html`<section aria-label="Мои заявки"><ul class="requests">${requests.map((request, index) => requestCard(request, index === 0))}</ul>
${formHref ? html`<p><a class="button" data-look="outline" href="${formHref}">Новая заявка</a></p>` : ''}</section>`
    : html`<section class="card pad"><h2>Заявок пока нет</h2>
<p class="muted">Здесь появятся заявки, которые вы отправите с сайта: что написали и обработаны ли они.</p>
${formHref ? html`<p><a class="button" href="${formHref}">Оставить заявку</a></p>` : ''}</section>`
}
${
  contacts.length > 0
    ? html`<aside class="card pad"><h2>Есть вопрос?</h2>
<p class="muted">Напишите или позвоните нам.</p>
<ul class="contacts">${contacts.map(({ label, href }) => html`<li><a href="${href}">${label}</a></li>`)}</ul></aside>`
    : ''
}
</div>`
}

export const profileBody = ({
  name,
  email,
  saved = false,
  error,
}: {
  name: string
  email: string
  saved?: boolean
  error?: string | undefined
}) => html`<h1>Профиль</h1>
${tabs('profile')}
<div class="cards">
<section class="card pad"><h2>Обо мне</h2>
${saved ? html`<p class="done" role="status">Имя сохранено</p>` : ''}
<form method="post" action="/account/name">
${field({ name: 'name', label: 'Имя', value: name, error, attributes: html`autocomplete="name" maxlength="80"` })}
<div class="field"><b>Почта</b><span>${email}</span><small class="muted">На неё приходит код для входа.</small></div>
<button class="button">Сохранить</button>
</form></section>
<div class="cards-column">
<section class="card pad"><h2>Вход</h2>
<p class="muted">Пароля нет: каждый раз присылаем новый код. Входили на чужом компьютере — завершите вход везде.</p>
<form method="post" action="/account/logout-all"><button class="button" data-look="outline">Выйти на всех устройствах</button></form></section>
<section class="card pad"><h2>Удаление аккаунта</h2>
<p class="muted">Удалим имя, почту и доступ в кабинет.</p>
<p><a class="button" data-look="danger" href="/account/delete">Удалить аккаунт</a></p></section>
</div>
</div>`

export const deleteBody = ({ losses }: { losses: string[] }) => html`<div class="narrow">
<h1>Удалить аккаунт?</h1>
<p>Имя, почта и доступ в кабинет удалятся сразу, вернуть их нельзя.</p>
${losses.map((loss) => html`<p class="warning"><b>Вместе с аккаунтом удалится</b> ${loss}.</p>`)}
<p class="muted">Заявки, которые вы отправили, останутся у владельца сайта на срок из политики обработки данных.</p>
<form method="post" action="/account/delete"><button class="button" data-look="danger">Удалить навсегда</button></form>
<p><a href="/account/profile">Не удалять</a></p>
</div>`

/** Способы связи из «Организации»: телефон, почта и соцсети */
export function contactLinks(
  contacts: FooterContacts,
  socials: { label: string; href: string }[],
  phoneHref: (phone: string) => string,
) {
  return [
    ...(contacts.phone ? [{ label: contacts.phone, href: phoneHref(contacts.phone) }] : []),
    ...(contacts.email ? [{ label: contacts.email, href: `mailto:${contacts.email}` }] : []),
    ...socials,
  ]
}
