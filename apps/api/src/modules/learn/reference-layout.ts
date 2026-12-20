import {
  defaultLearnReferenceSeo,
  type LearnCabinetTheme,
  type LearnReferenceSeo,
  learnCabinetNav,
  learnCabinetNavLabel,
  learnPageTitle,
  learnReferencePath,
  learnSiteLinkLabel,
  telHref,
} from '@averra/schema'
import { learnBrowserColor, learnThemeCss } from '@averra/tokens/learn-theme'
import { html, raw } from 'hono/html'
import { referenceScriptPath } from './reference-client'
import { referenceKitCss } from './reference-kit-css'

/**
 * vocabulary — есть ли опубликованные уроки со словарём: по нему, как в кабинете, в шапке
 * появляется пункт «Словарь»
 */
export type ReferenceLayout = { site: LearnCabinetTheme; appUrl: string; vocabulary: boolean }
type Breadcrumb = { label: string; href: string }

export const referenceTitle = defaultLearnReferenceSeo.title

const iconPaths = {
  arrow: 'M3.5 9h11M10 4.5L14.5 9 10 13.5',
  chevron: 'M7 4l5 5-5 5',
  external: 'M10 3.5h4.5V8M14.5 3.5L8 10M12.5 10.5v4h-9v-9h4',
  login: 'M7 3h7.5v12H7 M2.5 9H11m-3-3 3 3-3 3',
  phone:
    'M4 2.5h3l1.5 3.5-1.8 1.1a8 8 0 0 0 4.2 4.2L12 9.5l3.5 1.5v3a1.5 1.5 0 0 1-1.5 1.5A12 12 0 0 1 2.5 4 1.5 1.5 0 0 1 4 2.5z',
  mail: 'M4 3.5h10a1.5 1.5 0 0 1 1.5 1.5v8a1.5 1.5 0 0 1-1.5 1.5H4A1.5 1.5 0 0 1 2.5 13V5A1.5 1.5 0 0 1 4 3.5zM2.5 5.5l6.5 4.5 6.5-4.5',
  send: 'M15.5 3 2.5 8.5l4.5 1.7L8.7 15l2.5-3 3.6 3zM7 10.2 15.5 3',
}

export function referenceIcon(name: keyof typeof iconPaths, size = 16) {
  return html`<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 18 18"
    fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">
    <path d="${iconPaths[name]}" />
  </svg>`
}

/**
 * Крошки — та же разметка, что у Breadcrumbs кабинета (apps/admin/src/ui), и тот же CSS (миксин
 * breadcrumbs в @averra/ui): одна строка, длинное — многоточием, полный текст — в title
 */
export function referenceBreadcrumbs(crumbs: Breadcrumb[]) {
  return html`<nav class="crumbs" aria-label="Хлебные крошки">
    <ol role="list">
      ${crumbs.map(
        ({ label, href }, index) => html`<li>
        ${index === crumbs.length - 1 ? html`<span aria-current="page" title="${label}">${label}</span>` : html`<a href="${href}" title="${label}">${label}</a>`}
      </li>`,
      )}
    </ol>
  </nav>`
}

/**
 * Логотип — та же разметка, что у LearnBrand кабинета, и тот же CSS (миксин learn-brand):
 * картинка с data-image-only, имя — data-part="name", размер — data-size на ссылке. Картинка
 * без светлого варианта в подвале (inverse) не рисуется: остаётся имя, как в кабинете
 */
function brand(site: LearnCabinetTheme, href: string, size = 'medium', tone = 'default') {
  const text = site.brand?.text ?? site.name
  const flourish = site.brand?.flourish
  const imageOnly = site.brand?.imageOnly
  if (imageOnly) {
    const src = tone === 'inverse' ? site.brand?.inverseUrl : site.brand?.logoUrl
    if (src)
      return html`<a class="brand" href="${href}" data-size="${size}"><img src="${src}" alt="${text}" data-image-only /></a>`
  }
  if (flourish) {
    const highlight = flourish.highlight
    const at = highlight ? text.indexOf(highlight) : -1
    return html`<a class="logoText" href="${href}" aria-label="${text}" data-size="${size}" data-tone="${tone}">
      <span data-part="label">${at < 0 ? text : html`${text.slice(0, at)}<em>${highlight}</em>${text.slice(at + highlight.length)}`}</span>
      <svg aria-hidden="true" data-part="flourish" viewBox="0 0 300 20" preserveAspectRatio="none">
        <path d="M4 12C60 4 140 18 200 8s70 4 92 0" stroke-width="4" vector-effect="non-scaling-stroke" />
      </svg>
    </a>`
  }
  return html`<a class="brand" href="${href}" aria-label="${text}" data-size="${size}">
    ${site.brand?.logoUrl && !imageOnly ? html`<img src="${site.brand.logoUrl}" alt="" />` : ''}
    <span data-part="name">${text}</span>
  </a>`
}

function header({ site, appUrl, vocabulary }: ReferenceLayout, current: 'page' | 'location') {
  const homeUrl = new URL('./', appUrl).href
  const loginUrl = new URL('login', appUrl).href
  // Пункты, порядок и подписи — общие с кабинетом (@averra/schema, learnCabinetNav).
  // «На сайт», как в кабинете, только в меню телефона: в строке разделов его нет
  const links = (mobile: boolean) => html`
    ${learnCabinetNav({ vocabulary, reference: true }).map(({ section, label, path }) =>
      section === 'reference'
        ? html`<a href="${path}" aria-current="${current}">${label}${mobile ? html` <span data-part="here">вы здесь</span>` : ''}</a>`
        : html`<a href="${path === '/' ? homeUrl : new URL(path.slice(1), appUrl).href}">${label}</a>`,
    )}
    ${mobile && site.siteUrl ? html`<a href="${site.siteUrl}">${learnSiteLinkLabel} ${referenceIcon('external')}</a>` : ''}
  `
  const siteButton = site.siteButton
  return html`<header class="site-header"${site.stickyHeader === false ? '' : raw(' data-sticky')}>
    <div class="container top" data-part="bar">
      ${brand(site, homeUrl)}
      <nav class="cabinet-nav" aria-label="${learnCabinetNavLabel}">${links(false)}</nav>
      ${site.account ? html`<a href="${loginUrl}" class="ref-button" data-variant="secondary">Войти</a>` : ''}
    </div>
    <div class="container reference-burger">
      ${brand(site, homeUrl, 'small')}
      <details>
        <summary>Меню <span aria-hidden="true" data-part="burger-icon"><span></span><span></span><span></span></span></summary>
        <nav aria-label="${learnCabinetNavLabel}">
          ${links(true)}
          ${
            site.account || siteButton
              ? html`<div data-part="actions">
                ${site.account ? html`<a href="${loginUrl}" class="ref-button" data-variant="secondary">${referenceIcon('login')} Войти в кабинет</a>` : ''}
                ${
                  siteButton
                    ? html`<a href="${siteButton.href}" class="ref-button" data-variant="primary"${siteButton.newTab ? html` target="_blank" rel="noopener noreferrer"` : ''}>
                      ${siteButton.label} ${referenceIcon('arrow')}
                    </a>`
                    : ''
                }
              </div>`
              : ''
          }
        </nav>
      </details>
    </div>
  </header>`
}

function contactIcons(contacts: LearnCabinetTheme['contacts']) {
  if (!contacts) return ''
  const { phone, email, socials } = contacts
  const links = [
    phone && {
      href: telHref(phone),
      label: `Позвонить: ${phone}`,
      icon: referenceIcon('phone', 20),
    },
    email && {
      href: `mailto:${email}`,
      label: `Написать на почту: ${email}`,
      icon: referenceIcon('mail', 20),
    },
    ...socials.map(({ href, label, short }) => ({
      href,
      label,
      icon:
        label === 'Telegram'
          ? referenceIcon('send', 20)
          : html`<span aria-hidden="true">${short ?? label.slice(0, 2)}</span>`,
    })),
  ].filter((link) => typeof link === 'object')
  if (links.length === 0) return ''
  return html`<ul data-part="contacts" role="list" aria-label="Контакты">
    ${links.map(({ href, label, icon }) => html`<li><a href="${href}" aria-label="${label}" title="${label}">${icon}</a></li>`)}
  </ul>`
}

// Подвал — та же разметка, что у кабинета (LearnLayout), и тот же CSS (миксин learn-footer)
function footer({ site, appUrl }: ReferenceLayout) {
  const { contacts, name, siteUrl, account } = site
  return html`<footer class="site-footer">
    <div class="container" data-part="main">
      <div>
        ${brand(site, appUrl, 'small', 'inverse')}
        ${contacts?.address ? html`<address>${contacts.address}</address>` : ''}
      </div>
      ${contactIcons(contacts)}
    </div>
    <div class="container" data-part="legal">
      <span>© ${new Date().getFullYear()} ${name}</span>
      ${siteUrl ? html`<a data-part="site" href="${siteUrl}">${learnSiteLinkLabel} ${referenceIcon('external')}</a>` : ''}
      ${account?.policyUrl ? html`<a href="${account.policyUrl}">Политика конфиденциальности</a>` : ''}
    </div>
  </footer>`
}

export function referencePage(
  layout: ReferenceLayout,
  data: {
    title: string
    description: string
    seo?: LearnReferenceSeo
    breadcrumbs: Breadcrumb[]
    type: 'Article' | 'CollectionPage'
    modified?: Date | null
    body: ReturnType<typeof html>
  },
) {
  const { site, appUrl } = layout
  const absolute = (path: string) => new URL(path, appUrl).href
  const canonical = absolute(data.breadcrumbs.at(-1)?.href ?? learnReferencePath)
  const title = data.seo?.title || learnPageTitle(data.title, site.name)
  const description = data.seo?.description || data.description
  const image = absolute(site.brand?.logoUrl ?? '/learn-icon-512.png')
  const jsonLd = JSON.stringify({
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': data.type,
        ...(data.type === 'Article'
          ? { headline: data.title }
          : { name: data.seo?.title || data.title }),
        description,
        url: canonical,
        inLanguage: 'ru',
        ...(data.modified && { dateModified: data.modified.toISOString() }),
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: data.breadcrumbs.map(({ label, href }, index) => ({
          '@type': 'ListItem',
          position: index + 1,
          name: label,
          item: absolute(href),
        })),
      },
    ],
  }).replaceAll('<', '\\u003c')

  return html`<!doctype html>
    <html lang="ru" data-learn-theme>
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="theme-color" content="${learnBrowserColor(site.theme)}" />
        <title>${title}</title>
        <meta name="description" content="${description}" />
        <link rel="canonical" href="${canonical}" />
        <meta property="og:type" content="${data.type === 'Article' ? 'article' : 'website'}" />
        <meta property="og:title" content="${title}" />
        <meta property="og:description" content="${description}" />
        <meta property="og:url" content="${canonical}" />
        <meta property="og:image" content="${image}" />
        <meta property="og:site_name" content="${site.name}" />
        <meta property="og:locale" content="ru_RU" />
        <script type="application/ld+json">${raw(jsonLd)}</script>
        <link rel="stylesheet" href="/learn-reference-fonts.css" />
        <style>${raw(learnThemeCss(site.theme) + referenceKitCss)}</style>
        <script src="${referenceScriptPath}" defer></script>
      </head>
      <body>
        <a class="skip sr-only" href="#reference-content">Перейти к содержанию</a>
        ${header(layout, data.type === 'Article' ? 'location' : 'page')}
        <main id="reference-content" tabindex="-1">${data.body}</main>
        ${footer(layout)}
      </body>
    </html>`
}
