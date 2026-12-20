import {
  defaultTheme,
  defaultThemePalette,
  demoSiteId,
  legacyTheme,
  readTheme,
  Theme,
  themePresets,
} from '@averra/schema'
import { eq } from 'drizzle-orm'
import sharp from 'sharp'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { sites } from '../../db/schema'
import type { SitePublisher } from '../../publish/queue'
import { createTestApi } from '../../testing'
import { sitesRepo } from '../sites/repo'

// Тема сайта: черновик (PUT), публикация (POST /publish) с пересборкой, контраст как в админке,
// права и совместимость с темой в прежнем формате

type Headers = Record<string, string>
type View = { draft: Theme; published: Theme; unpublished: boolean }

const requested: string[] = []
const publisher: SitePublisher = {
  request: async (siteId) => {
    requested.push(siteId)
  },
}
const api = await createTestApi({ publisher })
afterAll(api.close)
const { app, db } = api

const owner = await api.loginAs('owner')
const url = `/api/sites/${demoSiteId}/theme`
const json = (headers: Headers) => ({ ...headers, 'content-type': 'application/json' })
const read = (headers: Headers = owner.headers) => app.request(url, { headers })
const save = (body: unknown, headers: Headers = owner.headers) =>
  app.request(url, { method: 'PUT', headers: json(headers), body: JSON.stringify(body) })
const publish = (headers: Headers = owner.headers) =>
  app.request(`${url}/publish`, { method: 'POST', headers })

/** Сохранение токеном: API требует от токена версию черновика — её берут из чтения, как MCP */
async function tokenSave(body: unknown, headers: Headers) {
  const { version } = (await (await read(headers)).json()) as { version: string }
  return app.request(`${url}?version=${version}`, {
    method: 'PUT',
    headers: json(headers),
    body: JSON.stringify(body),
  })
}

async function ok(res: Response) {
  expect(res.status, await res.clone().text()).toBe(200)
  return (await res.json()) as View
}

const issues = async (res: Response) =>
  ((await res.json()) as { error: { issues: { path: string; message: string }[] } }).error.issues

const preset = (id: string) => {
  const found = themePresets.find((item) => item.id === id)
  if (!found) throw new Error(`Нет темы ${id}`)
  return found.theme
}

/** Сайт как до редактора тем: только прежняя колонка theme */
async function resetToLegacy(theme: unknown = legacyTheme(defaultTheme)) {
  await db
    .update(sites)
    .set({ theme: theme as never, themePublished: null, themeDraft: null })
    .where(eq(sites.id, demoSiteId))
}

beforeEach(async () => {
  await resetToLegacy()
  requested.length = 0
})

describe('тема в прежнем формате', () => {
  it('сайт до редактора тем читается без потерь: те же цвета, линии из текста и фона', async () => {
    await resetToLegacy({
      ...legacyTheme(defaultTheme),
      fonts: { heading: 'serif', body: 'humanist' },
      radius: 'large',
    })
    const view = await ok(await read())
    expect(view.published.colors).toMatchObject(legacyTheme(defaultTheme).colors)
    expect(view.published.colors.border).toBe(defaultTheme.colors.border)
    expect(view.published.fonts).toEqual({ heading: 'serif', body: 'humanist' })
    expect(view.published.radius).toBe('large')
    expect(view.draft).toEqual(view.published)
    expect(view.unpublished).toBe(false)
  })

  it('снимок для сборки и сайт для админки отдают тему в новом формате', async () => {
    const snapshot = await app.request(`/api/sites/${demoSiteId}/snapshot`)
    const { site } = (await snapshot.json()) as { site: { theme: Theme } }
    expect(Theme.safeParse(site.theme).success).toBe(true)
    const res = await app.request(`/api/sites/${demoSiteId}`, { headers: owner.headers })
    expect(((await res.json()) as { theme: Theme }).theme).toEqual(site.theme)
  })
})

describe('черновик и публикация', () => {
  it('сохранение меняет только черновик: сайт и снимок прежние, сборки нет', async () => {
    const view = await ok(await save(preset('night')))
    expect(view.draft).toEqual(preset('night'))
    expect(view.published).toEqual(defaultTheme)
    expect(view.unpublished).toBe(true)
    expect(requested).toEqual([])
    const snapshot = await app.request(`/api/sites/${demoSiteId}/snapshot`)
    expect(((await snapshot.json()) as { site: { theme: Theme } }).site.theme).toEqual(defaultTheme)
  })

  it('публикация: черновик — на сайт, проекция — в прежнюю колонку, сайт пересобирается', async () => {
    await ok(await save(preset('warm')))
    const view = await ok(await publish())
    expect(view.published).toEqual(preset('warm'))
    expect(view.draft).toEqual(preset('warm'))
    expect(view.unpublished).toBe(false)
    expect(requested).toEqual([demoSiteId])

    const [row] = await db.select().from(sites).where(eq(sites.id, demoSiteId))
    expect(row?.themeDraft).toBeNull()
    // Прежняя версия API строго проверяет старую схему: без линий, шрифты — системные
    expect(row?.theme).toEqual(legacyTheme(preset('warm')))
    expect(row?.theme.fonts).toEqual({ heading: 'serif', body: 'system' })
    expect(readTheme(row?.theme).colors.accent).toBe(preset('warm').colors.accent)

    const snapshot = await app.request(`/api/sites/${demoSiteId}/snapshot`)
    expect(((await snapshot.json()) as { site: { theme: Theme } }).site.theme).toEqual(
      preset('warm'),
    )
  })

  it('без радиуса — средние скругления, как в схеме', async () => {
    const { radius: _radius, ...withoutRadius } = preset('fresh')
    expect((await ok(await save(withoutRadius))).draft.radius).toBe('medium')
  })

  it('отдельное изменение палитры сохраняется, публикуется и сбрасывается', async () => {
    const theme = {
      ...defaultTheme,
      palette: {
        ...defaultThemePalette,
        levels: ['#2a4a38', ...defaultThemePalette.levels.slice(1)],
      },
    }
    expect(await ok(await save(theme))).toEqual({
      draft: theme,
      published: defaultTheme,
      unpublished: true,
      version: expect.any(String),
    })
    expect((await ok(await publish())).published).toEqual(theme)
    expect((await ok(await save(defaultTheme))).unpublished).toBe(true)
    expect((await ok(await publish())).published).toEqual(defaultTheme)
  })
})

describe('версия черновика', () => {
  const saveAt = (body: unknown, version: string) =>
    app.request(`${url}?version=${version}`, {
      method: 'PUT',
      headers: json(owner.headers),
      body: JSON.stringify(body),
    })
  const publishAt = (version: string) =>
    app.request(`${url}/publish?version=${version}`, { method: 'POST', headers: owner.headers })
  const versionOf = async (res: Response) => ((await ok(res)) as View & { version: string }).version

  it('сохранение и публикация с чужой версией — 409, черновик и сайт не меняются', async () => {
    const opened = await versionOf(await read())
    // Пока экран был открыт, черновик сохранили в другом месте (токен, вторая вкладка)
    const next = await versionOf(await saveAt(preset('night'), opened))
    expect(next).not.toBe(opened)
    const stale = await saveAt(preset('warm'), opened)
    expect(stale.status).toBe(409)
    expect(await stale.json()).toMatchObject({ error: { code: 'draft_changed' } })
    expect((await ok(await read())).draft).toEqual(preset('night'))

    // Публикация того, что человек не видел, не проходит, сайт не пересобирается
    expect((await publishAt(opened)).status).toBe(409)
    expect(requested).toEqual([])
    expect((await ok(await publishAt(next))).published).toEqual(preset('night'))
  })

  it('то же содержимое ещё раз — не конфликт: версия — отпечаток черновика', async () => {
    const opened = await versionOf(await read())
    const saved = await versionOf(await saveAt(preset('night'), opened))
    expect(await versionOf(await saveAt(preset('night'), saved))).toBe(saved)
  })

  it('возврат из истории с чужой версией — 409', async () => {
    await ok(await save(preset('warm')))
    await ok(await publish())
    const opened = await versionOf(await read())
    await ok(await save(preset('night')))
    const history = await app.request(`${url}/revisions`, { headers: owner.headers })
    const [revision] = (await history.json()) as { id: string }[]
    const restore = (version: string) =>
      app.request(`${url}/revisions/${revision?.id}/restore?version=${version}`, {
        method: 'POST',
        headers: owner.headers,
      })
    expect((await restore(opened)).status).toBe(409)
    expect((await ok(await read())).draft).toEqual(preset('night'))
    const current = await versionOf(await read())
    expect((await ok(await restore(current))).draft).toEqual(preset('warm'))
  })
})

describe('контраст', () => {
  // Здесь — проводка маршрута (400, путь, текст, ничего не записано). Остальные пары контраста
  // проверяет схема: packages/schema/src/theme.test.ts
  it('непроходящий акцент не сохраняется: 400 с путём до цвета и цифрами', async () => {
    const pale = { ...defaultTheme, colors: { ...defaultTheme.colors, accent: '#ffe066' } }
    const res = await save(pale)
    expect(res.status).toBe(400)
    const found = await issues(res)
    expect(found).toContainEqual({
      path: 'colors.accent',
      message: 'Акцент на фоне (ссылки): контраст 1,3 — нужно не меньше 3,0',
    })
    // Ничего не записано
    expect((await ok(await read())).unpublished).toBe(false)
  })

  it.each(['#ffffff;}body{display:none', '#fff}</style><script>'])(
    'цвет с решёткой и CSS после неё (%s) — 400, в черновик не попадает',
    async (value) => {
      const res = await save({ ...defaultTheme, colors: { ...defaultTheme.colors, accent: value } })
      expect(res.status).toBe(400)
      expect((await issues(res)).map((issue) => issue.path)).toEqual(['colors.accent'])
      expect((await ok(await read())).draft.colors.accent).not.toBe(value)
    },
  )

  it('старая тема с плохим контрастом не публикуется как есть — сначала поправить', async () => {
    await resetToLegacy({
      ...legacyTheme(defaultTheme),
      colors: { ...legacyTheme(defaultTheme).colors, muted: '#cccccc' },
    })
    const res = await publish()
    expect(res.status).toBe(400)
    // Приглушённый не проходит ни на фоне, ни на поверхности: две ошибки у одного поля
    expect((await issues(res)).map((issue) => issue.path)).toEqual(['colors.muted', 'colors.muted'])
    expect(requested).toEqual([])
  })

  it('шрифт не из каталога и цвет не #RRGGBB — 400', async () => {
    const font = { ...defaultTheme, fonts: { heading: 'Comic Sans', body: 'system' } }
    expect((await save(font)).status).toBe(400)
    const color = { ...defaultTheme, colors: { ...defaultTheme.colors, text: 'black' } }
    expect((await save(color)).status).toBe(400)
  })
})

describe('права', () => {
  it('меняет только владелец; администратор сайта и редактор — только читают', async () => {
    for (const role of ['client', 'editor'] as const) {
      const { headers } = await api.loginAs(role)
      expect((await read(headers)).status, role).toBe(200)
      const denied = await save(preset('fresh'), headers)
      expect(denied.status, role).toBe(403)
      expect(await denied.json()).toMatchObject({
        error: { message: 'Черновик темы сайта меняет владелец установки' },
      })
      expect((await publish(headers)).status, role).toBe(403)
    }
  })

  it('токен API тему читает, но не меняет', async () => {
    const { token } = await api.createToken()
    const bearer = { authorization: `Bearer ${token}` }
    expect((await read(bearer)).status).toBe(200)
    const res = await save(preset('fresh'), bearer)
    expect(res.status).toBe(403)
    expect(await res.json()).toMatchObject({
      error: { message: expect.stringMatching(/Черновики темы.*--design-draft on/) },
    })
    expect((await publish(bearer)).status).toBe(403)
  })

  it('без входа — 401, чужой сайт — 404', async () => {
    expect((await app.request(url)).status).toBe(401)
    const other = await api.createSite()
    const editor = await api.loginAs('editor')
    const res = await app.request(`/api/sites/${other}/theme`, { headers: editor.headers })
    expect(res.status).toBe(404)
  })
})

describe('фон-картинка, CSS окон и кольцо фокуса', () => {
  async function uploadPicture() {
    const data = await sharp({
      create: { width: 64, height: 64, channels: 3, background: '#e8dcc8' },
    })
      .png()
      .toBuffer()
    const body = new FormData()
    body.append('file', new File([new Uint8Array(data)], 'grain.png', { type: 'image/png' }))
    const res = await app.request(`/api/sites/${demoSiteId}/media`, {
      method: 'POST',
      headers: owner.headers,
      body,
    })
    expect(res.status, await res.clone().text()).toBe(201)
    return ((await res.json()) as { id: string }).id
  }

  it('CSS окон с ошибкой не сохранить — со строкой; правильный сохраняется', async () => {
    const bad = await save({
      ...defaultTheme,
      windowCss: ':scope { color: var(--color-text) }\nbody { position: fixed }',
    })
    expect(bad.status).toBe(400)
    const found = await issues(bad)
    expect(found[0]?.path).toBe('windowCss')
    expect(found[0]?.message).toMatch(/^Строка 2:/)
    const good = await ok(await save({ ...defaultTheme, windowCss: ':scope { border-radius: 0 }' }))
    expect(good.draft.windowCss).toBe(':scope { border-radius: 0 }')
    expect(good.unpublished).toBe(true)
  })

  it('плохой контраст кольца фокуса — 400 у поля focus', async () => {
    const res = await save({ ...defaultTheme, focus: '#f0f0f0' })
    expect(res.status).toBe(400)
    expect((await issues(res))[0]?.path).toBe('focus')
  })

  it('фон — только картинка медиатеки; пока она в теме, её не удалить, и медиатека говорит где', async () => {
    const missing = await save({
      ...defaultTheme,
      background: { mediaId: '7b0c2a54-0d7b-4b1e-9a6f-3f1f4e2a9c11', size: 'tile' },
    })
    expect(missing.status).toBe(400)
    expect((await issues(missing))[0]?.path).toBe('background.mediaId')

    const mediaId = await uploadPicture()
    const view = await ok(await save({ ...defaultTheme, background: { mediaId, size: 'cover' } }))
    expect(view.draft.background).toEqual({ mediaId, size: 'cover' })
    const library = await app.request(`/api/sites/${demoSiteId}/media`, { headers: owner.headers })
    const item = (
      (await library.json()) as { items: { id: string; usage: unknown[] }[] }
    ).items.find((one) => one.id === mediaId)
    expect(item?.usage).toContainEqual({ kind: 'theme', roles: ['фон страницы'] })
    const removed = await app.request(`/api/sites/${demoSiteId}/media/${mediaId}`, {
      method: 'DELETE',
      headers: owner.headers,
    })
    expect(removed.status).toBe(409)
    const refusal = await removed.text()
    expect(refusal).toContain('«Тема»')
    expect(refusal).toContain('фон страницы')

    // Опубликованная тема с фоном — картинка в снимке сайта для сборки
    await ok(await publish())
    const snapshot = await app.request(`/api/sites/${demoSiteId}/snapshot`)
    const body = (await snapshot.json()) as {
      media: Record<string, unknown>
      site: { theme: Theme }
    }
    expect(body.site.theme.background?.mediaId).toBe(mediaId)
    expect(Object.keys(body.media)).toContain(mediaId)
    // …и в файлах релиза: без папки картинки фон на собранном сайте — 404
    expect(await sitesRepo(db).publishedMediaIds(demoSiteId)).toContain(mediaId)
    await ok(await save(defaultTheme))
    await ok(await publish())
    expect(await sitesRepo(db).publishedMediaIds(demoSiteId)).not.toContain(mediaId)
  })

  it('картинка в CSS окон — только из медиатеки; она в снимке, релизе и «где используется»', async () => {
    const missing = await save({
      ...defaultTheme,
      windowCss: ':scope { background: url(media:7b0c2a54-0d7b-4b1e-9a6f-3f1f4e2a9c11) }',
    })
    expect(missing.status).toBe(400)
    const found = await issues(missing)
    expect(found[0]?.path).toBe('windowCss')
    expect(found[0]?.message).toContain('нет в медиатеке')

    const mediaId = await uploadPicture()
    await ok(
      await save({
        ...defaultTheme,
        windowCss: `:scope { border-top: 6px solid var(--color-accent) }
:scope { background: url(media:${mediaId}) }`,
      }),
    )
    const library = await app.request(`/api/sites/${demoSiteId}/media`, { headers: owner.headers })
    const item = (
      (await library.json()) as { items: { id: string; usage: unknown[] }[] }
    ).items.find((one) => one.id === mediaId)
    // Не «фон страницы»: человек искал бы картинку в поле «Фон-картинка» и не нашёл
    expect(item?.usage).toContainEqual({ kind: 'theme', roles: ['CSS окон'] })
    const removed = await app.request(`/api/sites/${demoSiteId}/media/${mediaId}`, {
      method: 'DELETE',
      headers: owner.headers,
    })
    expect(removed.status).toBe(409)
    const refusal = await removed.text()
    expect(refusal).toContain('CSS окон')
    expect(refusal).not.toContain('фон страницы')

    await ok(await publish())
    const snapshot = await app.request(`/api/sites/${demoSiteId}/snapshot`)
    const body = (await snapshot.json()) as { media: Record<string, unknown> }
    expect(Object.keys(body.media)).toContain(mediaId)
    expect(await sitesRepo(db).publishedMediaIds(demoSiteId)).toContain(mediaId)
    await ok(await save(defaultTheme))
    await ok(await publish())
  })
})

describe('черновики оформления по праву токена', () => {
  it('с правом меняет черновик и вид, без права — подсказка; публикация и снятие закрыты', async () => {
    const granted = await api.createToken(demoSiteId, 'оформление', { designDraft: true })
    const headers = { authorization: `Bearer ${granted.token}` }
    const before = await ok(await read())
    const content = preset('night')
    // Без версии черновика токен его не перезаписывает
    expect((await save(content, headers)).status).toBe(428)
    const saved = await ok(await tokenSave(content, headers))
    expect(saved.draft).toMatchObject(content)
    expect(saved.published).toEqual(before.published)
    expect(saved.unpublished).toBe(true)
    expect(requested).toEqual([])
    expect((await publish(headers)).status).toBe(403)
    await api.setTokenRights(granted.id, { designDraft: false })
    const denied = await save(content, headers)
    expect(denied.status).toBe(403)
    expect(await denied.text()).toContain('--design-draft on')
    const after = await ok(await read())
    expect(after.draft).toEqual(saved.draft)
    expect(after.published).toEqual(before.published)
    expect(requested).toEqual([])
  })
})
