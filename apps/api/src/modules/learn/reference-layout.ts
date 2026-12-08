import {
  defaultLearnReferenceSeo,
  type LearnCabinetTheme,
  type LearnReferenceSeo,
  learnReferencePath,
  telHref,
} from '@averra/schema'
import { learnBrowserColor, learnThemeCss } from '@averra/tokens/learn-theme'
import { html, raw } from 'hono/html'
import { referenceKitCss } from './reference-kit-css'
import { referenceCss } from './reference-styles'

export type ReferenceLayout = { site: LearnCabinetTheme; appUrl: string }
type Breadcrumb = { label: string; href: string }

export const referenceTitle = defaultLearnReferenceSeo.title

const iconPaths = {
  arrow: 'M3.5 9h11M10 4.5L14.5 9 10 13.5',
  chevron: 'M7 4l5 5-5 5',
  external: 'M10 3.5h4.5V8M14.5 3.5L8 10M12.5 10.5v4h-9v-9h4',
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

function header({ site, appUrl }: ReferenceLayout, current: 'page' | 'location') {
  const homeUrl = new URL('./', appUrl).href
  const coursesUrl = new URL('courses', appUrl).href
  const loginUrl = new URL('login', appUrl).href
  return html`<header class="site-header${site.stickyHeader === false ? '' : ' sticky'}">
    <div class="container top">
      <a class="brand" href="${homeUrl}">
        ${site.brand?.logoUrl ? html`<img src="${site.brand.logoUrl}" alt="" />` : ''}
        <span class="brand-name">${site.brand?.text ?? site.name}</span>
      </a>
      <nav class="cabinet-nav" aria-label="Кабинет ученика">
        <a href="${homeUrl}">Главная</a>
        <a href="${coursesUrl}">Курсы</a>
        <a href="${learnReferencePath}" aria-current="${current}">${referenceTitle}</a>
        ${site.siteUrl ? html`<a href="${site.siteUrl}">На сайт ${referenceIcon('external')}</a>` : ''}
      </nav>
      ${site.account ? html`<a href="${loginUrl}" class="account-action">Войти</a>` : ''}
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
  return html`<ul class="contact-icons" role="list" aria-label="Контакты">
    ${links.map(({ href, label, icon }) => html`<li><a href="${href}" aria-label="${label}" title="${label}">${icon}</a></li>`)}
  </ul>`
}

function footer({ contacts, brand, name, siteUrl, account }: LearnCabinetTheme) {
  return html`<footer class="site-footer">
    <div class="container footer-main">
      <div>
        <p class="brand-name">${brand?.text ?? name}</p>
        ${contacts?.address ? html`<address>${contacts.address}</address>` : ''}
      </div>
      ${contactIcons(contacts)}
    </div>
    <div class="container footer-legal">
      <span>© ${new Date().getFullYear()} ${name}</span>
      ${siteUrl ? html`<a href="${siteUrl}">На сайт ${referenceIcon('external')}</a>` : ''}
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
  const title = data.seo?.title || `${data.title} · ${site.name}`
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
        <style>${raw(learnThemeCss(site.theme) + referenceKitCss + referenceCss)}</style>
      </head>
      <body>
        <a class="skip sr-only" href="#reference-content">Перейти к содержанию</a>
        ${header(layout, data.type === 'Article' ? 'location' : 'page')}
        <main id="reference-content" tabindex="-1">${data.body}</main>
        ${footer(site)}
      </body>
    </html>`
}
