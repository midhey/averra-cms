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
async function renderMember(member: { role: 'owner' | 'editor'; activeTokens: number }) {
  const members = [
    {
      id: '9b1c4a52-6f0e-4a8c-9a8e-2f5d1c3b7a10',
      name: 'Иван Петров',
      email: 'ivan@example.test',
      disabledRole: null,
      status: 'active',
      self: false,
      ...member,
    },
  ]
  vi.stubGlobal('fetch', async (input: string | URL) =>
    new URL(input, window.location.origin).pathname === `/api/sites/${siteId}/members`
      ? Response.json(members)
      : Response.json({}, { status: 404 }),
  )
  await renderWithRouter(<MembersTable siteId={siteId} access="owner" />, '/settings')
  await screen.findByRole('table', { name: 'Участники сайта' })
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
