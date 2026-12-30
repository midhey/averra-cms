// @vitest-environment happy-dom
import { cleanup, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { UnsavedChangesGuard, useReportUnsaved } from '../seo/unsaved'
import { renderWithRouter } from '../test/render-with-router'
import { useLogout } from './use-logout'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function Card() {
  const [text, setText] = useState('')
  useReportUnsaved(text !== '', {
    validate: () => true,
    focusError: () => {},
    save: async () => {
      setText('')
      return true
    },
  })
  return <input aria-label="Поле" value={text} onChange={(event) => setText(event.target.value)} />
}
function Logout() {
  const logout = useLogout()
  return (
    <button type="button" onClick={() => logout.mutate()}>
      Выйти
    </button>
  )
}
const render = () =>
  renderWithRouter(
    <UnsavedChangesGuard saveAll>
      <Card />
      <Logout />
    </UnsavedChangesGuard>,
  )

it('выход спрашивает о несохранённом до конца сессии: «Остаться» её не завершает', async () => {
  const fetch = vi.fn(async (_: string | URL) => Response.json({ success: true }))
  vi.stubGlobal('fetch', fetch)
  const signedOut = () =>
    fetch.mock.calls.filter(([url]) => String(url).includes('sign-out')).length
  const { router } = await render()
  const user = userEvent.setup()
  await user.type(screen.getByLabelText('Поле'), 'правка')
  await user.click(screen.getByRole('button', { name: 'Выйти' }))
  await user.click(await screen.findByRole('button', { name: 'Остаться' }))
  expect(signedOut()).toBe(0)
  expect(router.state.location.pathname).toBe('/')

  await user.click(screen.getByRole('button', { name: 'Выйти' }))
  const dialog = await screen.findByRole('alertdialog')
  await user.click(within(dialog).getByRole('button', { name: 'Уйти без сохранения' }))
  // Второй раз, на смене адреса, не спрашиваем
  await waitFor(() => expect(router.state.location.pathname).toBe('/login'))
  expect(signedOut()).toBe(1)
})

it('«Всё сохранено» пропадает с новой правкой', async () => {
  await render()
  const user = userEvent.setup()
  const field = screen.getByLabelText('Поле')
  await user.type(field, 'а')
  await user.click(screen.getByRole('button', { name: 'Сохранить' }))
  expect(await screen.findByText('Всё сохранено')).toBeTruthy()
  await user.type(field, 'б')
  expect(screen.getByText('Не сохранена одна карточка')).toBeTruthy()
  expect(screen.queryByText('Всё сохранено')).toBeNull()
})
