// @vitest-environment happy-dom
import { draftVersion, LearnPlacementBank } from '@averra/schema'
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { renderWithRouter } from '../test/render-with-router'
import { PlacementScreen } from './PlacementScreen'

const siteId = '275e2d57-beea-401f-ba32-10192c3fd5bc'
const base = `/api/sites/${siteId}`
const path = `${base}/learn/courses/photography`
const longPrompt = `Где находится экспозиция? ${'длинное-слово'.repeat(40)}`
const questions = LearnPlacementBank.parse([
  {
    id: 'first',
    prompt: 'Как настроить свет?',
    level: 'A1',
    skill: 'reading',
    topic: 'Свет',
    passage: 'Краткий текст.',
    options: ['а', 'б', 'в'],
    answer: 1,
  },
  {
    id: 'second',
    prompt: longPrompt,
    level: 'A2',
    skill: 'vocabulary',
    topic: 'Камера',
    options: ['раз', 'два', 'три'],
    answer: 0,
  },
  {
    id: 'third',
    prompt: 'Экспозиция и свет',
    level: 'B1',
    skill: 'vocabulary',
    topic: 'Свет',
    options: ['а', 'б', 'в'],
    answer: 0,
  },
])

vi.mock('../use-site', () => ({ useSiteId: () => siteId, useSitePageTitle: () => undefined }))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('сочетает фильтры, сохраняет полный текст и верный ответ при перестановке', async () => {
  let draft = questions
  const fetch = vi.fn(async (input: string | URL, init?: RequestInit) => {
    switch (new URL(input, window.location.origin).pathname) {
      case base:
        return Response.json({ access: 'owner' })
      case path:
        return Response.json({ draft: { title: 'Фотография' } })
      case `${path}/placement`:
        if (init?.method === 'PUT') draft = JSON.parse(String(init.body)).questions
        return Response.json({ draft, published: questions })
      default:
        throw new Error('Неизвестный маршрут')
    }
  })
  vi.stubGlobal('fetch', fetch)
  await renderWithRouter(<PlacementScreen slug="photography" />)

  const list = within(await screen.findByRole('region', { name: 'Вопросы' }))
  const filter = (name: string, value: string) =>
    fireEvent.change(list.getByRole('combobox', { name }), { target: { value } })
  const count = list.getByRole('status')
  expect(count.textContent).toBe('Найдено 3 из 3')
  fireEvent.change(list.getByRole('searchbox'), { target: { value: ' ЭКСПОЗИЦИЯ ' } })
  expect(count.textContent).toBe('Найдено 2 из 3')
  filter('Часть', 'reading')
  expect(count.textContent).toBe('Найдено 0 из 3')
  filter('Часть', 'vocabulary')
  filter('Уровень', 'A2')
  filter('Тема', 'Камера')
  expect(count.textContent).toBe('Найдено 1 из 3')
  expect(list.getByTitle(longPrompt).textContent).toBe(longPrompt)

  const prompt = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Текст вопроса' })
  expect(prompt.value).toBe(longPrompt)
  fireEvent.change(prompt, { target: { value: 'Новый вопрос' } })
  expect(count.textContent).toBe('Найдено 0 из 3')
  expect(document.body.contains(prompt)).toBe(true)
  // Последние два варианта не удалить: кнопка недоступна, но остаётся в фокусе (aria-disabled)
  expect(
    screen.getByRole('button', { name: 'Удалить вариант 1' }).getAttribute('aria-disabled'),
  ).toBe('true')

  fireEvent.click(screen.getByRole('radio', { name: 'Правильный вариант 2' }))
  fireEvent.click(screen.getByRole('button', { name: 'Переместить вариант 2' }))
  fireEvent.click(screen.getByRole('button', { name: 'Выше' }))
  expect(
    screen.getByRole<HTMLInputElement>('radio', { name: 'Правильный вариант 1' }).checked,
  ).toBe(true)
  expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Вариант 1' }).value).toBe('два')
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить черновик' }))
  await waitFor(() =>
    expect(draft).toEqual([
      questions[0],
      { ...questions[1], prompt: 'Новый вопрос', options: ['два', 'раз', 'три'], answer: 0 },
      questions[2],
    ]),
  )
  fireEvent.click(list.getByRole('button', { name: 'Сбросить' }))
  expect(count.textContent).toBe('Найдено 3 из 3')
})

it('после удаления вопроса фокус — на соседний вопрос, в пустом списке — на заголовок', async () => {
  const fetch = vi.fn(async (input: string | URL) => {
    switch (new URL(input, window.location.origin).pathname) {
      case base:
        return Response.json({ access: 'owner' })
      case path:
        return Response.json({ draft: { title: 'Фотография' } })
      case `${path}/placement`:
        return Response.json({ draft: questions.slice(0, 2), published: [] })
      default:
        throw new Error('Неизвестный маршрут')
    }
  })
  vi.stubGlobal('fetch', fetch)
  await renderWithRouter(<PlacementScreen slug="photography" />)
  const list = within(await screen.findByRole('region', { name: 'Вопросы' }))
  // Правок нет: «Сохранить черновик» недоступна, но остаётся в порядке Tab
  const save = screen.getByRole('button', { name: 'Сохранить черновик' }) as HTMLButtonElement
  expect(save.disabled).toBe(false)
  expect(save.getAttribute('aria-disabled')).toBe('true')

  // Открыт первый вопрос: после удаления фокус на строке следующего
  fireEvent.click(screen.getByRole('button', { name: 'Удалить вопрос' }))
  await waitFor(() =>
    expect((document.activeElement as HTMLElement | null)?.dataset.questionId).toBe('second'),
  )
  expect(list.getByRole('status').textContent).toBe('Найдено 1 из 1')

  fireEvent.click(screen.getByRole('button', { name: 'Удалить вопрос' }))
  await waitFor(() =>
    expect(document.activeElement).toBe(list.getByRole('heading', { name: 'Вопросы' })),
  )
  expect(list.getByText('Вопросов пока нет.')).toBeTruthy()
})

it('после 409 банк сохраняется поверх свежей версии, а для нового банка уходит версия «пусто»', async () => {
  let version = 'v1'
  let draft = questions
  const sent: (string | null)[] = []
  const fetch = vi.fn(async (input: string | URL, init?: RequestInit) => {
    const url = new URL(input, window.location.origin)
    switch (url.pathname) {
      case base:
        return Response.json({ access: 'owner' })
      case path:
        return Response.json({ draft: { title: 'Фотография' } })
      case `${path}/placement`:
        if (init?.method === 'PUT') {
          sent.push(url.searchParams.get('version'))
          if (url.searchParams.get('version') !== version) {
            const error = {
              code: 'draft_changed',
              message: 'Черновик теста уровня изменили в другом месте',
              issues: [],
            }
            return Response.json({ error }, { status: 409 })
          }
          draft = JSON.parse(String(init.body)).questions
          version = 'v3'
          return Response.json({ ok: true, version })
        }
        return Response.json({ draft, published: questions, version })
      default:
        throw new Error('Неизвестный маршрут')
    }
  })
  vi.stubGlobal('fetch', fetch)
  await renderWithRouter(<PlacementScreen slug="photography" />)
  const prompt = await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Текст вопроса' })
  fireEvent.change(prompt, { target: { value: 'Мой вопрос' } })
  // Пока банк открыт, его сохранил агент: версия на сервере другая
  version = 'v2'
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить черновик' }))
  const overwrite = await screen.findByRole('button', { name: 'Сохранить мои правки поверх' })
  expect(screen.getByRole('button', { name: 'Загрузить свежую версию' })).toBeTruthy()
  expect(sent).toEqual(['v1'])

  fireEvent.click(overwrite)
  await waitFor(() => expect(sent).toEqual(['v1', 'v2']))
  await waitFor(() => expect(draft[0]?.prompt).toBe('Мой вопрос'))
  await waitFor(() =>
    expect(screen.queryByRole('button', { name: 'Сохранить мои правки поверх' })).toBeNull(),
  )
})

it('новый банк сохраняется с версией «пусто»: банк, созданный за это время, не затрётся', async () => {
  const sent: (string | null)[] = []
  const fetch = vi.fn(async (input: string | URL, init?: RequestInit) => {
    const url = new URL(input, window.location.origin)
    switch (url.pathname) {
      case base:
        return Response.json({ access: 'owner' })
      case path:
        return Response.json({ draft: { title: 'Фотография' } })
      case `${path}/placement`:
        if (init?.method === 'PUT') {
          sent.push(url.searchParams.get('version'))
          return Response.json({ ok: true, version: 'v1' })
        }
        return Response.json(
          { error: { code: 'not_found', message: 'У курса нет теста уровня' } },
          { status: 404 },
        )
      default:
        throw new Error('Неизвестный маршрут')
    }
  })
  vi.stubGlobal('fetch', fetch)
  await renderWithRouter(<PlacementScreen slug="photography" />)
  fireEvent.click(await screen.findByRole('button', { name: 'Вопрос' }))
  fireEvent.change(screen.getByRole('textbox', { name: 'Текст вопроса' }), {
    target: { value: 'I ___ ready.' },
  })
  for (const [index, value] of ['am', 'is', 'are'].entries()) {
    fireEvent.change(screen.getByRole('textbox', { name: `Вариант ${index + 1}` }), {
      target: { value },
    })
  }
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить черновик' }))
  await waitFor(() => expect(sent).toEqual([draftVersion(null)]))
})

it('правки банка остаются на экране, если свежую версию загрузить не удалось', async () => {
  let failing = false
  const fetch = vi.fn(async (input: string | URL, init?: RequestInit) => {
    const url = new URL(input, window.location.origin)
    if (url.pathname === base) return Response.json({ access: 'owner' })
    if (url.pathname === path) return Response.json({ draft: { title: 'Фотография' } })
    if (init?.method === 'PUT')
      return Response.json(
        { error: { code: 'draft_changed', message: 'Черновик теста изменили', issues: [] } },
        { status: 409 },
      )
    if (failing)
      return Response.json(
        { error: { code: 'error', message: 'Сервер недоступен', issues: [] } },
        { status: 502 },
      )
    return Response.json({ draft: questions, published: questions, version: 'v1' })
  })
  vi.stubGlobal('fetch', fetch)
  await renderWithRouter(<PlacementScreen slug="photography" />)
  const prompt = await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Текст вопроса' })
  fireEvent.change(prompt, { target: { value: 'Мой вопрос' } })
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить черновик' }))
  await screen.findByRole('button', { name: 'Загрузить свежую версию' })
  failing = true
  for (const name of ['Загрузить свежую версию', 'Сохранить мои правки поверх']) {
    fireEvent.click(screen.getByRole('button', { name }))
    expect(await screen.findByText('Не удалось загрузить: Сервер недоступен')).toBeTruthy()
    expect(prompt.value).toBe('Мой вопрос')
    await waitFor(() =>
      expect(screen.getByRole('button', { name }).getAttribute('aria-disabled')).toBeNull(),
    )
  }
})

it('пока загружается свежий банк, правки не принимаются, а после него — сразу', async () => {
  let server = { draft: questions, version: 'v1' }
  let slow: Promise<void> | undefined
  const sent: (string | null)[] = []
  const fetch = vi.fn(async (input: string | URL, init?: RequestInit) => {
    const url = new URL(input, window.location.origin)
    if (url.pathname === base) return Response.json({ access: 'owner' })
    if (url.pathname === path) return Response.json({ draft: { title: 'Фотография' } })
    if (init?.method === 'PUT') {
      sent.push(url.searchParams.get('version'))
      return Response.json(
        { error: { code: 'draft_changed', message: 'Черновик теста изменили', issues: [] } },
        { status: 409 },
      )
    }
    await slow
    return Response.json({ ...server, published: questions })
  })
  vi.stubGlobal('fetch', fetch)
  await renderWithRouter(<PlacementScreen slug="photography" />)
  const prompt = await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Текст вопроса' })
  fireEvent.change(prompt, { target: { value: 'Мой вопрос' } })
  const save = screen.getByRole('button', { name: 'Сохранить черновик' })
  fireEvent.click(save)
  const fresh = await screen.findByRole('button', { name: 'Загрузить свежую версию' })
  server = {
    draft: questions.map((item, index) => (index ? item : { ...item, prompt: 'Вопрос коллеги' })),
    version: 'v2',
  }
  const loading = Promise.withResolvers<void>()
  slow = loading.promise
  fireEvent.click(fresh)
  await waitFor(() => expect(fresh.getAttribute('aria-busy')).toBe('true'))
  fireEvent.change(prompt, { target: { value: 'Набрано во время загрузки' } })
  expect(prompt.value).toBe('Мой вопрос')
  fireEvent.click(screen.getByRole('button', { name: 'Удалить вопрос' }))
  expect(screen.getByText('Найдено 3 из 3')).toBeTruthy()
  fireEvent.click(save)
  expect(sent).toEqual(['v1'])

  // Банк уже на экране: обновление остальных данных в фоне правкам не мешает
  slow = new Promise(() => {})
  loading.resolve()
  await waitFor(() => expect(prompt.value).toBe('Вопрос коллеги'))
  fireEvent.change(prompt, { target: { value: 'Новая правка' } })
  expect(prompt.value).toBe('Новая правка')
})

it.each([
  ['банк уже был', questions],
  ['первого банка ещё не было', null],
])('сохранилось, а перечитать не вышло (%s): на экране сохранённое', async (_, initial) => {
  let server: unknown = initial
  let broken = false
  const sent: { version: string | null; prompts: string[] }[] = []
  vi.stubGlobal('fetch', async (input: string | URL, init?: RequestInit) => {
    const url = new URL(input, window.location.origin)
    if (init?.method === 'PUT') {
      const next = JSON.parse(String(init.body)).questions as { prompt: string }[]
      sent.push({
        version: url.searchParams.get('version'),
        prompts: next.map(({ prompt }) => prompt),
      })
      server = next
      broken = true
      return Response.json({ ok: true, version: draftVersion(next) })
    }
    if (broken) return Response.json({}, { status: 502 })
    if (url.pathname === base) return Response.json({ access: 'owner' })
    if (url.pathname === path) return Response.json({ draft: { title: 'Фотография' } })
    if (server === null) return Response.json({}, { status: 404 })
    return Response.json({ draft: server, published: questions, version: draftVersion(server) })
  })
  await renderWithRouter(<PlacementScreen slug="photography" />)
  const list = within(await screen.findByRole('region', { name: 'Вопросы' }))
  const prompt = () => screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Текст вопроса' })
  const saveButton = () => screen.getByRole('button', { name: 'Сохранить черновик' })
  const total = initial ? 3 : 1
  if (!initial) {
    fireEvent.click(screen.getByRole('button', { name: 'Вопрос' }))
    for (const [index, value] of ['а', 'б', 'в'].entries()) {
      fireEvent.change(screen.getByRole('textbox', { name: `Вариант ${index + 1}` }), {
        target: { value },
      })
    }
  }
  fireEvent.change(prompt(), { target: { value: 'Первая правка' } })
  fireEvent.click(saveButton())
  await waitFor(() => expect(sent).toHaveLength(1))
  await waitFor(() => expect(saveButton().getAttribute('aria-disabled')).toBe('true'))
  expect(list.getByRole('status').textContent).toBe(`Найдено ${total} из ${total}`)
  expect(prompt().value).toBe('Первая правка')

  fireEvent.change(prompt(), { target: { value: 'Вторая правка' } })
  fireEvent.click(saveButton())
  await waitFor(() => expect(sent).toHaveLength(2))
  expect(sent[0]?.version).toBe(draftVersion(initial))
  expect(sent[1]?.version).not.toBe(sent[0]?.version)
  expect(sent[1]?.prompts[0]).toBe('Вторая правка')
  expect(sent[1]?.prompts).toHaveLength(total)
})
