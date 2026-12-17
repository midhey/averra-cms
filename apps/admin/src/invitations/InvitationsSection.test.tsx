// @vitest-environment happy-dom
import { cleanup, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { renderWithRouter } from '../test/render-with-router'
import { InvitationsSection } from './InvitationsSection'

const siteId = '275e2d57-beea-401f-ba32-10192c3fd5bc'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('сбой приглашений и почты — ошибка внутри раздела, форма работает, «Повторить» загружает', async () => {
  const site = `/api/sites/${siteId}`
  let failing = true
  vi.stubGlobal('fetch', async (input: string | URL) => {
    const path = new URL(input, window.location.origin).pathname
    if (path === `${site}/members`) return Response.json([])
    if (path === `${site}/invitations` || path === '/api/mail') {
      return failing
        ? Response.json(
            { error: { code: 'internal', message: 'Внутренняя ошибка сервера' } },
            { status: 500 },
          )
        : path === '/api/mail'
          ? Response.json({
              status: { enabled: true, provider: { kind: 'file' } },
              settings: { maxAttempts: 5, retentionDays: 30 },
              linkWarning: null,
              templates: [],
            })
          : Response.json([])
    }
    return Response.json({}, { status: 404 })
  })

  const user = userEvent.setup()
  await renderWithRouter(<InvitationsSection siteId={siteId} access="owner" />, '/settings')
  const members = screen.getByRole('region', { name: 'Участники' })
  expect((await within(members).findByRole('alert')).textContent).toContain(
    'Не удалось загрузить приглашения: Внутренняя ошибка сервера',
  )
  expect(await within(members).findByText(/Не удалось узнать, настроена ли почта/)).toBeTruthy()
  // Форма приглашения работает: о выключенной почте скажет сам API
  const invite = within(members).getByRole<HTMLButtonElement>('button', { name: 'Пригласить' })
  expect(invite.disabled).toBe(false)
  expect(invite.getAttribute('aria-disabled')).toBeNull()

  failing = false
  await user.click(within(members).getByRole('button', { name: 'Повторить' }))
  expect(await within(members).findByText('Приглашений пока нет')).toBeTruthy()
  expect(within(members).queryByRole('alert')).toBeNull()
  await vi.waitFor(() => expect(members.textContent).not.toContain('Не удалось узнать'))
})
