// @vitest-environment happy-dom
import { cleanup, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { descriptionOf } from '../test/description'
import { renderWithRouter } from '../test/render-with-router'
import { LoginScreen } from './LoginScreen'

vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  getRouteApi: () => ({ useSearch: () => ({}) }),
}))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('пустая форма не уходит в API: ошибки у полей, фокус на почте', async () => {
  const fetch = vi.fn(async () => Response.json({}))
  vi.stubGlobal('fetch', fetch)
  const user = userEvent.setup()
  await renderWithRouter(<LoginScreen />, '/login')

  const form = screen.getByRole('form', { name: 'Вход в админку' })
  await user.click(within(form).getByRole('button', { name: 'Войти' }))

  const email = within(form).getByLabelText('Почта')
  const password = within(form).getByLabelText('Пароль')
  expect(email.getAttribute('aria-invalid')).toBe('true')
  expect(descriptionOf(email)).toBe('Нужна почта вида name@example.ru')
  expect(descriptionOf(password)).toBe('Введите пароль')
  expect(document.activeElement).toBe(email)
  expect(fetch).not.toHaveBeenCalled()
})
