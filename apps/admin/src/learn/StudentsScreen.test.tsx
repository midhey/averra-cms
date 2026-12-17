// @vitest-environment happy-dom
import { cleanup, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { renderWithRouter } from '../test/render-with-router'
import { StudentsScreen } from './StudentsScreen'

const siteId = '275e2d57-beea-401f-ba32-10192c3fd5bc'
const studentId = 'a8b0cb06-f35a-4ce7-a686-f8a90bf41563'
const pendingId = '08e91283-1cc3-4dc3-a2b2-1bcdf78e944b'
const base = `/api/sites/${siteId}/learn/students`
const student = {
  id: studentId,
  name: 'Анна',
  email: 'anna@example.test',
  createdAt: '2026-11-29T12:00:00.000Z',
  lastSeenAt: '2026-11-30T12:00:00.000Z',
  progress: { passed: 1, total: 4, current: { unit: 'Знакомство', module: 'A1' } },
  invited: false,
  access: null,
  extraGrants: 0,
}
const invited = {
  ...student,
  name: '',
  email: 'new@example.test',
  id: pendingId,
  invited: true,
  lastSeenAt: null,
}
const catalog = [
  {
    slug: 'test-course',
    title: 'Английский',
    modules: [{ id: 'a1', title: 'A1' }],
    units: [],
  },
]
const progress = {
  attempts: 2,
  correct: 1,
  topics: ['to be'],
  placement: [{ course: 'Английский', result: { level: 'A2', takenAt: '2026-11-29' } }],
  recent: [{ id: 'first', title: 'Первый урок', score: 0.8, date: '2026-11-29' }],
}
vi.mock('../use-site', () => ({ useSiteId: () => siteId, useSitePageTitle: () => undefined }))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('открывает модальное приглашение из пустого списка и отправляет выбранный доступ', async () => {
  const fetch = vi.fn(async (input: string | URL, init?: RequestInit) => {
    const url = new URL(input, window.location.origin)
    if (url.pathname === `${base}/catalog`) return Response.json(catalog)
    if (url.pathname === `${base}/invite`) {
      expect(init?.method).toBe('POST')
      expect(JSON.parse(String(init?.body))).toEqual({
        email: 'new@example.test',
        name: 'Ирина',
        grant: { course: 'test-course', target: 'module', module: 'a1', expiresAt: null },
      })
      return Response.json({ ok: true })
    }
    expect(url.pathname).toBe(base)
    return Response.json({ items: [], total: 0 })
  })
  vi.stubGlobal('fetch', fetch)
  await renderWithRouter(<StudentsScreen />)
  const user = userEvent.setup()
  expect(await screen.findByRole('heading', { name: 'Учеников пока нет' })).toBeTruthy()
  await user.click(screen.getByRole('button', { name: 'Пригласить ученика' }))
  const dialog = within(await screen.findByRole('dialog', { name: 'Пригласить ученика' }))
  await user.type(dialog.getByLabelText('Почта ученика'), 'new@example.test')
  await user.type(dialog.getByLabelText('Имя', { exact: true }), 'Ирина')
  await dialog.findByRole('option', { name: 'Английский' })
  await user.selectOptions(dialog.getByLabelText('Курс'), 'test-course')
  await user.selectOptions(dialog.getByLabelText('Что открыть'), 'module')
  await user.selectOptions(dialog.getByLabelText('Уровень или модуль'), 'a1')
  await user.click(dialog.getByRole('radio', { name: 'Бессрочно' }))
  await user.click(dialog.getByRole('button', { name: 'Отправить приглашение' }))
  expect(await screen.findByText('Приглашение поставлено в очередь отправки.')).toBeTruthy()
  expect(screen.queryByRole('dialog', { name: 'Пригласить ученика' })).toBeNull()
})

it('фильтрует записи и показывает прогресс выбранного ученика рядом с таблицей', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string | URL) => {
      const url = new URL(input, window.location.origin)
      if (url.pathname === `${base}/catalog`) return Response.json(catalog)
      if (url.pathname === `${base}/${studentId}`)
        return Response.json({
          student,
          courses: [
            {
              slug: 'test-course',
              title: 'Английский',
              passed: 1,
              total: 4,
              started: true,
              attempts: 2,
              correct: 1,
              placement: progress.placement[0]?.result,
            },
            {
              slug: 'photo',
              title: 'Фотография',
              passed: 0,
              total: 2,
              started: false,
              attempts: 0,
              correct: 0,
              placement: null,
            },
          ],
          progress,
          grants: [],
        })
      if (url.pathname === `${base}/${pendingId}`)
        return Response.json({ student: invited, courses: [], progress, grants: [] })
      expect(url.pathname).toBe(base)
      const filter = url.searchParams.get('filter')
      const name = url.searchParams.get('q')
      const items =
        filter === 'invited' ? [invited] : name === 'Анна' ? [student] : [student, invited]
      return Response.json({ items, total: items.length })
    }),
  )
  await renderWithRouter(<StudentsScreen />)
  const user = userEvent.setup()
  const row = await screen.findByRole('row', { name: /Анна.*anna@example.test/ })
  expect(row.getAttribute('data-current')).toBe('true')
  expect(within(row).getByText('Сейчас: A1 · Знакомство')).toBeTruthy()
  const detail = within(await screen.findByRole('complementary', { name: 'Анна' }))
  expect(detail.getByText('Уроков пройдено по всем опубликованным курсам')).toBeTruthy()
  expect(detail.getByText('1 из 6')).toBeTruthy()
  const courses = within(detail.getByRole('list', { name: 'Прогресс по отдельным курсам' }))
  const english = courses.getByRole('progressbar', { name: 'Английский' })
  const photo = courses.getByRole('progressbar', { name: 'Фотография' })
  expect([english.getAttribute('value'), english.getAttribute('max')]).toEqual(['1', '4'])
  expect([photo.getAttribute('value'), photo.getAttribute('max')]).toEqual(['0', '2'])
  expect(courses.getByText(/Верных ответов 50\s*% · Тест уровня A2/)).toBeTruthy()
  expect(courses.getByText('Не начат')).toBeTruthy()
  expect(detail.getByText('to be')).toBeTruthy()
  const search = screen.getByRole('searchbox', { name: 'Имя или почта ученика' })
  await user.type(search, 'Анна')
  await waitFor(() => expect(screen.queryByRole('row', { name: /new@example.test/ })).toBeNull())
  await user.clear(search)
  await user.click(screen.getByRole('radio', { name: 'Приглашены' }))
  expect(await screen.findByRole('complementary', { name: 'Без имени' })).toBeTruthy()
  expect(screen.queryByRole('row', { name: /anna@example.test/ })).toBeNull()
})

it('на последней странице «Дальше» недоступна, но не disabled: фокус остаётся на ней', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string | URL) => {
      const url = new URL(input, window.location.origin)
      if (url.pathname === `${base}/catalog`) return Response.json(catalog)
      if (url.pathname === `${base}/${studentId}`)
        return Response.json({ student, courses: [], progress, grants: [] })
      expect(url.pathname).toBe(base)
      return Response.json({ items: [student], total: 30 })
    }),
  )
  await renderWithRouter(<StudentsScreen />)
  const user = userEvent.setup()
  const next = await screen.findByRole('button', { name: 'Дальше' })
  const back = screen.getByRole('button', { name: 'Назад' })
  expect(back.getAttribute('aria-disabled')).toBe('true')
  expect((back as HTMLButtonElement).disabled).toBe(false)
  await user.click(next)
  await screen.findByText('26–30 из 30')
  await waitFor(() => expect(next.getAttribute('aria-disabled')).toBe('true'))
  expect((next as HTMLButtonElement).disabled).toBe(false)
  expect(document.activeElement).toBe(next)
})
