// @vitest-environment happy-dom
import { defaultTheme, LearnCabinetSettings, LearnCabinetSettingsUpdate } from '@averra/schema'
import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { cabinetTestTimeout } from '../learn-app/test-timeout'
import type { MediaItem } from '../media/media-format'
import { renderWithRouter } from '../test/render-with-router'
import { AchievementsScreen } from './AchievementsScreen'

const siteId = '275e2d57-beea-401f-ba32-10192c3fd5bc'
vi.mock('../use-site', () => ({ useSiteId: () => siteId, useSitePageTitle: () => undefined }))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function mockSettings(initial: LearnCabinetSettings, items: MediaItem[] = []) {
  let saved = initial
  const writes: LearnCabinetSettingsUpdate[] = []
  vi.stubGlobal('fetch', async (input: string | URL, init?: RequestInit) => {
    const path = new URL(input, window.location.origin).pathname
    if (path === `/api/sites/${siteId}`)
      return Response.json({ name: 'Школа', theme: defaultTheme })
    if (path === `/api/sites/${siteId}/media`) return Response.json({ items, maxBytes: 10_000_000 })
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
      const merged = { ...saved, ...update }
      saved = LearnCabinetSettings.parse({
        ...merged,
        logo: merged.logo ?? undefined,
        progressImport: merged.progressImport ?? undefined,
      })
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
  expect(save.getAttribute('aria-disabled')).toBe('true')
  expect(reset()).toBeNull()

  await user.click(medal)
  expect(medal.checked).toBe(true)
  expect(flag.checked).toBe(false)
  expect(writes).toHaveLength(0)
  await user.click(save)
  await screen.findByText('Настройки сохранены')
  expect(writes).toEqual([{ achievementIcons: { perfect: 'heart', 'first-lesson': 'medal' } }])
  expect(save.getAttribute('aria-disabled')).toBe('true')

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

it('выбирает картинки логотипа обоих вариантов и сохраняет только логотип', {
  timeout: cabinetTestTimeout,
}, async () => {
  const light = '1915b9ef-ae2c-4f67-8234-fc6d04797516'
  const dark = 'd42f3e2e-5ab6-4b2b-a5cc-7efba011ff26'
  const images = [
    [light, 'light.svg', 'image/svg+xml'],
    [dark, 'dark.png', 'image/png'],
    [siteId, 'photo.jpg', 'image/jpeg'],
  ] as const
  const items: MediaItem[] = images.map(([id, originalName, mimeType]) => ({
    id,
    originalName,
    mimeType,
    width: 240,
    height: 80,
    size: 2048,
    createdAt: '2026-11-28T10:00:00.000Z',
    variants: [],
    author: null,
    usage: [],
  }))
  const writes = mockSettings(
    { achievementIcons: { perfect: 'heart' }, home: { style: 'plain' } },
    items,
  )
  const user = userEvent.setup()
  await renderWithRouter(<AchievementsScreen />)
  // Под нагрузкой (pnpm check) экран настроек грузится дольше секунды по умолчанию
  const section = within(
    await screen.findByRole('region', { name: 'Логотип кабинета' }, { timeout: 15_000 }),
  )
  const header = within(section.getByRole('group', { name: 'Для шапки' }))
  const footer = within(section.getByRole('group', { name: 'Для тёмного подвала (необязательно)' }))
  const save = screen.getByRole<HTMLButtonElement>('button', { name: 'Сохранить' })
  expect(footer.queryByRole('button', { name: 'Выбрать картинку' })).toBeNull()

  await user.click(header.getByRole('button', { name: 'Выбрать картинку' }))
  const library = within(await screen.findByRole('dialog'))
  expect(library.queryByRole('button', { name: /^Выбрать «photo.jpg»/ })).toBeNull()
  await user.click(await library.findByRole('button', { name: /^Выбрать «light.svg»/ }))
  await user.click(footer.getByRole('button', { name: 'Выбрать картинку' }))
  await user.click(
    within(await screen.findByRole('dialog')).getByRole('button', { name: /^Выбрать «dark.png»/ }),
  )
  expect(writes).toHaveLength(0)
  await user.click(save)
  await screen.findByText('Настройки сохранены')
  expect(writes).toEqual([{ logo: { light, dark } }])
  expect(save.getAttribute('aria-disabled')).toBe('true')

  await user.click(footer.getByRole('button', { name: 'Убрать картинку' }))
  await user.click(save)
  await screen.findByText('Настройки сохранены')
  expect(writes[1]).toEqual({ logo: { light } })

  await user.click(header.getByRole('button', { name: 'Убрать картинку' }))
  await user.click(save)
  await screen.findByText('Настройки сохранены')
  expect(writes[2]).toEqual({ logo: null })
})

it('загружает имя преподавателя и сохраняет только раздел преподавателя', async () => {
  const writes = mockSettings({
    achievementIcons: { perfect: 'heart' },
    home: { style: 'plain' },
    logo: { light: siteId },
    tutor: { name: 'Валерия' },
  })
  const user = userEvent.setup()
  await renderWithRouter(<AchievementsScreen />)
  const section = within(await screen.findByRole('region', { name: 'Преподаватель' }))
  const name = section.getByRole<HTMLInputElement>('textbox', { name: 'Имя' })
  const note = section.getByRole<HTMLInputElement>('textbox', { name: 'Подпись' })
  const save = screen.getByRole<HTMLButtonElement>('button', { name: 'Сохранить' })
  expect(name.value).toBe('Валерия')
  expect(save.getAttribute('aria-disabled')).toBe('true')
  await user.type(note, '  занятия 1:1 онлайн  ')
  await user.click(save)
  await screen.findByText('Настройки сохранены')
  expect(writes).toEqual([{ tutor: { name: 'Валерия', note: 'занятия 1:1 онлайн' } }])
  expect(note.value).toBe('занятия 1:1 онлайн')
  expect(save.getAttribute('aria-disabled')).toBe('true')
})

it('Enter из поля сохраняет, а фокус переходит на «Сохранить», а не падает на body', async () => {
  const writes = mockSettings({
    achievementIcons: { perfect: 'heart' },
    home: { style: 'plain' },
    tutor: { name: 'Валерия' },
  })
  const user = userEvent.setup()
  await renderWithRouter(<AchievementsScreen />)
  const section = within(await screen.findByRole('region', { name: 'Преподаватель' }))
  const note = section.getByRole<HTMLInputElement>('textbox', { name: 'Подпись' })
  const save = screen.getByRole<HTMLButtonElement>('button', { name: 'Сохранить' })
  await user.type(note, 'онлайн{Enter}')
  await screen.findByText('Настройки сохранены')
  expect(writes).toEqual([{ tutor: { name: 'Валерия', note: 'онлайн' } }])
  expect(document.activeElement).toBe(save)
})

it('сохраняет пример задания и сбрасывает его, когда фраза пуста', async () => {
  const home = { title: 'Английский' }
  const writes = mockSettings({ achievementIcons: {}, home })
  const user = userEvent.setup()
  await renderWithRouter(<AchievementsScreen />)
  const section = within(await screen.findByRole('region', { name: 'Главная кабинета' }))
  expect(section.getByRole('heading', { name: 'Пример задания', level: 3 })).toBeTruthy()
  const fields = [
    ['Подпись листа', 'Выберите ответ'],
    ['Фраза (ответ — в *звёздочках*)', 'I *am* a student.'],
    ['Варианты через запятую', 'am, is,are'],
    ['Записка на розовом стикере', 'Шаг за шагом'],
    ['Записка на жёлтом стикере', 'Запишите ответ'],
  ] as const
  for (const [name, value] of fields) {
    const field = section.getByRole<HTMLInputElement>('textbox', { name })
    fireEvent.change(field, { target: { value } })
    expect(field.value).toBe(value)
  }
  const save = screen.getByRole<HTMLButtonElement>('button', { name: 'Сохранить' })
  await user.click(save)
  await screen.findByText('Настройки сохранены')
  expect(writes).toEqual([
    {
      home: {
        ...home,
        sample: {
          label: 'Выберите ответ',
          sentence: 'I *am* a student.',
          options: ['am', 'is', 'are'],
          mood: 'Шаг за шагом',
          note: 'Запишите ответ',
        },
      },
    },
  ])
  expect(section.getByRole<HTMLInputElement>('textbox', { name: fields[2][0] }).value).toBe(
    'am, is, are',
  )
  await user.clear(section.getByRole('textbox', { name: fields[1][0] }))
  await user.click(save)
  await screen.findByText('Настройки сохранены')
  expect(writes[1]).toEqual({ home })
  expect(section.getByRole<HTMLInputElement>('textbox', { name: fields[2][0] }).value).toBe('')
})

it('показывает ошибки фразы и варианта в полях примера задания', async () => {
  const writes = mockSettings({ achievementIcons: {} })
  await renderWithRouter(<AchievementsScreen />)
  const section = within(await screen.findByRole('region', { name: 'Главная кабинета' }))
  const sentence = section.getByRole('textbox', { name: 'Фраза (ответ — в *звёздочках*)' })
  const options = section.getByRole('textbox', { name: 'Варианты через запятую' })
  const save = screen.getByRole<HTMLButtonElement>('button', { name: 'Сохранить' })
  fireEvent.change(options, { target: { value: 'am, is' } })
  fireEvent.change(sentence, { target: { value: 'I am a student.' } })
  expect(section.getByText(/Отметьте ответ звёздочками/)).toBeTruthy()
  expect(sentence.getAttribute('aria-invalid')).toBe('true')
  expect(save.getAttribute('aria-disabled')).toBe('true')

  fireEvent.change(sentence, { target: { value: 'I *am* a student.' } })
  expect(save.getAttribute('aria-disabled')).toBeNull()
  fireEvent.change(options, { target: { value: `am, ${'a'.repeat(25)}` } })
  expect(options.getAttribute('aria-invalid')).toBe('true')
  expect(save.getAttribute('aria-disabled')).toBe('true')
  expect(writes).toEqual([])
})

it('включает перенос прогресса EnglishBook с курсом сайта и выключает его через null', async () => {
  const writes = mockSettings({ achievementIcons: {} })
  const user = userEvent.setup()
  await renderWithRouter(<AchievementsScreen />)
  const section = within(await screen.findByRole('region', { name: 'Перенос прогресса' }))
  const format = section.getByRole<HTMLSelectElement>('combobox', { name: 'Формат файла' })
  expect(format.value).toBe('')
  // Пока перенос выключен, курсы выбирать не нужно
  expect(section.queryByRole('combobox', { name: /Основной курс/ })).toBeNull()

  await user.selectOptions(format, 'englishbook')
  const main = section.getByRole<HTMLSelectElement>('combobox', { name: /Основной курс/ })
  await within(main).findByRole('option', { name: 'Фотография' })
  await user.selectOptions(main, 'photo')
  const save = screen.getByRole<HTMLButtonElement>('button', { name: 'Сохранить' })
  await user.click(save)
  await screen.findByText('Настройки сохранены')
  // Курс IT не выбран — его ключа нет: при переносе этот курс пропускается
  expect(writes).toEqual([
    { progressImport: { format: 'englishbook', courses: { main: 'photo' } } },
  ])
  expect(save.getAttribute('aria-disabled')).toBe('true')
  // Нажатая кнопка не выключилась: фокус остался на ней
  expect(document.activeElement).toBe(save)

  await user.selectOptions(format, '')
  expect(section.queryByRole('combobox', { name: /Основной курс/ })).toBeNull()
  await user.click(save)
  await screen.findByText('Настройки сохранены')
  expect(writes[1]).toEqual({ progressImport: null })
})

it('показывает курс из настройки, которого уже нет на сайте', async () => {
  mockSettings({
    achievementIcons: {},
    progressImport: { format: 'englishbook', courses: { main: 'photo', it: 'english-it' } },
  })
  await renderWithRouter(<AchievementsScreen />)
  const section = within(await screen.findByRole('region', { name: 'Перенос прогресса' }))
  const itCourse = section.getByRole<HTMLSelectElement>('combobox', { name: /Курс IT/ })
  // Пока курсы грузятся, значение уже выбрано, а пометка «нет на сайте» — только после ответа
  expect(itCourse.value).toBe('english-it')
  expect(
    await within(itCourse).findByRole('option', { name: 'english-it — курса нет на сайте' }),
  ).toBeTruthy()
  expect(itCourse.value).toBe('english-it')
})
