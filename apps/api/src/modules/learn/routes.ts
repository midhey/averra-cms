import {
  cabinetAchievements,
  LearnAdminCourseParams,
  LearnAdminItemRevisionParams,
  LearnAdminLessonParams,
  LearnAdminRevisionParams,
  LearnAudioKeyParams,
  LearnCabinetSettingsUpdate,
  LearnCourseParams,
  LearnLessonParams,
  LearnLogoParams,
  LearnMediaParams,
  LearnSiteParams,
  learnAchievementMediaTypes,
  learnLessonAudioPhrases,
  learnPlacementAudioPhrases,
} from '@averra/schema'
import { learnBrowserColor, learnThemeCss } from '@averra/tokens/learn-theme'
import { Hono } from 'hono'
import { etag } from 'hono/etag'
import { type AuthEnv, forbidden, notFound, requireSite } from '../../auth/middleware'
import type { Db } from '../../db/client'
import { conflict } from '../../errors'
import type { MediaStorage } from '../../media/storage'
import { settingsChanged } from '../../settings-version'
import { draftVersionQuery, validate } from '../../validate'
import { mediaRepo } from '../media/repo'
import { mediaVariantResponse } from '../media/routes'
import { sitesRepo } from '../sites/repo'
import type { LearnAudioRepo } from './audio-repo'
import { learnAudioFileResponse } from './audio-routes'
import { learnAuthoringRepo } from './authoring-repo'
import { type LearnLandingRebuild, learnAuthoringRoutes } from './authoring-routes'
import { learnSiteBrand, publicLearnTheme } from './cabinet-theme'
import { courseUsesCover } from './course-cover'
import { learnLanding } from './landing'
import { learnReferenceAdminRoutes } from './reference-admin-routes'
import { learnReferenceRepo } from './reference-repo'
import { learnRepo, placementDraftVersion } from './repo'
import { readLearnCabinetSettings, saveLearnCabinetSettings } from './settings'
import type { LearnAuth } from './student-auth'

export function learnAppRoutes(
  db: Db,
  storage: MediaStorage,
  audio: LearnAudioRepo,
  auth?: LearnAuth,
  siteUrl?: string,
  salesEnabled = false,
) {
  const learn = learnRepo(db)
  const sites = sitesRepo(db)
  const media = mediaRepo(db)
  const reference = learnReferenceRepo(db)

  async function publicTheme() {
    const site = await sites.installationSite()
    if (!site) return undefined
    return publicLearnTheme(db, site, siteUrl, Boolean(auth), salesEnabled)
  }

  return (
    new Hono<AuthEnv>()
      // Кабинет присылает If-None-Match с меткой прошлого ответа: на 304 он не скачивает и не
      // разбирает тело заново. Метка — хеш тела, поэтому она верна при любой правке в базе
      .get('/theme', etag(), async (c) => {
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
        const missing = notFound('Логотип не найден')
        if (!site) return c.json(missing, 404)
        const { logo, cabinet } = await learnSiteBrand(db, site)
        if (mediaId !== logo && mediaId !== cabinet.logo?.light && mediaId !== cabinet.logo?.dark)
          return c.json(missing, 404)
        const found = await media.findFiles(mediaId)
        const variant =
          found?.variants.find(({ format }) => format === 'svg' || format === 'webp') ??
          found?.variants[0]
        if (
          !found ||
          found.siteId !== site.id ||
          !variant ||
          (mediaId !== logo && !learnAchievementMediaTypes.some((type) => type === found.mimeType))
        )
          return c.json(missing, 404)
        return mediaVariantResponse(c, storage, found, variant, 'no-cache')
      })
      .get('/achievement-image/:mediaId', validate('param', LearnMediaParams), async (c) => {
        const { mediaId } = c.req.valid('param')
        const site = await sites.installationSite()
        const missing = notFound('Картинка достижения не найдена')
        if (
          !site ||
          !cabinetAchievements(readLearnCabinetSettings(site.settings)).some(
            (item) => item.mediaId === mediaId,
          )
        )
          return c.json(missing, 404)
        const found = await media.findFiles(mediaId)
        if (
          !found ||
          found.siteId !== site.id ||
          !learnAchievementMediaTypes.some((type) => type === found.mimeType)
        )
          return c.json(missing, 404)
        const variant = found.variants
          .filter(({ format }) => format === 'svg' || format === 'webp' || format === 'png')
          .sort((a, b) => a.width - b.width)[0]
        if (!variant) return c.json(missing, 404)
        return mediaVariantResponse(c, storage, found, variant, 'no-cache')
      })
      .get('/courses', etag(), async (c) => {
        const site = await sites.installationSite()
        return c.json(site ? await learn.publishedOutlines(site.id) : [], 200)
      })
      .get('/course-cover/:mediaId', validate('param', LearnMediaParams), async (c) => {
        const { mediaId } = c.req.valid('param')
        const site = await sites.installationSite()
        const missing = notFound('Обложка курса не найдена')
        if (!site || !(await courseUsesCover(db, site.id, mediaId, 'published')))
          return c.json(missing, 404)
        const found = await media.findFiles(mediaId)
        if (!found || found.siteId !== site.id) return c.json(missing, 404)
        const webp = found.variants
          .filter(({ format }) => format === 'webp')
          .sort((a, b) => a.width - b.width)
        const variant = webp.find(({ width }) => width >= 640) ?? webp.at(-1) ?? found.variants[0]
        if (!variant) return c.json(missing, 404)
        return mediaVariantResponse(c, storage, found, variant, 'no-cache')
      })
      .get('/audio/:key', validate('param', LearnAudioKeyParams), async (c) => {
        const site = await sites.installationSite()
        if (!site) return c.json(notFound('Запись не найдена'), 404)
        return learnAudioFileResponse(c, audio, site.id, c.req.valid('param').key)
      })
      .get('/courses/:slug', validate('param', LearnCourseParams), etag(), async (c) => {
        const { slug } = c.req.valid('param')
        const site = await sites.installationSite()
        const student = site && (await auth?.student(c.req.raw, site.id))
        c.header('Vary', 'Cookie')
        c.header('Cache-Control', 'private, no-store')
        const course = site && (await learn.publishedCourse(site.id, slug, student?.id))
        if (!course) return c.json(notFound('Курс не найден'), 404)
        return c.json(course, 200)
      })
      .get(
        '/courses/:slug/lessons/:id',
        validate('param', LearnLessonParams),
        etag(),
        async (c) => {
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
          if (!site || !lesson.published) return c.json(notFound('Урок не найден'), 404)
          const referenceSlug = lesson.published.grammarRef
            ? await reference.publishedKey(site.id, lesson.published.grammarRef)
            : undefined
          const recordings = await audio.available(
            site.id,
            site.settings,
            learnLessonAudioPhrases(lesson.published),
          )
          return c.json(
            { id, access: lesson.access, ...lesson.published, referenceSlug, audio: recordings },
            200,
          )
        },
      )
      .get('/courses/:slug/placement', validate('param', LearnCourseParams), etag(), async (c) => {
        const { slug } = c.req.valid('param')
        const site = await sites.installationSite()
        const questions = site && (await learn.publishedPlacement(site.id, slug))
        if (!site || !questions) return c.json(notFound('Тест уровня не найден'), 404)
        const recordings = await audio.available(
          site.id,
          site.settings,
          learnPlacementAudioPhrases(questions),
        )
        return c.json({ questions, audio: recordings }, 200)
      })
  )
}

export function learnAdminRoutes(db: Db, appUrl?: string, rebuild: LearnLandingRebuild = {}) {
  const learn = learnRepo(db)
  const sites = sitesRepo(db)
  const history = requireSite(db, 'learn.history')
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
      validate('json', LearnCabinetSettingsUpdate),
      draftVersionQuery,
      async (c) => {
        const saved = await saveLearnCabinetSettings(
          db,
          c.req.valid('param').siteId,
          c.req.valid('json'),
          c.req.valid('query').version,
        )
        if (!saved) return c.json(notFound('Сайт не найден'), 404)
        if (saved === 'changed') return c.json(settingsChanged(), 409)
        if (saved.issues)
          return c.json(conflict('Проверьте картинки в настройках кабинета', saved.issues), 409)
        return c.json(saved.settings, 200)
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
        return c.json({ draft, published, version: placementDraftVersion(draft) }, 200)
      },
    )
    .get(
      '/courses/:slug/revisions',
      validate('param', LearnAdminCourseParams),
      history,
      async (c) => {
        const { siteId, slug } = c.req.valid('param')
        return c.json(await learn.revisions(siteId, slug), 200)
      },
    )
    .get(
      '/courses/:slug/lessons/:id/revisions',
      validate('param', LearnAdminLessonParams),
      history,
      async (c) => {
        const { siteId, slug, id } = c.req.valid('param')
        return c.json(await learn.revisions(siteId, slug, id), 200)
      },
    )
    .get(
      '/courses/:slug/revisions/:revisionId',
      validate('param', LearnAdminRevisionParams),
      history,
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
      history,
      async (c) => {
        const { siteId, slug, id } = c.req.valid('param')
        return c.json(await learn.unitRevisions(siteId, slug, id), 200)
      },
    )
    .get(
      '/courses/:slug/units/:id/revisions/:revisionId',
      validate('param', LearnAdminItemRevisionParams),
      history,
      async (c) => {
        const { siteId, slug, id, revisionId } = c.req.valid('param')
        const revision = await learn.unitRevision(siteId, slug, id, revisionId)
        return revision ? c.json(revision, 200) : c.json(notFound('Версия не найдена'), 404)
      },
    )
    .route('/courses', learnReferenceAdminRoutes(db, appUrl))
    .route('/courses', learnAuthoringRoutes(db, rebuild))
}
