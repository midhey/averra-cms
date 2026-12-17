// @vitest-environment happy-dom
import { cleanup, screen, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { cabinetTestTimeout } from '../learn-app/test-timeout'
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
