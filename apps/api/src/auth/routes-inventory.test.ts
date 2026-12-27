import { afterAll, describe, expect, it } from 'vitest'
import { createTestApi } from '../testing'

// Опись всех маршрутов приложения — из самого Hono (app.routes), а не списком руками: новый
// маршрут попадает в проверку сам. API закрыт по умолчанию (auth/middleware.ts), и эта проверка
// ловит маршрут, который открылся без входа по ошибке: расширили регулярку белого списка или
// смонтировали модуль мимо проверки. Права ролей и токена подробно проверяют access.test.ts и
// тесты модулей; здесь — то, что должно быть закрыто у любого маршрута раздела

const api = await createTestApi({ learnEnabled: true })
const { app, demoSiteId } = api

afterAll(api.close)

type Route = { method: string; path: string }

/** Маршруты под /api без промежуточных обработчиков (use — метод ALL), каждый по разу */
const label = ({ method, path }: Route) => `${method} ${path}`

const routes: Route[] = [
  ...new Map(
    app.routes
      .filter((route) => route.method !== 'ALL' && route.path.startsWith('/api/'))
      .map(({ method, path }): [string, Route] => [label({ method, path }), { method, path }]),
  ).values(),
]

/**
 * Адрес запроса из шаблона Hono: сайт — демо-сайт (у участника и токена на нём есть роль, и
 * запрос доходит до проверки прав), страница — главная, прочие параметры — несуществующий id
 */
function urlOf(path: string) {
  return path
    .replace(/:([A-Za-z0-9_]+)(\{[^}]*\})?\??/g, (_, name: string) =>
      name === 'siteId'
        ? demoSiteId
        : name === 'slug'
          ? 'index'
          : '00000000-0000-4000-8000-000000000000',
    )
    .replace(/\*/g, 'x')
}

function send({ method, path }: Route, headers: Record<string, string> = {}) {
  const withBody = method !== 'GET' && method !== 'HEAD'
  return app.request(urlOf(path), {
    method,
    headers: withBody ? { ...headers, 'content-type': 'application/json' } : headers,
    ...(withBody ? { body: '{}' } : {}),
  })
}

/**
 * Что открыто без входа по замыслу (белый список auth/middleware.ts в шаблонах Hono): эндпоинты
 * Better Auth, здоровье, опубликованное (снимок, иконки, карточки соцсетей, адреса без файла,
 * картинки, предпросмотр по ссылке), «Забыли пароль?», приём приглашения и заявок с форм,
 * личный кабинет сайта (сессию посетителя он проверяет сам); в
 * Learn — открытые страницы кабинета и справочника, коннектор озвучки, уведомление об оплате и
 * маршруты кабинета, которые сами проверяют сессию ученика. Им можно и не быть открытыми: здесь
 * проверяется только, что всё остальное закрыто
 */
const openByDesign = [
  /^[A-Z]+ \/api\/auth\//,
  /^GET \/api\/health(\/ready)?$/,
  /^GET \/api\/preview\//,
  /^GET \/api\/sites\/:siteId\/snapshot$/,
  /^GET \/api\/site\/snapshot$/,
  /^GET \/api\/sites\/:siteId\/icons\//,
  /^GET \/api\/sites\/:siteId\/og\//,
  /^GET \/api\/site\/fallback/,
  /^GET \/api\/media\/[^/]+\/[^/]+$/,
  /^GET \/api\/password-reset$/,
  /^POST \/api\/invitations\/(lookup|register)$/,
  /^POST \/api\/forms\//,
  /^GET \/api\/search$/,
  /^GET \/api\/account(\/(profile|delete|passkey|passkey\.js))?$/,
  /^POST \/api\/account\/(code|enter|register|name|logout|logout-all|delete)$/,
  /^POST \/api\/account\/passkey\/(login-options|login|add-options|add|remove|later)$/,
  /^POST \/api\/learn\/audio\/pair$/,
  /^GET \/api\/learn\/audio\/connector\.mjs$/,
  /^GET \/api\/learn\/app\/audio\//,
  /^POST \/api\/learn\/app\/payments\/notify\//,
  /^GET \/api\/learn\/app\/(theme|logo\/|achievement-image\/|course-cover\/|courses|reference\/)/,
  /^(GET|POST|DELETE) \/api\/learn\/app\/(auth\/|me\/|payments)/,
]

const isOpenByDesign = (route: Route) => openByDesign.some((rule) => rule.test(label(route)))

/** Разделы только владельца установки (requireOwner, requireInstallation) */
const ownerOnly = ['/api/mail', '/api/notifications', '/api/status', '/api/tokens']

/**
 * Персональные данные посетителей и учеников и выгрузка с ними: токену API — никогда
 * (personalData в access.ts), плюс разделы только владельца
 */
const tokenNever = [
  ...ownerOnly,
  '/api/sites/:siteId/leads',
  '/api/sites/:siteId/cabinet',
  '/api/sites/:siteId/notifications',
  '/api/sites/:siteId/export',
  '/api/sites/:siteId/learn/students',
  '/api/sites/:siteId/learn/sales',
]

const under = (prefixes: readonly string[]) => (route: Route) =>
  prefixes.some((prefix) => route.path === prefix || route.path.startsWith(`${prefix}/`))

/**
 * Отказ именно в правах: 401 или 403. Любой 4xx не годится — тело {} и несуществующие id дают 400
 * или 404 и у маршрута, который потерял проверку прав
 */
const denied = (status: number) => status === 401 || status === 403

describe('опись маршрутов', () => {
  it('опись построена: в ней сотни маршрутов, среди них известные закрытые', () => {
    expect(routes.length).toBeGreaterThan(100)
    expect(routes.map(label)).toEqual(
      expect.arrayContaining([
        'GET /api/sites/:siteId/pages',
        'PUT /api/sites/:siteId/pages/:slug',
        'GET /api/sites/:siteId/leads',
        'GET /api/tokens',
      ]),
    )
  })

  it('без входа каждый маршрут вне белого списка — 401 в формате ApiError', async () => {
    const opened: string[] = []
    for (const route of routes.filter((route) => !isOpenByDesign(route))) {
      const res = await send(route)
      const body =
        res.status === 401 ? ((await res.json()) as { error?: { code?: string } }) : undefined
      if (body?.error?.code !== 'unauthorized') {
        opened.push(`${label(route)} → ${res.status}`)
      }
    }
    expect(opened).toEqual([])
  })

  it('редактору разделы владельца установки закрыты', async () => {
    const { headers } = await api.loginAs('editor')
    const checked = routes.filter(under(ownerOnly))
    expect(checked.length).toBeGreaterThan(0)
    const allowed: string[] = []
    for (const route of checked) {
      const res = await send(route, headers)
      if (!denied(res.status)) allowed.push(`${label(route)} → ${res.status}`)
    }
    expect(allowed).toEqual([])
  })

  it('токену API персональные данные и разделы владельца закрыты при любых правах', async () => {
    const { token } = await api.createToken(demoSiteId, 'опись', {
      blocksDraft: true,
      designDraft: true,
      publish: true,
      delete: true,
    })
    const checked = routes.filter(under(tokenNever))
    expect(checked.length).toBeGreaterThan(0)
    const allowed: string[] = []
    for (const route of checked) {
      const res = await send(route, { authorization: `Bearer ${token}` })
      if (!denied(res.status)) allowed.push(`${label(route)} → ${res.status}`)
    }
    expect(allowed).toEqual([])
  })
})
