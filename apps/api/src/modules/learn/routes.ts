import {
  footerContacts,
  LearnAdminCourseParams,
  LearnAdminItemRevisionParams,
  LearnAdminLessonParams,
  LearnAdminRevisionParams,
  LearnCabinetSettings,
  LearnCourseParams,
  LearnLessonParams,
  LearnLogoParams,
  LearnSiteParams,
  MAIN_PAGE_SLUG,
  socialLinks,
} from '@averra/schema'
import { learnBrowserColor, learnThemeCss } from '@averra/tokens/learn-theme'
import { Hono } from 'hono'
import { etag } from 'hono/etag'
import { type AuthEnv, forbidden, notFound, requireSite } from '../../auth/middleware'
import type { Db } from '../../db/client'
import type { MediaStorage } from '../../media/storage'
import { validate } from '../../validate'
import { publishedHeader } from '../header/read'
import { mediaRepo } from '../media/repo'
import { mediaVariantResponse } from '../media/routes'
import { readStoredSettings } from '../settings/read'
import { effectiveSiteUrl } from '../settings/repo'
import { sitesRepo } from '../sites/repo'
import { publishedTheme } from '../theme/read'
import { learnAuthoringRepo } from './authoring-repo'
import { learnAuthoringRoutes } from './authoring-routes'
import { learnLanding } from './landing'
import { learnRepo } from './repo'
import { readLearnCabinetSettings, saveLearnCabinetSettings } from './settings'
import type { LearnAuth } from './student-auth'
import { learnPolicyUrl } from './student-routes'

export function learnAppRoutes(
  db: Db,
  storage: MediaStorage,
  auth?: LearnAuth,
  siteUrl?: string,
  salesEnabled = false,
) {
  const learn = learnRepo(db)
  const sites = sitesRepo(db)
  const media = mediaRepo(db)

  async function siteBrand(site: NonNullable<Awaited<ReturnType<typeof sites.installationSite>>>) {
    const settings = readStoredSettings(site.settings)
    const main = await sites.findPage(site.id, MAIN_PAGE_SLUG)
    const header = publishedHeader(site)
    const logo =
      header?.brand === 'text'
        ? null
        : (header?.logo ?? (main?.published ? settings.organization.logo : null))
    return {
      settings,
      main,
      logo,
      header,
      brand: {
        logoUrl: logo ? `/api/learn/app/logo/${logo}` : null,
        text: (header && header.brand !== 'image' && header.logoText) || site.name,
        mark: header?.brand === 'text' ? header.logoMark : '',
      },
    }
  }

  async function publicTheme() {
    const site = await sites.installationSite()
    if (!site) return undefined
    const { settings, main, brand, header } = await siteBrand(site)
    const { phone, email, address, socials } = footerContacts(settings.organization)
    return {
      name: site.name,
      brand,
      theme: publishedTheme(site),
      siteUrl: effectiveSiteUrl(settings, siteUrl),
      stickyHeader: header?.sticky ?? true,
      achievementIcons: readLearnCabinetSettings(site.settings).achievementIcons,
      contacts: main?.published
        ? { phone, email, address, socials: socialLinks([...new Set(socials)]) }
        : null,
      account: auth ? { policyUrl: learnPolicyUrl(site, siteUrl) } : null,
      ...(salesEnabled && { salesEnabled: true as const }),
    }
  }

  return new Hono<AuthEnv>()
    .get('/theme', async (c) => {
      const data = await publicTheme()
      return data ? c.json(data, 200) : c.json(notFound('Сайт не найден'), 404)
    })
    .get('/theme.js', etag({ weak: true }), async (c) => {
      const data = await publicTheme()
      if (!data) return c.json(notFound('Сайт не найден'), 404)
      // Кабинет не применяет фон-картинку страниц и CSS окон сайта.
      const { background: _background, windowCss: _windowCss, ...theme } = data.theme
      const bootstrap = JSON.stringify({ ...data, theme }).replaceAll('<', '\\u003c')
      const css = `${learnThemeCss(theme)}:root{background:var(--color-background)}`
      return c.body(
        `(() => {
  const data = ${bootstrap};
  const style = document.createElement('style');
  style.id = 'learn-site-theme';
  style.textContent = ${JSON.stringify(css)};
  document.head.append(style);
  document.querySelector('meta[name="theme-color"]').content = ${JSON.stringify(learnBrowserColor(theme))};
  document.title = data.name;
  window.__averraLearnTheme = data;
})();`,
        200,
        {
          'Cache-Control': 'public, no-cache',
          'Content-Type': 'text/javascript; charset=utf-8',
          'X-Content-Type-Options': 'nosniff',
        },
      )
    })
    .get('/logo/:mediaId', validate('param', LearnLogoParams), async (c) => {
      const { mediaId } = c.req.valid('param')
      const site = await sites.installationSite()
      // У кабинета отдельный домен. Через него нужен только выбранный логотип сайта установки.
      if (!site || (await siteBrand(site)).logo !== mediaId)
        return c.json(notFound('Логотип не найден'), 404)
      const found = await media.findFiles(mediaId)
      const variant =
        found?.variants.find(({ format }) => format === 'svg' || format === 'webp') ??
        found?.variants[0]
      if (!found || found.siteId !== site.id || !variant)
        return c.json(notFound('Логотип не найден'), 404)
      return mediaVariantResponse(c, storage, found, variant, 'no-cache')
    })
    .get('/courses', async (c) => {
      const site = await sites.installationSite()
      return c.json(site ? await learn.publishedOutlines(site.id) : [], 200)
    })
    .get('/courses/:slug', validate('param', LearnCourseParams), async (c) => {
      const { slug } = c.req.valid('param')
      const site = await sites.installationSite()
      const student = site && (await auth?.student(c.req.raw, site.id))
      c.header('Vary', 'Cookie')
      c.header('Cache-Control', 'private, no-store')
      const course = site && (await learn.publishedCourse(site.id, slug, student?.id))
      if (!course) return c.json(notFound('Курс не найден'), 404)
      return c.json(course, 200)
    })
    .get('/courses/:slug/lessons/:id', validate('param', LearnLessonParams), async (c) => {
      const { slug, id } = c.req.valid('param')
      const site = await sites.installationSite()
      const student = site && (await auth?.student(c.req.raw, site.id))
      c.header('Vary', 'Cookie')
      c.header('Cache-Control', 'private, no-store')
      const lesson = site && (await learn.publishedLesson(site.id, slug, id, student?.id))
      if (!lesson) return c.json(notFound('Урок не найден'), 404)
      if (!lesson.published && lesson.access === 'locked') {
        return c.json(forbidden('Урок закрыт. Доступ может открыть администратор курса'), 403)
      }
      if (!lesson.published) return c.json(notFound('Урок не найден'), 404)
      return c.json({ id, access: lesson.access, ...lesson.published }, 200)
    })
    .get('/courses/:slug/placement', validate('param', LearnCourseParams), async (c) => {
      const { slug } = c.req.valid('param')
      const site = await sites.installationSite()
      const questions = site && (await learn.publishedPlacement(site.id, slug))
      if (!questions) return c.json(notFound('Тест уровня не найден'), 404)
      return c.json({ questions }, 200)
    })
}

export function learnAdminRoutes(db: Db, appUrl?: string) {
  const learn = learnRepo(db)
  const sites = sitesRepo(db)
  const read = requireSite(db, 'learn.read')
  const draft = requireSite(db, 'learn.edit')
  const manage = requireSite(db, 'learn.manage')
  return new Hono<AuthEnv>()
    .get(
      '/landing',
      validate('param', LearnSiteParams),
      requireSite(db, 'page.edit'),
      async (c) => {
        return c.json(await learnLanding(db, c.req.valid('param').siteId, appUrl), 200)
      },
    )
    .get('/settings', validate('param', LearnSiteParams), manage, async (c) => {
      const site = await sites.find(c.req.valid('param').siteId)
      return site
        ? c.json(readLearnCabinetSettings(site.settings), 200)
        : c.json(notFound('Сайт не найден'), 404)
    })
    .put(
      '/settings',
      validate('param', LearnSiteParams),
      manage,
      validate('json', LearnCabinetSettings),
      async (c) => {
        const saved = await saveLearnCabinetSettings(
          db,
          c.req.valid('param').siteId,
          c.req.valid('json'),
        )
        return saved ? c.json(saved, 200) : c.json(notFound('Сайт не найден'), 404)
      },
    )
    .get('/courses', validate('param', LearnSiteParams), draft, async (c) => {
      const { siteId } = c.req.valid('param')
      return c.json(await learn.adminCourses(siteId), 200)
    })
    .get('/courses/:slug', validate('param', LearnAdminCourseParams), draft, async (c) => {
      const { siteId, slug } = c.req.valid('param')
      const course = await learn.adminCourse(siteId, slug)
      if (!course) return c.json(notFound('Курс не найден'), 404)
      const counts = await learnAuthoringRepo(db).exerciseCounts(course.id)
      return c.json(
        {
          ...course,
          units: course.units.map((unit) => ({
            ...unit,
            lessons: unit.lessons.map((lesson) => ({
              ...lesson,
              exerciseCount: counts.get(lesson.id) ?? 0,
            })),
          })),
        },
        200,
      )
    })
    .get(
      '/courses/:slug/lessons/:id',
      validate('param', LearnAdminLessonParams),
      draft,
      async (c) => {
        const { siteId, slug, id } = c.req.valid('param')
        const row = await learn.adminLesson(siteId, slug, id)
        if (!row) return c.json(notFound('Урок не найден'), 404)
        return c.json(
          { ...row.lesson, unitKey: row.unitKey, effectiveAccess: row.effectiveAccess },
          200,
        )
      },
    )
    .get(
      '/courses/:slug/placement',
      validate('param', LearnAdminCourseParams),
      draft,
      async (c) => {
        const { siteId, slug } = c.req.valid('param')
        const bank = await learn.adminPlacement(siteId, slug)
        if (!bank) return c.json(notFound('Курс не найден'), 404)
        const { draft, published } = bank
        if (draft === null) return c.json(notFound('У курса нет теста уровня'), 404)
        return c.json({ draft, published }, 200)
      },
    )
    .get('/courses/:slug/revisions', validate('param', LearnAdminCourseParams), read, async (c) => {
      const { siteId, slug } = c.req.valid('param')
      return c.json(await learn.revisions(siteId, slug), 200)
    })
    .get(
      '/courses/:slug/lessons/:id/revisions',
      validate('param', LearnAdminLessonParams),
      read,
      async (c) => {
        const { siteId, slug, id } = c.req.valid('param')
        return c.json(await learn.revisions(siteId, slug, id), 200)
      },
    )
    .get(
      '/courses/:slug/revisions/:revisionId',
      validate('param', LearnAdminRevisionParams),
      read,
      async (c) => {
        const { siteId, slug, revisionId } = c.req.valid('param')
        const revision = await learn.revision(siteId, slug, revisionId)
        if (!revision) return c.json(notFound('Версия не найдена'), 404)
        return c.json(revision, 200)
      },
    )
    .get(
      '/courses/:slug/units/:id/revisions',
      validate('param', LearnAdminLessonParams),
      read,
      async (c) => {
        const { siteId, slug, id } = c.req.valid('param')
        return c.json(await learn.unitRevisions(siteId, slug, id), 200)
      },
    )
    .get(
      '/courses/:slug/units/:id/revisions/:revisionId',
      validate('param', LearnAdminItemRevisionParams),
      read,
      async (c) => {
        const { siteId, slug, id, revisionId } = c.req.valid('param')
        const revision = await learn.unitRevision(siteId, slug, id, revisionId)
        return revision ? c.json(revision, 200) : c.json(notFound('Версия не найдена'), 404)
      },
    )
    .route('/courses', learnAuthoringRoutes(db))
}
