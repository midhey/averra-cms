// @vitest-environment happy-dom
import { cleanup, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cabinetTestTimeout } from '../learn-app/test-timeout'
import { queryKeys } from '../queries'
import { renderWithRouter } from '../test/render-with-router'
import { MailScreen } from './MailScreen'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

// Так API отвечает без SMTP вне учебного режима (config.ts): почта выключена с причиной
const offReason =
  'Почта не настроена: задайте SMTP на странице «Почта» в админке или переменными SMTP_HOST, ' +
  'SMTP_USER, SMTP_PASSWORD и MAIL_FROM (см. https://midhey.github.io/averra-cms/install/mail/). ' +
  'Не работают сброс пароля, приглашения участников и уведомления о заявках'

const linkWarning =
  'Ссылки в письмах (сброс пароля, приглашения) ведут на http://localhost:5273 — адрес этого ' +
  'компьютера, а письма уходят по SMTP: адресат на другом компьютере такую ссылку не откроет. ' +
  'На сервере задайте ADMIN_URL — адрес админки снаружи — и перезапустите API'

const smtpStatus = {
  enabled: true,
  provider: {
    kind: 'smtp',
    host: 'smtp.yandex.ru',
    port: 465,
    security: 'tls',
    user: 'noreply@averra.test',
    from: { address: 'noreply@averra.test', name: 'Averra CMS' },
  },
}

/** Экран почты на подменённом API: состояние почты — из аргумента, остальное пустое */
async function renderMail(mail: { status: unknown; linkWarning: string | null }) {
  const responses: Record<string, unknown> = {
    '/api/mail': { ...mail, settings: { maxAttempts: 5, retentionDays: 30 }, templates: [] },
    '/api/mail/smtp': { source: 'none', editable: true, lock: null, key: 'env', settings: null },
    '/api/mail/outbox': [],
    '/api/mail/templates': [],
  }
  vi.stubGlobal('fetch', async (input: string | URL) => {
    const body = responses[new URL(input, window.location.origin).pathname]
    return body === undefined ? Response.json({}, { status: 401 }) : Response.json(body)
  })
  await renderWithRouter(<MailScreen />, '/mail')
  return screen.findByRole('region', { name: 'Состояние' }, { timeout: 15_000 })
}

it('почта выключена — экран говорит это и почему, остальной экран на месте', {
  timeout: cabinetTestTimeout,
}, async () => {
  const state = await renderMail({
    status: { enabled: false, reason: offReason },
    linkWarning: null,
  })
  expect(state.textContent).toContain('Почта выключена')
  expect(state.textContent).toContain(offReason)
  expect(state.textContent).not.toContain('Почта включена')
  // Настройки SMTP и очередь видны и без почты: их и надо поправить
  expect(screen.getByRole('region', { name: 'Настройки SMTP' })).toBeTruthy()
  expect(screen.getByRole('region', { name: 'Очередь писем' })).toBeTruthy()
})

it('письма по SMTP со ссылками на localhost — экран предупреждает про ADMIN_URL', {
  timeout: cabinetTestTimeout,
}, async () => {
  const state = await renderMail({ status: smtpStatus, linkWarning })
  expect(state.textContent).toContain('Почта включена')
  expect(within(state).getByText(linkWarning)).toBeTruthy()
})

it('почта по SMTP без предупреждения — про ADMIN_URL ни слова', {
  timeout: cabinetTestTimeout,
}, async () => {
  const state = await renderMail({ status: smtpStatus, linkWarning: null })
  expect(state.textContent).toContain('Почта включена')
  expect(state.textContent).not.toContain('ADMIN_URL')
})

describe('настройки SMTP: правки не пропадают', () => {
  const settings = {
    host: 'smtp.yandex.ru',
    port: 465,
    security: 'tls',
    user: 'noreply@averra.test',
    fromAddress: 'noreply@averra.test',
    fromName: 'Школа',
    password: 'set',
    passwordProblem: null,
    verifiedAt: null,
    updatedAt: '2026-12-01T10:00:00.000Z',
    updatedBy: null,
  }
  const view = (changes: Partial<typeof settings> = {}) => ({
    source: 'database',
    editable: true,
    lock: null,
    key: 'env',
    settings: { ...settings, ...changes },
  })
  let smtp = view()
  let answer: () => void = () => {}

  async function open() {
    smtp = view()
    vi.stubGlobal('fetch', async (input: string | URL, init?: RequestInit) => {
      const path = new URL(input, window.location.origin).pathname
      if (path === '/api/mail')
        return Response.json({
          status: smtpStatus,
          linkWarning: null,
          settings: { maxAttempts: 5, retentionDays: 30 },
          templates: [],
        })
      if (path === '/api/mail/smtp/check')
        return Response.json({ ok: true, steps: [], checkToken: 'checked' })
      if (path !== '/api/mail/smtp') return Response.json([])
      if (init?.method !== 'PUT') return Response.json(smtp)
      const { host, fromName } = JSON.parse(String(init.body))
      smtp = view({ host, fromName, updatedAt: '2026-12-02T10:00:00.000Z' })
      // Ответ задерживается: человек продолжает печатать
      await new Promise<void>((resolve) => {
        answer = resolve
      })
      return Response.json({ smtp, changed: ['Сервер'], notified: 0 })
    })
    const { queryClient } = await renderWithRouter(<MailScreen />, '/mail')
    const field = (name: string) => screen.getByLabelText<HTMLInputElement>(name)
    await screen.findByLabelText('Имя отправителя', {}, { timeout: 15_000 })
    return { queryClient, field, user: userEvent.setup() }
  }

  it('набранное, пока шло сохранение, остаётся несохранённой правкой', {
    timeout: cabinetTestTimeout,
  }, async () => {
    const { field, user } = await open()
    await user.clear(field('Сервер SMTP'))
    await user.type(field('Сервер SMTP'), 'smtp.mail.ru')
    await user.type(field('Ваш пароль от админки'), 'correct horse battery')
    await user.click(screen.getByRole('button', { name: 'Сохранить без проверки' }))
    const dialog = await screen.findByRole('alertdialog')
    await user.click(within(dialog).getByRole('button', { name: 'Сохранить без проверки' }))
    await vi.waitFor(() => expect(smtp.settings.host).toBe('smtp.mail.ru'))
    await user.type(field('Имя отправителя'), ' 2')
    answer()
    expect(await screen.findByText(/Настройки SMTP сохранены/)).toBeTruthy()
    expect(field('Сервер SMTP').value).toBe('smtp.mail.ru')
    expect(field('Имя отправителя').value).toBe('Школа 2')
    expect(field('Ваш пароль от админки').value).toBe('')
    expect(
      screen.getByRole('button', { name: 'Сохранить' }).getAttribute('aria-disabled'),
    ).toBeNull()
  })

  it('проверка сохранённого пароля устаревает при смене версии SMTP', async () => {
    const { queryClient, field, user } = await open()
    await user.type(field('Куда отправить проверочное письмо'), 'test@example.ru')
    await user.click(screen.getByRole('button', { name: 'Проверить подключение' }))
    await screen.findByText(/Подключение работает/)
    smtp = view({ updatedAt: '2026-12-04T10:00:00.000Z' })
    await queryClient.invalidateQueries({ queryKey: queryKeys.mailSmtp })
    await vi.waitFor(() => expect(screen.queryByText(/Подключение работает/)).toBeNull())
  })

  it('поменяли в другом окне: чистая форма берёт новое, правки остаются до выбора', {
    timeout: cabinetTestTimeout,
  }, async () => {
    const { queryClient, field, user } = await open()
    const change = (fromName: string, updatedAt: string) => {
      smtp = view({ fromName, updatedAt })
      return queryClient.invalidateQueries({ queryKey: queryKeys.mailSmtp })
    }
    await change('Студия', '2026-12-03T10:00:00.000Z')
    await vi.waitFor(() => expect(field('Имя отправителя').value).toBe('Студия'))

    await user.type(field('Имя отправителя'), ' моя')
    await change('Чужое', '2026-12-04T10:00:00.000Z')
    expect(await screen.findByText(/изменили в другом окне/)).toBeTruthy()
    expect(field('Имя отправителя').value).toBe('Студия моя')
    await user.click(screen.getByRole('button', { name: 'Взять новые' }))
    expect(field('Имя отправителя').value).toBe('Чужое')
    expect(screen.queryByText(/изменили в другом окне/)).toBeNull()
  })
})
