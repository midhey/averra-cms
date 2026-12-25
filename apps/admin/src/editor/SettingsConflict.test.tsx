// @vitest-environment happy-dom
import {
  DRAFT_CHANGED_CODE,
  defaultTheme,
  emailRecipientsVersion,
  SiteSettings,
  settingsVersion,
} from '@averra/schema'
import { cleanup, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { type ReactNode, Suspense } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LeadSettingsSection } from '../leads/LeadSettingsSection'
import { AchievementsScreen } from '../learn/AchievementsScreen'
import { ProviderSettings } from '../learn/ProductsScreen'
import type { SalesSettings } from '../learn/sales-api'
import { LeadRecipientsSection } from '../notifications/LeadRecipientsSection'
import { ServiceRecipientsSection } from '../notifications/ServiceRecipientsSection'
import { queryKeys } from '../queries'
import { VerificationSection } from '../seo/SeoSections'
import type { SettingsView } from '../seo/use-settings-form'
import { renderWithRouter } from '../test/render-with-router'

const siteId = '275e2d57-beea-401f-ba32-10192c3fd5bc'
vi.mock('../use-site', () => ({ useSiteId: () => siteId, useSitePageTitle: () => undefined }))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

type Json = Record<string, unknown>

/** Раздел настроек в памяти: сверяет версию, как API. rest — что ещё спрашивает экран */
function fakeApi(options: {
  path: string
  saved: Json
  versionOf: (saved: Json, body: Json) => string
  apply: (saved: Json, body: Json) => Json
  rest?: Record<string, unknown>
}) {
  const state = { saved: options.saved, writes: [] as Json[] }
  vi.stubGlobal('fetch', async (input: string | URL, init?: RequestInit) => {
    const url = new URL(input, window.location.origin)
    const other = options.rest?.[url.pathname]
    if (other !== undefined) return Response.json(other)
    if (init?.method !== 'PUT' && init?.method !== 'PATCH') return Response.json(state.saved)
    expect(url.pathname).toBe(options.path)
    const body = JSON.parse(String(init.body)) as Json
    if (url.searchParams.get('version') !== options.versionOf(state.saved, body)) {
      return Response.json(
        { error: { code: DRAFT_CHANGED_CODE, message: 'Настройки изменили', issues: [] } },
        { status: 409 },
      )
    }
    state.writes.push(body)
    state.saved = options.apply(state.saved, body)
    return Response.json(state.saved)
  })
  return state
}

const render = (ui: ReactNode) => renderWithRouter(<Suspense>{ui}</Suspense>)
const press = (name: string) => userEvent.click(screen.getByRole('button', { name }))
const loadFresh = () => press('Загрузить свежую версию')
const overwrite = () => press('Сохранить мои правки поверх')
const field = (name: string) => screen.findByRole<HTMLInputElement>('textbox', { name })
async function type(name: string, value: string) {
  const input = await field(name)
  await userEvent.clear(input)
  await userEvent.type(input, value)
}

describe('карточка настроек сайта', () => {
  const settings = SiteSettings.parse({ name: 'Школа' })
  const codes = (yandex: string) => ({ verification: { yandex, google: '' } })
  const viewOf = (change: object = {}) =>
    ({ settings: { ...settings, ...change }, installationUrl: null, url: null }) as Json
  const setup = async () => {
    const api = fakeApi({
      path: `/api/sites/${siteId}/settings`,
      saved: viewOf(),
      versionOf: (saved, body) => settingsVersion(saved.settings as Json, Object.keys(body)),
      apply: (saved, body) => ({ ...saved, settings: { ...(saved.settings as Json), ...body } }),
    })
    const view = api.saved as unknown as SettingsView
    const { queryClient } = await render(<VerificationSection siteId={siteId} view={view} />)
    await field('Яндекс Вебмастер')
    const refetch = () => queryClient.refetchQueries({ queryKey: queryKeys.siteSettings(siteId) })
    return { api, refetch }
  }

  it('код сменили в другом месте: ничего не затёрто, свежая версия заменяет правки', async () => {
    const { api, refetch } = await setup()
    await type('Яндекс Вебмастер', 'abc111')
    api.saved = viewOf(codes('def222'))
    // Фоновое чтение не должно выдать чужую правку за увиденную
    await refetch()
    await press('Сохранить')
    expect((await screen.findByRole('alert')).textContent).toContain('Настройки изменили')
    expect(api.writes).toEqual([])
    expect((await field('Яндекс Вебмастер')).value).toBe('abc111')

    await loadFresh()
    await waitFor(async () => expect((await field('Яндекс Вебмастер')).value).toBe('def222'))
    expect(screen.queryByRole('alert')).toBeNull()
    await waitFor(() => expect(document.activeElement?.textContent).toBe('Сохранить'))
    await type('Яндекс Вебмастер', 'fed333')
    await press('Сохранить')
    await waitFor(() => expect(api.writes).toEqual([codes('fed333')]))
  })

  it('«Сохранить мои правки поверх» записывает правки формы', async () => {
    const { api } = await setup()
    await type('Яндекс Вебмастер', 'abc111')
    api.saved = viewOf(codes('def222'))
    await press('Сохранить')
    await screen.findByRole('alert')
    await overwrite()
    await waitFor(() => expect(api.writes).toEqual([codes('abc111')]))
    await screen.findByText(/Коды сохранены/)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('соседнюю группу сменили в другом месте — не конфликт', async () => {
    const { api } = await setup()
    await type('Яндекс Вебмастер', 'abc111')
    api.saved = viewOf({ description: 'Другое описание' })
    await press('Сохранить')
    await screen.findByText(/Коды сохранены/)
    expect(api.saved.settings).toMatchObject({ description: 'Другое описание', ...codes('abc111') })
  })

  it('нетронутая карточка подхватывает настройки, перечитанные в фоне', async () => {
    const { api, refetch } = await setup()
    api.saved = viewOf(codes('def222'))
    await refetch()
    await waitFor(async () => expect((await field('Яндекс Вебмастер')).value).toBe('def222'))
    expect(screen.queryByText('Не сохранено')).toBeNull()
  })
})

it('кабинет обучения: чужие настройки преподавателя не затираются', async () => {
  const api = fakeApi({
    path: `/api/sites/${siteId}/learn/settings`,
    saved: { achievementIcons: {} },
    versionOf: (saved, body) => settingsVersion(saved, Object.keys(body)),
    apply: (saved, body) => ({ ...saved, ...body }),
    rest: {
      [`/api/sites/${siteId}`]: { name: 'Школа', theme: defaultTheme },
      [`/api/sites/${siteId}/media`]: { items: [], maxBytes: 10_000_000 },
      [`/api/sites/${siteId}/learn/courses`]: [],
    },
  })
  await render(<AchievementsScreen />)
  await type('Подпись', 'онлайн')
  api.saved = { ...api.saved, tutor: { name: 'Валерия' } }
  await press('Сохранить')
  await screen.findByText('Настройки изменили')
  expect(api.writes).toEqual([])
  await loadFresh()
  await waitFor(async () => expect((await field('Имя')).value).toBe('Валерия'))
  await type('Подпись', 'онлайн')
  await press('Сохранить')
  await waitFor(() => expect(api.writes).toEqual([{ tutor: { name: 'Валерия', note: 'онлайн' } }]))
  await screen.findByText('Настройки сохранены')
})

it('настройки заявок: чужой срок хранения не затирается молча', async () => {
  const api = fakeApi({
    path: `/api/sites/${siteId}/leads/settings`,
    saved: { retentionDays: 180, confirmToVisitor: false },
    versionOf: (saved, body) => settingsVersion(saved, Object.keys(body)),
    apply: (_saved, body) => body,
  })
  await render(<LeadSettingsSection siteId={siteId} />)
  await type('Хранить заявки, дней', '60')
  api.saved = { retentionDays: 30, confirmToVisitor: true }
  await press('Сохранить настройки')
  await screen.findByText('Настройки изменили')
  expect(api.writes).toEqual([])
  await overwrite()
  await screen.findByText('Настройки заявок сохранены')
  expect(api.writes).toEqual([{ retentionDays: 60, confirmToVisitor: false }])
})

it('путь к оферте: чужой путь не затирается молча', async () => {
  const saved = { enabled: true, environmentKeys: [], offerPath: '/a/', receiptMode: 'manual' }
  const api = fakeApi({
    path: `/api/sites/${siteId}/learn/sales/settings`,
    saved,
    versionOf: (view) => settingsVersion(view, ['offerPath', 'receiptMode']),
    apply: (view, body) => ({ ...view, ...body }),
  })
  await render(<ProviderSettings siteId={siteId} data={saved as unknown as SalesSettings} />)
  await type('Путь к оферте', '/b/')
  api.saved = { ...saved, offerPath: '/c/' }
  await press('Сохранить оферту')
  await screen.findByText('Настройки изменили')
  await overwrite()
  await waitFor(() => expect(api.writes).toEqual([{ offerPath: '/b/' }]))
})

describe('получатели уведомлений', () => {
  const email = (address: string, events: string[]) => ({
    id: address,
    channel: 'email',
    address,
    label: null,
    events,
    createdAt: new Date().toISOString(),
  })
  type Rows = ReturnType<typeof email>[]
  const channels = [{ kind: 'telegram', title: 'Telegram', ready: false, reason: null, skips: [] }]

  it('адреса заявок: список, который сменили в другом месте, не затирается', async () => {
    const lead = (address: string) => email(address, ['lead.new'])
    const summary = { enabled: true, targets: [], warning: null, reason: null }
    const api = fakeApi({
      path: `/api/sites/${siteId}/notifications/email`,
      saved: { channels, summary, recipients: [lead('a@example.ru')] },
      versionOf: (saved) => emailRecipientsVersion(saved.recipients as Rows),
      apply: (saved, body) => ({
        ...saved,
        recipients: (body.addresses as string[]).map(lead),
        notified: 0,
      }),
    })
    await render(<LeadRecipientsSection siteId={siteId} />)
    await type('Адреса почты', 'b@example.ru')
    api.saved = { ...api.saved, recipients: [lead('c@example.ru')] }
    await press('Сохранить адреса')
    await screen.findByText('Настройки изменили')
    expect(api.writes).toEqual([])
    await loadFresh()
    await waitFor(async () => expect((await field('Адреса почты')).value).toBe('c@example.ru'))
    await type('Адреса почты', 'c@example.ru, b@example.ru')
    await press('Сохранить адреса')
    await screen.findByText('Адреса сохранены')
    expect(api.writes).toEqual([{ addresses: ['c@example.ru', 'b@example.ru'] }])
  })

  it('адреса заявок: нетронутое поле подхватывает список, перечитанный в фоне', async () => {
    const lead = (address: string) => email(address, ['lead.new'])
    const summary = { enabled: true, targets: [], warning: null, reason: null }
    const api = fakeApi({
      path: `/api/sites/${siteId}/notifications/email`,
      saved: { channels, summary, recipients: [lead('a@example.ru')] },
      versionOf: () => '',
      apply: (saved) => saved,
    })
    const { queryClient } = await render(<LeadRecipientsSection siteId={siteId} />)
    expect((await field('Адреса почты')).value).toBe('a@example.ru')
    api.saved = { ...api.saved, recipients: [lead('b@example.ru')] }
    await queryClient.refetchQueries({ queryKey: queryKeys.siteNotifications(siteId) })
    // Старый список в поле выглядел бы своей правкой: «Сохранить адреса» вернула бы его поверх
    await waitFor(async () => expect((await field('Адреса почты')).value).toBe('b@example.ru'))
    const save = screen.getByRole<HTMLButtonElement>('button', { name: 'Сохранить адреса' })
    expect(save.disabled || save.getAttribute('aria-disabled') === 'true').toBe(true)
    expect(api.writes).toEqual([])
  })

  it('служебные адреса: чужой адрес остаётся, список на экране обновляется', async () => {
    const events = [{ id: 'disk.low', title: 'Мало места', hint: '' }]
    const api = fakeApi({
      path: '/api/notifications/service/email',
      saved: { channels, events, telegramLock: null, monitoringEnabled: true, recipients: [] },
      versionOf: (saved) => emailRecipientsVersion(saved.recipients as Rows),
      apply: (saved, body) => ({
        ...saved,
        recipients: (body.recipients as Rows).map((row) => email(row.address, row.events)),
      }),
    })
    await render(<ServiceRecipientsSection />)
    await type('Добавить адрес почты', 'b@example.ru')
    api.saved = { ...api.saved, recipients: [email('a@example.ru', ['disk.low'])] }
    await press('Добавить адрес')
    await screen.findByText(/Список обновлён/)
    expect(api.writes).toEqual([])
    await press('Добавить адрес')
    await screen.findByText('Адреса служебных уведомлений сохранены')
    expect((api.saved.recipients as Rows).map((row) => row.address)).toEqual([
      'a@example.ru',
      'b@example.ru',
    ])
  })
})
