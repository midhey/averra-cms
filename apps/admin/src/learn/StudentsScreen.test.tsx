// @vitest-environment happy-dom
import { cleanup, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { renderWithRouter } from '../test/render-with-router'
import { StudentsScreen } from './StudentsScreen'

const siteId = '275e2d57-beea-401f-ba32-10192c3fd5bc'
const studentId = 'a8b0cb06-f35a-4ce7-a686-f8a90bf41563'
vi.mock('../use-site', () => ({ useSiteId: () => siteId }))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('ищет ученика по имени и показывает результат отправки приглашения', async () => {
  const student = {
    id: studentId,
    name: 'Анна',
    email: 'anna@example.test',
    createdAt: '2026-11-29T12:00:00.000Z',
  }
  const fetch = vi.fn(async (input: string | URL, init?: RequestInit) => {
    const url = new URL(input, window.location.origin)
    const base = `/api/sites/${siteId}/learn/students`
    if (url.pathname === `${base}/invite`) {
      expect(init?.method).toBe('POST')
      expect(JSON.parse(String(init?.body))).toEqual({ email: 'new@example.test' })
      return Response.json({ ok: true })
    }
    expect(url.pathname).toBe(base)
    const filtered = url.searchParams.get('q') === 'Анна'
    return Response.json({ items: filtered ? [student] : [], total: filtered ? 1 : 0 })
  })
  vi.stubGlobal('fetch', fetch)
  await renderWithRouter(<StudentsScreen />)
  const user = userEvent.setup()
  expect(await screen.findByRole('heading', { name: 'Учеников пока нет' })).toBeTruthy()
  await user.type(screen.getByRole('searchbox', { name: 'Имя или почта ученика' }), 'Анна')
  await user.click(screen.getByRole('button', { name: 'Найти' }))
  const row = await screen.findByRole('row', { name: /anna@example.test.*Анна/ })
  expect(within(row).getByRole('link', { name: 'anna@example.test' }).getAttribute('href')).toBe(
    `/students/${studentId}`,
  )
  await user.type(screen.getByLabelText('Электронная почта ученика'), 'new@example.test')
  await user.click(screen.getByRole('button', { name: 'Отправить приглашение' }))
  expect(await screen.findByText('Приглашение поставлено в очередь отправки.')).toBeTruthy()
})
