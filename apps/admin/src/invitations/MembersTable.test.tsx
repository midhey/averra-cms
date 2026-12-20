// @vitest-environment happy-dom
import { cleanup, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderWithRouter } from '../test/render-with-router'
import { MembersTable } from './MembersTable'

const siteId = '275e2d57-beea-401f-ba32-10192c3fd5bc'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const reminder = 'Выпущен им 1 токен для ИИ: он продолжит работать'
const where = 'отзовите его в «Разработка → Доступ для ИИ»'

/**
 * Таблица участников глазами владельца, в ней — один участник. Число его рабочих токенов отдаёт
 * API (members.test.ts), здесь — что окна напоминают о них по этому числу, а не по роли
 */
type Recipient = { id: string; channel: string; title: string; service: boolean }

const memberId = '9b1c4a52-6f0e-4a8c-9a8e-2f5d1c3b7a10'

async function renderMember(member: {
  role: 'owner' | 'editor' | 'client'
  activeTokens: number
  leadRecipients?: Recipient[]
}) {
  const members = [
    {
      id: memberId,
      name: 'Иван Петров',
      email: 'ivan@example.test',
      disabledRole: null,
      status: 'active',
      self: false,
      leadRecipients: [],
      ...member,
    },
  ]
  const calls: string[] = []
  vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const request = input instanceof Request ? input : undefined
    const href = request ? request.url : String(input)
    const path = new URL(href, window.location.origin).pathname
    const method = (request?.method ?? init?.method ?? 'GET').toUpperCase()
    calls.push(`${method} ${path}`)
    if (path === `/api/sites/${siteId}/members` && method === 'GET') return Response.json(members)
    if (path === `/api/sites/${siteId}/members/${memberId}/disable`) {
      return Response.json({ ...members[0], status: 'disabled', role: null })
    }
    if (path === `/api/sites/${siteId}/members/${memberId}/recipients`) {
      return Response.json({ removed: member.leadRecipients?.length ?? 0, member: members[0] })
    }
    return Response.json({}, { status: 404 })
  })
  await renderWithRouter(<MembersTable siteId={siteId} access="owner" />, '/settings')
  await screen.findByRole('table', { name: 'Участники сайта' })
  return calls
}

describe('напоминание о токенах ушедшего', () => {
  it('окно «Роль» напоминает о токене только при понижении владельца', async () => {
    const user = userEvent.setup()
    await renderMember({ role: 'owner', activeTokens: 1 })
    await user.click(screen.getByRole('button', { name: 'Роль: Иван Петров' }))
    const role = screen.getByRole('dialog', { name: 'Роль: Иван Петров' })
    expect(role.textContent).not.toContain('Выпущен')

    await user.click(within(role).getByRole('radio', { name: /^Редактор/ }))
    expect(role.textContent).toContain(reminder)
    expect(role.textContent).toContain(where)
    // Напоминание выросло из выбора роли: живая область, диктор его прочитает
    expect(
      within(role)
        .getAllByRole('status')
        .some((element) => element.textContent?.includes(reminder)),
    ).toBe(true)

    await user.click(within(role).getByRole('radio', { name: /^Владелец/ }))
    expect(role.textContent).not.toContain('Выпущен')
  })

  // Человека понизили после выпуска токена: роль уже ни о чём не говорит, а токен работает
  it.each([
    [1, true],
    [0, false],
  ])('окно «Отключить» при %i рабочих токенах — напоминание: %s', async (activeTokens, shown) => {
    const user = userEvent.setup()
    await renderMember({ role: 'editor', activeTokens })
    await user.click(screen.getByRole('button', { name: 'Отключить доступ: Иван Петров' }))
    const ask = screen.getByRole('alertdialog', { name: 'Отключить доступ для Иван Петров?' })
    if (shown) {
      expect(ask.textContent).toContain(reminder)
      expect(ask.textContent).toContain(where)
    } else {
      expect(ask.textContent).not.toContain('токен')
    }
  })
})

describe('получатели уведомлений ушедшего', () => {
  const chat = { id: 'r1', channel: 'telegram', title: 'Telegram «Отдел продаж»', service: false }

  it('окно «Отключить» показывает его получателей и убирает их той же кнопкой', async () => {
    const user = userEvent.setup()
    const calls = await renderMember({ role: 'client', activeTokens: 0, leadRecipients: [chat] })
    await user.click(screen.getByRole('button', { name: 'Отключить доступ: Иван Петров' }))
    const ask = screen.getByRole('alertdialog', { name: 'Отключить доступ для Иван Петров?' })
    expect(ask.textContent).toContain('Telegram «Отдел продаж»')
    const box = within(ask).getByRole('checkbox', { name: /Убрать этих получателей/ })
    expect((box as HTMLInputElement).checked).toBe(true)

    await user.click(within(ask).getByRole('button', { name: 'Отключить и убрать получателей' }))
    await screen.findByText(/Получатели уведомлений убраны: 1/)
    expect(calls).toContain(`DELETE /api/sites/${siteId}/members/${memberId}/recipients`)
  })

  it('флажок снят — получатели остаются, отключается только доступ', async () => {
    const user = userEvent.setup()
    const calls = await renderMember({ role: 'client', activeTokens: 0, leadRecipients: [chat] })
    await user.click(screen.getByRole('button', { name: 'Отключить доступ: Иван Петров' }))
    const ask = screen.getByRole('alertdialog', { name: 'Отключить доступ для Иван Петров?' })
    await user.click(within(ask).getByRole('checkbox', { name: /Убрать этих получателей/ }))
    await user.click(within(ask).getByRole('button', { name: 'Отключить доступ' }))
    await screen.findByText(/Доступ для Иван Петров отключён/)
    expect(calls).toContain(`POST /api/sites/${siteId}/members/${memberId}/disable`)
    expect(calls).not.toContain(`DELETE /api/sites/${siteId}/members/${memberId}/recipients`)
  })

  it('получателей нет — окно без флажка', async () => {
    const user = userEvent.setup()
    await renderMember({ role: 'editor', activeTokens: 0 })
    await user.click(screen.getByRole('button', { name: 'Отключить доступ: Иван Петров' }))
    const ask = screen.getByRole('alertdialog', { name: 'Отключить доступ для Иван Петров?' })
    expect(within(ask).queryByRole('checkbox')).toBeNull()
  })
})

it('«Отключить» на время запроса занята, но не выключена: фокус не падает на body', async () => {
  const member = {
    id: '9b1c4a52-6f0e-4a8c-9a8e-2f5d1c3b7a10',
    name: 'Иван Петров',
    email: 'ivan@example.test',
    disabledRole: null,
    status: 'active',
    self: false,
    role: 'editor',
    activeTokens: 0,
    leadRecipients: [],
  }
  let release: () => void = () => {}
  vi.stubGlobal('fetch', async (input: string | URL, init?: RequestInit) => {
    const path = new URL(input, window.location.origin).pathname
    if (init?.method !== 'POST' && path === `/api/sites/${siteId}/members`) {
      return Response.json([member])
    }
    if (init?.method === 'POST') {
      await new Promise<void>((resolve) => {
        release = resolve
      })
      return Response.json({}, { status: 404 })
    }
    return Response.json({}, { status: 404 })
  })
  const user = userEvent.setup()
  await renderWithRouter(<MembersTable siteId={siteId} access="owner" />, '/settings')
  await screen.findByRole('table', { name: 'Участники сайта' })
  const button = screen.getByRole<HTMLButtonElement>('button', {
    name: 'Отключить доступ: Иван Петров',
  })
  await user.click(button)
  await user.click(screen.getByRole('button', { name: 'Отключить доступ' }))
  await vi.waitFor(() => expect(button.getAttribute('aria-busy')).toBe('true'))
  expect(button.disabled).toBe(false)
  expect(button.getAttribute('aria-disabled')).toBe('true')
  release()
  await vi.waitFor(() => expect(button.hasAttribute('aria-busy')).toBe(false))
})
