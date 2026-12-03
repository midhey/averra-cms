// @vitest-environment happy-dom
import { LearnCabinetSettings } from '@averra/schema'
import { cleanup, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { renderWithRouter } from '../test/render-with-router'
import { AchievementsScreen } from './AchievementsScreen'

const siteId = '275e2d57-beea-401f-ba32-10192c3fd5bc'
vi.mock('../use-site', () => ({ useSiteId: () => siteId }))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('выбирает, сохраняет и сбрасывает значок одного достижения', async () => {
  let saved: LearnCabinetSettings = { achievementIcons: { perfect: 'heart' } }
  const writes: LearnCabinetSettings[] = []
  vi.stubGlobal('fetch', async (input: string | URL, init?: RequestInit) => {
    expect(new URL(input, window.location.origin).pathname).toBe(
      `/api/sites/${siteId}/learn/settings`,
    )
    if (init?.method === 'PUT') {
      saved = LearnCabinetSettings.parse(JSON.parse(String(init.body)))
      writes.push(saved)
    }
    return Response.json(saved)
  })

  const user = userEvent.setup()
  await renderWithRouter(<AchievementsScreen />)
  const first = within(await screen.findByRole('group', { name: 'Первый шаг' }))
  const flag = first.getByRole<HTMLInputElement>('radio', { name: 'Флаг' })
  const medal = first.getByRole<HTMLInputElement>('radio', { name: 'Медаль' })
  const save = screen.getByRole<HTMLButtonElement>('button', { name: 'Сохранить' })
  const reset = screen.getByRole<HTMLButtonElement>('button', { name: 'По умолчанию: Первый шаг' })
  expect(screen.getByText('Завершить первый урок')).toBeTruthy()
  expect(flag.checked).toBe(true)
  expect(save.disabled).toBe(true)
  expect(reset.disabled).toBe(true)

  await user.click(medal)
  expect(medal.checked).toBe(true)
  expect(flag.checked).toBe(false)
  expect(writes).toHaveLength(0)
  await user.click(save)
  await screen.findByText('Значки сохранены')
  expect(writes).toEqual([{ achievementIcons: { perfect: 'heart', 'first-lesson': 'medal' } }])
  expect(save.disabled).toBe(true)

  await user.click(reset)
  expect(flag.checked).toBe(true)
  await user.click(save)
  await screen.findByText('Значки сохранены')
  expect(writes).toHaveLength(2)
  expect(writes[1]).toEqual({ achievementIcons: { perfect: 'heart' } })
  expect(reset.disabled).toBe(true)
})
