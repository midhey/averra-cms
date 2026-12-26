import { canonicalPath, findRedirect, redirectLocation, siteCsp } from '@averra/schema'
import { Hono } from 'hono'
import { siteRoleOf } from '../../auth/access'
import { type AuthEnv, notFound } from '../../auth/middleware'
import type { Db } from '../../db/client'
import { noSiteAccess } from '../../errors'
import { messagePage, PAGE_HEADERS } from '../leads/pages'
import type { LearnForSite } from '../shared/learn-for-site'
import { movedByPath } from '../shared/page-moves'
import { readStoredSettings } from '../shared/stored-settings'
import { sitesRepo } from '../sites/repo'
import { siteSnapshot } from '../sites/snapshot'

// Одна установка — один сайт. Здесь — «сайт, с которым работает пришедший», без id в адресе:
// админка и рендерер узнают по нему id и дальше ходят в /api/sites/:siteId/… как раньше.
// Сайт установки выбирает правило sitesRepo.installationSite (созданный первым)
/** Путь, под которым Caddy домена сайта передаёт сюда адрес, где файла нет (deploy/Caddyfile) */
export const FALLBACK_PREFIX = '/api/site/fallback'

/** Страница 404 текущей версии сайта и CSP той же версии (_averra/csp.txt релиза) */
export type ReleaseNotFoundPage = {
  html: string
  /** Нет файла (сайт собран до появления CSP) — undefined */
  csp: string | undefined
}

/**
 * CSP на случай, когда у релиза нет своей строки: та же политика сайта без интеграций. Скрипты —
 * только файлами со своего источника, без inline
 */
const DEFAULT_SITE_CSP = siteCsp({ metrika: '', ga4: '', origins: [] })

type SiteRoutesDeps = {
  db: Db
  siteUrl: string | undefined
  learn: LearnForSite
  /**
   * Страница 404 текущей версии сайта на сервере (PUBLISH_DIR/main/current/404.html). Нет
   * (разработка, сайт ещё не собран) — короткая страница «Страница не найдена» от API
   */
  notFoundPage?: () => Promise<ReleaseNotFoundPage | undefined>
}

export function siteRoutes({ db, siteUrl, learn, notFoundPage }: SiteRoutesDeps) {
  const repo = sitesRepo(db)

  return (
    new Hono<AuthEnv>()
      // Человек — сайт установки, если у него есть к нему доступ. Токен — сайт, на который он
      // выпущен (в установке это тот же сайт). url — адрес опубликованного сайта (SITE_URL), его
      // домен админка показывает в панели. otherSites — сколько ещё сайтов в базе, только
      // владельцу: участнику и токену чужие сайты не видны
      .get('/', async (c) => {
        const { actor } = c.var
        const site =
          actor.kind === 'token' ? await repo.find(actor.siteId) : await repo.installationSite()
        if (!site) return c.json(notFound('Сайт не найден'), 404)
        if (!(await siteRoleOf(db, actor, site.id))) {
          return c.json(noSiteAccess(), 403)
        }
        const owner = actor.kind === 'user' && actor.user.role === 'owner'
        return c.json({
          id: site.id,
          name: site.name,
          url: siteUrl ?? null,
          otherSites: owner ? (await repo.count()) - 1 : null,
        })
      })

      // Снимок сайта установки для рендерера: в pnpm dev ему не нужен CMS_SITE_ID. Открыт без
      // входа, как /api/sites/:siteId/snapshot (auth/middleware.ts)
      .get('/snapshot', async (c) => {
        const site = await repo.installationSite()
        const snapshot = site ? await siteSnapshot(db, site.id, siteUrl, learn) : undefined
        if (!snapshot) return c.json(notFound('В установке ещё нет сайта'), 404)
        return c.json(snapshot)
      })

      // Адрес на домене сайта, где нет файла: Caddy отдаёт его сюда (handle_errors 404 в
      // deploy/Caddyfile). Редирект из таблицы раздела «SEO» или с прежнего адреса перенесённой
      // страницы или записи — 301, иначе — 404 со страницей 404 текущей версии сайта. Страница главнее редиректа: про существующие файлы Caddy не
      // спрашивает. Открыт без входа (auth/middleware.ts): это посетитель сайта
      .get('/fallback/*', async (c) => {
        const path = c.req.path.slice(FALLBACK_PREFIX.length) || '/'
        const site = await repo.installationSite()
        const to = site && findRedirect(readStoredSettings(site.settings).redirects, path)
        if (to) {
          // Без кеша: таблицу могут поправить, а браузер запоминает 301 надолго. Строка запроса
          // (utm-метки) — та, с которой пришёл посетитель: Caddy при rewrite её сохраняет
          c.header('cache-control', 'no-cache')
          return c.redirect(redirectLocation(to, new URL(c.req.url).search), 301)
        }
        // Страницу перенесли: адрес прежний, а она уже на другом. Таблица из «SEO» главнее — её
        // владелец заполнил сам
        const moved = site && (await movedByPath(db, site.id, path))
        if (moved) {
          c.header('cache-control', 'no-cache')
          return c.redirect(redirectLocation(canonicalPath(moved), new URL(c.req.url).search), 301)
        }
        const page = await notFoundPage?.()
        if (page !== undefined) {
          // HTML сайта не должен рисоваться без CSP ни на каком домене: на домене админки (если
          // запрос туда всё же дошёл) он оказался бы рядом с cookie сессии. Строка — та же, что
          // Caddy домена сайта ставит из csp.txt, поэтому там два одинаковых заголовка ничего не
          // меняют. X-Frame-Options при frame-ancestors браузеры игнорируют, он — для старых
          return c.html(page.html, 404, {
            'cache-control': 'no-cache',
            'content-security-policy': page.csp ?? DEFAULT_SITE_CSP,
            'x-frame-options': 'SAMEORIGIN',
          })
        }
        return c.html(
          messagePage({
            title: 'Страница не найдена',
            message: 'По этому адресу ничего нет. Проверьте адрес или откройте главную страницу.',
            back: '/',
            backLabel: 'На главную',
          }),
          404,
          PAGE_HEADERS,
        )
      })
  )
}
