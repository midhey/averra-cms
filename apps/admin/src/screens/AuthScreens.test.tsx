// @vitest-environment happy-dom
import { cleanup, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { renderWithRouter } from '../test/render-with-router'
import { ForgotPasswordScreen } from './ForgotPasswordScreen'
import { ResetPasswordScreen } from './ResetPasswordScreen'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  window.history.replaceState(null, '', '/')
})

it('почта не настроена — «Забыли пароль?» без формы говорит, как вернуть доступ', async () => {
  // Так API отвечает без SMTP: сброс по почте недоступен
  vi.stubGlobal('fetch', async (input: string | URL) =>
    new URL(input, window.location.origin).pathname === '/api/password-reset'
      ? Response.json({ available: false })
      : Response.json({}, { status: 404 }),
  )
  await renderWithRouter(<ForgotPasswordScreen />, '/forgot-password')

  expect((await screen.findByRole('alert')).textContent).toBe(
    'Сброс пароля по почте сейчас недоступен: в админке не настроена почта.',
  )
  const main = screen.getByRole('main')
  expect(main.textContent).toContain('dist/server/user-password.js --email')
  expect(main.textContent).toContain('pnpm user:password --email')
  expect(screen.queryByRole('form')).toBeNull()
})

it('обрезанная ссылка сброса — «повреждена», а не «устарела»; токен убран из адреса', async () => {
  const fetch = vi.fn(async () => Response.json({}))
  vi.stubGlobal('fetch', fetch)
  // Токен Better Auth — 24 буквы и цифры. Обрезанный экран узнаёт сам, до формы и запроса в API
  window.history.replaceState(null, '', '/reset-password#token=AbCdEf123')
  const { router } = await renderWithRouter(
    <ResetPasswordScreen />,
    '/reset-password#token=AbCdEf123',
  )

  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Новый пароль')
  const alert = screen.getByRole('alert')
  expect(alert.textContent).toBe('Ссылка повреждена: откройте её из письма целиком')
  expect(alert.textContent).not.toContain('устарела')
  expect(screen.getByRole('link', { name: 'Запросить новую ссылку' })).toBeTruthy()
  expect(screen.queryByRole('form')).toBeNull()
  await vi.waitFor(() => expect(router.history.location.href).toBe('/reset-password'))
  expect(fetch).not.toHaveBeenCalled()
})
