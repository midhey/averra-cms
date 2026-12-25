import { demoSiteId, emailRecipientsVersion, settingsVersion } from '@averra/schema'
import { afterAll, describe, expect, it } from 'vitest'
import { createTestApi } from './testing'

// Версия настроек (?version=): форма сохраняет то, что открыл человек, и не затирает сохранённое
// в другом месте. Одни правила у всех разделов, где настройки сохраняют формой

const api = await createTestApi({ learnEnabled: true })
afterAll(api.close)
const owner = await api.loginAs('owner')
const site = `/api/sites/${demoSiteId}`

const request = (method: string, path: string, body?: unknown) =>
  api.app.request(path, {
    method,
    headers: { ...owner.headers, 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
type Json = Record<string, unknown>
const read = async (path: string) => (await (await request('GET', path)).json()) as Json
const codeOf = async (res: Response) =>
  ((await res.json()) as { error: { code: string } }).error.code

type Recipients = Parameters<typeof emailRecipientsVersion>[0]
type Case = {
  name: string
  method: string
  /** Откуда экран читает настройки и куда пишет */
  from: string
  to: string
  /** Что сохраняют по очереди: чужая правка, своя, ещё одна */
  bodies: [Json, Json, Json]
  versionOf: (view: Json, body: Json) => string
}

const service = (address: string) => ({ recipients: [{ address, events: ['disk.low'] }] })
const cases: Case[] = [
  {
    name: 'настройки сайта',
    method: 'PATCH',
    from: `${site}/settings`,
    to: `${site}/settings`,
    bodies: [
      { redirects: [{ from: '/a', to: '/' }] },
      { redirects: [{ from: '/b', to: '/' }] },
      { redirects: [] },
    ],
    versionOf: (view, body) => settingsVersion(view.settings as Json, Object.keys(body)),
  },
  {
    name: 'настройки кабинета обучения',
    method: 'PUT',
    from: `${site}/learn/settings`,
    to: `${site}/learn/settings`,
    bodies: [
      { achievements: { builtIn: { perfect: { disabled: true } }, custom: [] } },
      { achievements: { builtIn: {}, custom: [] } },
      { achievements: { builtIn: { perfect: { title: 'Без ошибок' } }, custom: [] } },
    ],
    versionOf: (view, body) => settingsVersion(view, Object.keys(body)),
  },
  {
    name: 'озвучка',
    method: 'PUT',
    from: `${site}/learn/audio`,
    to: `${site}/learn/audio/settings`,
    bodies: [
      { enabled: false, voice: 'af_heart', speed: 0.9 },
      { enabled: false, voice: 'bf_emma', speed: 1 },
      { enabled: false, voice: 'af_heart', speed: 1.1 },
    ],
    versionOf: (view, body) =>
      settingsVersion({ ...(view.settings as Json), engine: view.engine }, Object.keys(body)),
  },
  {
    name: 'настройки заявок',
    method: 'PUT',
    from: `${site}/leads/settings`,
    to: `${site}/leads/settings`,
    bodies: [
      { retentionDays: 30, confirmToVisitor: false },
      { retentionDays: 60, confirmToVisitor: false },
      { retentionDays: 90, confirmToVisitor: true },
    ],
    versionOf: (view, body) => settingsVersion(view, Object.keys(body)),
  },
  {
    name: 'адреса уведомлений о заявках',
    method: 'PUT',
    from: `${site}/notifications`,
    to: `${site}/notifications/email`,
    bodies: [
      { addresses: ['one@example.ru'] },
      { addresses: ['two@example.ru', 'three@example.ru'] },
      { addresses: [] },
    ],
    versionOf: (view) => emailRecipientsVersion(view.recipients as Recipients),
  },
  {
    name: 'адреса служебных уведомлений',
    method: 'PUT',
    from: '/api/notifications',
    to: '/api/notifications/service/email',
    bodies: [service('one@example.ru'), service('two@example.ru'), { recipients: [] }],
    versionOf: (view) => emailRecipientsVersion(view.recipients as Recipients),
  },
]

describe.each(cases)('$name', ({ method, from, to, bodies: [theirs, mine, last], versionOf }) => {
  const save = (body: Json, version?: string) =>
    request(method, version === undefined ? to : `${to}?version=${version}`, body)

  it('сохранённое в другом месте не затирается, свежая версия принимается', async () => {
    const opened = versionOf(await read(from), mine)
    expect((await save(theirs)).status).toBe(200)
    const stored = await read(from)

    const refused = await save(mine, opened)
    expect(refused.status).toBe(409)
    expect(await codeOf(refused)).toBe('draft_changed')
    expect(await read(from)).toEqual(stored)

    const accepted = await save(mine, versionOf(stored, mine))
    expect(accepted.status, await accepted.clone().text()).toBe(200)
    // Повтор того же после потерянного ответа: в базе уже ровно это, затирать нечего
    expect((await save(mine, opened)).status).toBe(200)
  })

  it('без версии (прежняя вкладка админки, скрипт) — запись как раньше', async () => {
    expect((await save(last)).status).toBe(200)
  })
})

it('правка другой группы настроек сайта — не конфликт', async () => {
  const body = { verification: { yandex: 'abc123', google: '' } }
  const { settings } = await read(`${site}/settings`)
  const opened = settingsVersion(settings as Json, Object.keys(body))
  const other = { cookies: { mode: 'notice', look: 'card', text: 'Другой текст', policyPage: '' } }
  expect((await request('PATCH', `${site}/settings`, other)).status).toBe(200)
  expect((await request('PATCH', `${site}/settings?version=${opened}`, body)).status).toBe(200)
  expect((await read(`${site}/settings`)).settings).toMatchObject({ ...body, ...other })
})

it('логотип кабинета убрали (null) — версия совпадает с пустым полем в ответе', async () => {
  const path = `${site}/learn/settings`
  const version = settingsVersion(await read(path), ['logo'])
  expect((await request('PUT', `${path}?version=${version}`, { logo: null })).status).toBe(200)
  expect(settingsVersion({ logo: null }, ['logo'])).toBe(version)
})
