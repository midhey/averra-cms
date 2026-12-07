// @vitest-environment happy-dom
import { defaultTheme, LearnCabinetSettings, LearnCabinetSettingsUpdate } from '@averra/schema'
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

function mockSettings(initial: LearnCabinetSettings) {
  let saved = initial
  const writes: LearnCabinetSettingsUpdate[] = []
  vi.stubGlobal('fetch', async (input: string | URL, init?: RequestInit) => {
    const path = new URL(input, window.location.origin).pathname
    if (path === `/api/sites/${siteId}`)
      return Response.json({ name: 'Школа', theme: defaultTheme })
    if (path === `/api/sites/${siteId}/learn/courses`)
      return Response.json([
        {
          slug: 'photo',
          published: {
            title: 'Фотография',
            description: 'Свет и композиция',
            modules: [{ id: 'basics', title: 'Основы света' }],
            exerciseSets: ['basic'],
          },
        },
      ])
    expect(path).toBe(`/api/sites/${siteId}/learn/settings`)
    if (init?.method === 'PUT') {
      const update = LearnCabinetSettingsUpdate.parse(JSON.parse(String(init.body)))
      saved = LearnCabinetSettings.parse({ ...saved, ...update })
      writes.push(update)
    }
    return Response.json(saved)
  })
  return writes
}

it('выбирает, сохраняет и сбрасывает значок одного достижения', async () => {
  const writes = mockSettings({ achievementIcons: { perfect: 'heart' }, home: { style: 'plain' } })
  const user = userEvent.setup()
  await renderWithRouter(<AchievementsScreen />)
  await user.click(await screen.findByRole('button', { name: 'Изменить: Первый шаг' }))
  const first = within(await screen.findByRole('group', { name: 'Встроенный значок: Первый шаг' }))
  const flag = first.getByRole<HTMLInputElement>('radio', { name: 'Флаг' })
  const medal = first.getByRole<HTMLInputElement>('radio', { name: 'Медаль' })
  const save = screen.getByRole<HTMLButtonElement>('button', { name: 'Сохранить' })
  const reset = () => screen.queryByRole('button', { name: 'По умолчанию: Первый шаг' })
  expect(screen.getByText('Завершить первый урок')).toBeTruthy()
  expect(flag.checked).toBe(true)
  expect(save.disabled).toBe(true)
  expect(reset()).toBeNull()

  await user.click(medal)
  expect(medal.checked).toBe(true)
  expect(flag.checked).toBe(false)
  expect(writes).toHaveLength(0)
  await user.click(save)
  await screen.findByText('Настройки сохранены')
  expect(writes).toEqual([{ achievementIcons: { perfect: 'heart', 'first-lesson': 'medal' } }])
  expect(save.disabled).toBe(true)

  await user.click(screen.getByRole('button', { name: 'По умолчанию: Первый шаг' }))
  expect(flag.checked).toBe(true)
  await user.click(save)
  await screen.findByText('Настройки сохранены')
  expect(writes).toHaveLength(2)
  expect(writes[1]).toEqual({ achievementIcons: { perfect: 'heart' } })
  expect(reset()).toBeNull()
})

it('добавляет достижение, выбирает уровень и сохраняет ключ после переименования', async () => {
  const writes = mockSettings({ achievementIcons: { perfect: 'heart' } })
  const user = userEvent.setup()
  await renderWithRouter(<AchievementsScreen />)
  await user.click(await screen.findByRole('button', { name: 'Добавить достижение' }))
  const title = screen.getByRole('textbox', { name: /^Название$/ })
  await user.type(title, 'Управляю светом')
  await user.type(screen.getByRole('textbox', { name: /^Описание$/ }), 'Пройти уровень')
  await user.selectOptions(screen.getByRole('combobox', { name: 'Условие' }), 'level')
  const course = screen.getByRole('combobox', { name: /^Курс$/ })
  await screen.findByRole('option', { name: 'Фотография' })
  await user.selectOptions(course, 'photo')
  await user.selectOptions(screen.getByRole('combobox', { name: 'Уровень' }), 'basics')
  await user.click(screen.getByRole('button', { name: 'Сохранить' }))
  await screen.findByText('Настройки сохранены')
  const first = writes[0]?.achievements?.custom[0]
  expect(first).toMatchObject({
    id: expect.stringMatching(/^custom-/),
    title: 'Управляю светом',
    condition: { type: 'level', slug: 'photo', key: 'basics' },
  })
  await user.clear(title)
  await user.type(title, 'Фотограф')
  await user.click(screen.getByRole('switch', { name: 'Показывать «Первый шаг»' }))
  await user.click(screen.getByRole('button', { name: 'Сохранить' }))
  await screen.findByText('Настройки сохранены')
  expect(writes[1]?.achievements).toMatchObject({
    builtIn: { 'first-lesson': { disabled: true } },
    custom: [{ id: first?.id, title: 'Фотограф' }],
  })
})

it('предпросмотр показывает курс, маркер и строгий вид, а сохранение меняет только главную', async () => {
  const writes = mockSettings({ achievementIcons: { perfect: 'heart' } })
  const user = userEvent.setup()
  await renderWithRouter(<AchievementsScreen />)
  const section = within(await screen.findByRole('region', { name: 'Главная кабинета' }))
  const notebook = section.getByRole<HTMLInputElement>('radio', { name: 'Тетрадь' })
  expect(notebook.checked).toBe(true)
  expect(await section.findByRole('heading', { name: 'Фотография', level: 3 })).toBeTruthy()
  const title = section.getByRole('textbox', { name: 'Заголовок' })
  await user.type(title, 'Тема *урока*')
  const preview = section.getByRole('heading', { name: 'Тема урока' })
  expect(preview.querySelector('mark')?.textContent).toBe('урока')

  await user.click(section.getByRole('radio', { name: 'Строгий' }))
  expect(preview.querySelector('mark')).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Сохранить' }))
  await screen.findByText('Настройки сохранены')
  expect(writes).toEqual([{ home: { style: 'plain', title: 'Тема *урока*' } }])

  await user.clear(title)
  await user.click(screen.getByRole('button', { name: 'Сохранить' }))
  await screen.findByText('Настройки сохранены')
  expect(writes[1]).toEqual({ home: { style: 'plain' } })
  expect(section.getByRole('heading', { name: 'Фотография' })).toBeTruthy()
})
