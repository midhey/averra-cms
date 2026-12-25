import { LearnReferenceParams, learnReferenceArticlePath, learnReferencePath } from '@averra/schema'
import { Hono } from 'hono'
import { etag } from 'hono/etag'
import { html } from 'hono/html'
import type { AuthEnv } from '../../auth/middleware'
import type { Db } from '../../db/client'
import { validate } from '../../validate'
import { PAGE_HEADERS } from '../leads/pages'
import { readStoredSettings } from '../shared/stored-settings'
import { sitesRepo } from '../sites/repo'
import { publicLearnTheme } from './cabinet-theme'
import { referenceCatalog } from './reference-catalog'
import { referenceClientScript, referenceScriptPath } from './reference-client'
import { referenceIndex } from './reference-index'
import { referenceArticlePage } from './reference-page'
import { learnReferenceRepo } from './reference-repo'
import { learnRepo } from './repo'

const pageHeaders = {
  ...PAGE_HEADERS,
  'Cache-Control': 'public, no-cache',
  'Content-Security-Policy':
    "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self'; font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
}
const missingHeaders = { ...pageHeaders, 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' }

export function learnReferenceRoutes({
  db,
  appUrl,
  siteUrl,
  accountsEnabled,
}: {
  db: Db
  appUrl: string | undefined
  siteUrl: string | undefined
  accountsEnabled: boolean
}) {
  const sites = sitesRepo(db)
  const reference = learnReferenceRepo(db)
  const learn = learnRepo(db)
  const revalidate = etag({ weak: true })

  return new Hono<AuthEnv>()
    .get('/grammar', revalidate, async (c) => {
      const site = appUrl && (await sites.installationSite())
      if (!appUrl || !site) return c.text('Справочник не найден', 404, missingHeaders)
      const articles = await reference.listPublished(site.id)
      if (articles.length === 0)
        return c.text('Справочник пока не опубликован', 404, missingHeaders)
      const [theme, vocabulary] = await Promise.all([
        publicLearnTheme(db, site, siteUrl, accountsEnabled),
        learn.hasPublishedVocabulary(site.id),
      ])
      const { learnReferenceSeo } = readStoredSettings(site.settings)
      return c.html(
        referenceIndex(
          { site: theme, appUrl, vocabulary },
          referenceCatalog(articles),
          learnReferenceSeo,
        ),
        200,
        pageHeaders,
      )
    })
    .get(referenceScriptPath, revalidate, (c) => {
      if (!appUrl) return c.text('Справочник не найден', 404, missingHeaders)
      return c.body(referenceClientScript, 200, {
        'Content-Type': 'text/javascript; charset=utf-8',
        'Cache-Control': pageHeaders['Cache-Control'],
        'X-Content-Type-Options': PAGE_HEADERS['X-Content-Type-Options'],
      })
    })
    .get('/grammar/:key', validate('param', LearnReferenceParams), revalidate, async (c) => {
      const { key } = c.req.valid('param')
      const site = appUrl && (await sites.installationSite())
      if (!appUrl || !site) return c.text('Статья не найдена', 404, missingHeaders)
      const article = await reference.publishedArticle(site.id, key)
      if (!article) return c.text('Статья не найдена', 404, missingHeaders)
      const keys = article.content.related.filter((key) => key !== article.key)
      const [theme, topics, lesson, vocabulary] = await Promise.all([
        publicLearnTheme(db, site, siteUrl, accountsEnabled),
        reference.listPublished(site.id, { courseSlug: article.courseSlug, relatedKeys: keys }),
        learn.firstPublishedLessonForReference(site.id, article.key),
        learn.hasPublishedVocabulary(site.id),
      ])
      return c.html(
        referenceArticlePage(
          { site: theme, appUrl, vocabulary },
          article,
          referenceCatalog(topics),
          lesson,
        ),
        200,
        pageHeaders,
      )
    })
    .get('/sitemap.xml', revalidate, async (c) => {
      const site = appUrl && (await sites.installationSite())
      if (!appUrl || !site) return c.text('Карта сайта не найдена', 404, missingHeaders)
      const articles = await reference.listPublished(site.id)
      const absolute = (path: string) => new URL(path, appUrl).href
      const xml = await html`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  ${articles.length ? html`<url><loc>${absolute(learnReferencePath)}</loc></url>` : ''}
  ${articles.map(
    ({ key, publishedAt }) => html`<url>
    <loc>${absolute(learnReferenceArticlePath(key))}</loc>
    ${publishedAt ? html`<lastmod>${publishedAt.toISOString()}</lastmod>` : ''}
  </url>`,
  )}
</urlset>`
      return c.body(xml, 200, { ...pageHeaders, 'Content-Type': 'application/xml; charset=utf-8' })
    })
    .get('/robots.txt', revalidate, (c) => {
      if (!appUrl) return c.text('Файл robots.txt не найден', 404, missingHeaders)
      const sitemap = new URL('/sitemap.xml', appUrl).href
      return c.text(`User-agent: *\nDisallow: /api/\n\nSitemap: ${sitemap}\n`, 200, pageHeaders)
    })
}
