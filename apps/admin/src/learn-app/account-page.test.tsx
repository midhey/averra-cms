// @vitest-environment happy-dom
import { defaultTheme, initialLearnState } from '@averra/schema'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { createLearnRouter } from './router'
import { cabinetTestTimeout } from './test-timeout'

const root = '/api/learn/app'
const profile = {
  id: '00000000-0000-4000-8000-000000000001',
  name: 'Анна',
  email: 'anna@example.test',
}
const policyUrl = 'https://school.example.test/personal-data'
const confirmation = 'a'.repeat(64)
const code = '012345'

function invalid(path: string, message: string) {
  return Response.json({ error: { issues: [{ path, message }] } }, { status: 400 })
}

async function cabinet(
  path: '/login' | '/register' | '/profile',
  {
    existing = false,
    expired = false,
    crowded = false,
  }: { existing?: boolean; expired?: boolean; crowded?: boolean } = {},
) {
  const requests: { path: string; body: unknown }[] = []
  let session = path === '/profile'
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string | URL, init?: RequestInit) => {
      const path = new URL(url, window.location.origin).pathname
      const body: unknown = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined
      requests.push({ path, body })
      switch (path) {
        case `${root}/theme`:
          return Response.json({ name: 'Школа', theme: defaultTheme, account: { policyUrl } })
        case `${root}/auth/request`:
          return Response.json({ ok: true, busy: crowded })
        case `${root}/auth/verify`:
          if ((body as { code: string }).code !== code)
            return invalid('code', 'Код неверен или истёк')
          if (existing) {
            session = true
            return Response.json(profile)
          }
          return Response.json({
            status: 'registration_required',
            confirmation,
            policyUrl,
            name: 'Анна',
          })
        case `${root}/auth/register`:
          if (expired)
            return invalid('confirmation', 'Подтверждение недействительно. Запросите новый код')
          session = true
          return Response.json(profile)
        case `${root}/me/state`:
          // Гостю сервер отвечает 200 и profile: null (без ошибки в консоли)
          if (!session) return Response.json({ profile: null })
          return Response.json({
            profile,
            snapshot: {
              state: { ...initialLearnState(), name: profile.name },
              vocabUpdatedAt: {},
              dailyGoalUpdatedAt: null,
              nameUpdatedAt: null,
            },
          })
        case `${root}/me/access`:
          return Response.json([
            {
              slug: 'geometry',
              title: 'Геометрия',
              hasFreeLessons: true,
              grants: [
                {
                  id: profile.id,
                  module: null,
                  unit: null,
                  lesson: null,
                  expiresAt: '2040-12-31T12:00:00.000Z',
                },
              ],
            },
            { slug: 'drawing', title: 'Рисунок', hasFreeLessons: true, grants: [] },
          ])
        default:
          return Response.json({}, { status: 404 })
      }
    }),
  )

  const { studentStore } = await import('./student-store')
  const router = createLearnRouter(createMemoryHistory({ initialEntries: [`/learn.html${path}`] }))
  if (session) studentStore.open(profile.id)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return { requests, user: userEvent.setup() }
}

afterEach(async () => {
  cleanup()
  const { studentStore } = await import('./student-store')
  const { studentId } = studentStore.getSnapshot()
  if (studentId) studentStore.close(studentId, true)
  localStorage.clear()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const emailInput = () => screen.findByRole('textbox', { name: 'Электронная почта' })
const codeInput = () => screen.findByRole('textbox', { name: 'Код из письма' })
const send = () => screen.getByRole('button', { name: 'Получить код' })
const verify = () => screen.getByRole('button', { name: /^Войти$/ })
const resend = () =>
  screen.getByRole<HTMLButtonElement>('button', { name: 'Отправить код ещё раз' })
const changeEmail = () => screen.getByRole('button', { name: 'Изменить почту' })
const consent = () => screen.queryByRole('checkbox', { name: /согласие на обработку/ })

it(
  'показывает ошибки у поля, даёт сменить адрес и повторить отправку по таймеру',
  async () => {
    let now = Date.now()
    vi.spyOn(Date, 'now').mockImplementation(() => now)
    const { user, requests } = await cabinet('/login')
    await emailInput()
    await user.click(send())
    expect((await emailInput()).getAttribute('aria-invalid')).toBe('true')
    expect(screen.getByRole('alert').textContent).toMatch(/адрес почты/)
    await user.type(await emailInput(), 'wrong@example.test')
    await user.click(send())
    const input = await codeInput()
    expect(document.activeElement).toBe(input)
    expect(resend().getAttribute('aria-disabled')).toBe('true')
    expect(resend().getAttribute('aria-describedby')).toBe('learn-resend-time')
    await user.type(input, '654321')
    await user.click(verify())
    expect((await screen.findByRole('alert')).textContent).toBe('Код неверен или истёк')

    await user.click(changeEmail())
    expect(await emailInput()).toBe(document.activeElement)
    await user.clear(await emailInput())
    await user.type(await emailInput(), profile.email)
    await user.click(send())
    expect(((await codeInput()) as HTMLInputElement).value).toBe('')
    expect(screen.getByText(profile.email)).toBeTruthy()
    await user.type(await codeInput(), '123')
    now += 61_000
    await waitFor(() => expect(resend().hasAttribute('aria-disabled')).toBe(false), {
      timeout: 2000,
    })
    await user.click(resend())
    expect(((await codeInput()) as HTMLInputElement).value).toBe('')
    expect(resend().getAttribute('aria-disabled')).toBe('true')
    expect(
      requests.filter((request) => request.path === `${root}/auth/request`).map(({ body }) => body),
    ).toEqual([{ email: 'wrong@example.test' }, { email: profile.email }, { email: profile.email }])
  },
  cabinetTestTimeout,
)

it(
  'предупреждает, что письмо может не прийти, когда коды уходят не всем',
  async () => {
    const { user } = await cabinet('/login', { crowded: true })
    await user.type(await emailInput(), profile.email)
    await user.click(send())
    await codeInput()
    expect(screen.getByText(/письмо может не прийти/)).toBeTruthy()
  },
  cabinetTestTimeout,
)

it.each(['/login', '/register'] as const)(
  'показывает имя приглашённого и согласие только после кода (%s)',
  async (path) => {
    const { user, requests } = await cabinet(path)
    await user.type(await emailInput(), profile.email)
    await user.click(send())
    expect(consent()).toBeNull()
    expect(screen.queryByLabelText('Как к вам обращаться')).toBeNull()
    await user.type(await codeInput(), code)
    await user.click(verify())
    const heading = await screen.findByRole('heading', { name: 'Новый ученик' })
    expect(heading).toBe(document.activeElement)
    expect(screen.getByLabelText<HTMLInputElement>('Как к вам обращаться').value).toBe('Анна')
    expect(screen.getByRole('link', { name: /^политике/ }).getAttribute('href')).toBe(policyUrl)
    const complete = () => screen.getByRole('button', { name: 'Создать кабинет' })
    await user.click(complete())
    expect(consent()?.getAttribute('aria-invalid')).toBe('true')
    expect(requests.some(({ path }) => path.endsWith('/auth/register'))).toBe(false)
    const checkbox = consent()
    if (!checkbox) throw new Error('Нет поля согласия')
    await user.click(checkbox)
    await user.click(complete())
    expect(await screen.findByRole('heading', { name: 'Мой доступ' })).toBeTruthy()
    const intent = path === '/login' ? 'login' : 'register'
    expect(requests).toContainEqual({
      path: `${root}/auth/verify`,
      body: { email: profile.email, code, intent },
    })
    expect(requests).toContainEqual({
      path: `${root}/auth/register`,
      body: { email: profile.email, confirmation, intent, name: 'Анна', consent: true },
    })
  },
  cabinetTestTimeout,
)

it('со страницы регистрации открывает существующий аккаунт сразу после кода', async () => {
  const { user, requests } = await cabinet('/register', { existing: true })
  await user.type(await emailInput(), profile.email)
  await user.click(send())
  await user.type(await codeInput(), code)
  await user.click(verify())
  expect(await screen.findByRole('heading', { name: 'Мой доступ' })).toBeTruthy()
  expect(consent()).toBeNull()
  expect(requests.some(({ path }) => path.endsWith('/auth/register'))).toBe(false)
})

it('при истёкшем подтверждении возвращает к коду и оставляет способы восстановления', async () => {
  const { user } = await cabinet('/login', { expired: true })
  await user.type(await emailInput(), profile.email)
  await user.click(send())
  await user.type(await codeInput(), code)
  await user.click(verify())
  await user.click(await screen.findByRole('checkbox', { name: /согласие на обработку/ }))
  await user.click(screen.getByRole('button', { name: 'Создать кабинет' }))
  expect((await screen.findByRole('alert')).textContent).toMatch(/Подтверждение недействительно/)
  expect((await codeInput()).getAttribute('aria-invalid')).toBe('true')
  expect(changeEmail()).toBeTruthy()
  expect(resend()).toBeTruthy()
})

it('показывает срок доступа, а экспорт и удаление размещает в свёрнутом разделе', async () => {
  const { user } = await cabinet('/profile')
  const access = await screen.findByRole('region', { name: 'Мой доступ' })
  expect(await within(access).findByText('Геометрия')).toBeTruthy()
  expect(within(access).getByText(/31 декабря 2040/)).toBeTruthy()
  expect(within(access).getByText('Бесплатные уроки')).toBeTruthy()
  expect(within(access).getByRole('link', { name: 'К курсам' }).getAttribute('href')).toBe(
    '/learn.html/courses',
  )
  const summary = screen.getByText('Мои данные и удаление аккаунта')
  const details = summary.closest('details')
  expect(details?.open).toBe(false)
  expect(details?.contains(screen.getByRole('button', { name: /^Выйти$/ }))).toBe(false)
  await user.click(summary)
  expect(details?.open).toBe(true)
  expect(screen.getByRole('link', { name: 'Скачать мои данные' }).getAttribute('href')).toBe(
    `${root}/me/export`,
  )
  await user.click(screen.getByRole('button', { name: 'Удалить аккаунт…' }))
  expect(screen.getByRole('button', { name: 'Да, удалить аккаунт' })).toBeTruthy()
})
