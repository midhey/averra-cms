// @vitest-environment happy-dom
import { type LearnCourseContent, LearnCourseDraft, PAID_ACCESS_CODE } from '@averra/schema'
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { renderWithRouter } from '../test/render-with-router'
import { CourseScreen } from './CoursesScreen'
import { courseQuery } from './learn-api'

const siteId = '275e2d57-beea-401f-ba32-10192c3fd5bc'
vi.mock('../use-site', () => ({ useSiteId: () => siteId, useSitePageTitle: () => undefined }))
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const content: LearnCourseContent = {
  title: 'Английский',
  description: '',
  exerciseSets: ['basic'],
  modules: [
    { id: 'a1', title: 'A1', description: '' },
    { id: 'a2', title: 'A2', description: '' },
  ],
}

function unit(key: string, title: string, lesson: string, changed = false, moduleId = 'a1') {
  const draft = { title, description: '', moduleId }
  return {
    key,
    draft,
    published: draft,
    access: 'free',
    draftAccess: null,
    draftPosition: null,
    version: `${key}-v1`,
    lessons: [
      {
        id: key,
        title: lesson,
        draftRevision: 3,
        version: `${key}-lesson-v1`,
        exerciseCount: 2,
        effectiveDraftAccess: 'free',
        draftAccess: null,
        draftPosition: null,
        published: true,
        hasChanges: changed,
      },
    ],
  }
}

async function outline() {
  let draft = content
  let units = [
    unit('first', 'Правило', 'Глагол to be'),
    unit('second', 'Семья', 'Мои родственники', true),
    unit('third', 'Город', 'Как найти дорогу', false, 'a2'),
  ]
  const fetch = vi.fn(async (input: string | URL, init?: RequestInit) => {
    const url = new URL(input, window.location.origin)
    const base = `/api/sites/${siteId}`
    if (url.pathname === base)
      return Response.json({ access: 'owner', learnAppUrl: 'https://learn.example.test/' })
    const path = `${base}/learn/courses/english`
    if (url.pathname === `${path}/unit-access`) {
      const { ids, access } = JSON.parse(String(init?.body))
      units = units.map((unit) =>
        !ids.includes(unit.key)
          ? unit
          : {
              ...unit,
              access,
              lessons: unit.lessons.map((lesson) => ({ ...lesson, effectiveDraftAccess: access })),
            },
      )
      return Response.json({ ok: true })
    }
    if (url.pathname === `${path}/publish-units`) return Response.json({ ok: true })
    expect(url.pathname).toBe(path)
    if (init?.method === 'PUT') {
      draft = LearnCourseDraft.parse(JSON.parse(String(init.body))).content
      return Response.json({ ok: true })
    }
    return Response.json({
      slug: 'english',
      draft,
      published: content,
      draftVersion: 'course-v1',
      placementVersion: 'bank-v1',
      units,
    })
  })
  vi.stubGlobal('fetch', fetch)
  const { queryClient } = await renderWithRouter(<CourseScreen slug="english" />)
  await screen.findByRole('heading', { name: 'Оглавление' })
  return { fetch, queryClient }
}

it('сохраняет категорию в настройках курса и подставляет её при повторном открытии', async () => {
  const { fetch, queryClient } = await outline()
  const openSettings = () =>
    fireEvent.click(screen.getByRole('button', { name: 'Настройки курса' }))
  openSettings()
  const category = await screen.findByRole<HTMLInputElement>('textbox', { name: 'Категория' })
  expect(category.value).toBe('')
  fireEvent.change(category, { target: { value: 'Для работы' } })
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить черновик' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  const save = fetch.mock.calls.find(([, init]) => init?.method === 'PUT')
  expect(JSON.parse(String(save?.[1]?.body))).toEqual({
    content: { ...content, category: 'Для работы' },
  })
  // Сохранение сверяет версию настроек, которую видел человек
  expect(new URL(String(save?.[0]), window.location.origin).searchParams.get('version')).toBe(
    'course-v1',
  )
  await waitFor(() =>
    expect(queryClient.getQueryData(courseQuery(siteId, 'english').queryKey)?.draft.category).toBe(
      'Для работы',
    ),
  )
  openSettings()
  expect((await screen.findByRole<HTMLInputElement>('textbox', { name: 'Категория' })).value).toBe(
    'Для работы',
  )
})

it('отключает общую публикацию без правок и включает при новом черновике', async () => {
  const { queryClient } = await outline()
  const { queryKey } = courseQuery(siteId, 'english')
  const original = queryClient.getQueryData(queryKey)
  if (!original) throw new Error('Курс не загрузился')
  expect(
    screen.getByRole('button', { name: 'Опубликовать правки · 1' }).getAttribute('aria-disabled'),
  ).toBeNull()

  const published = {
    ...original,
    units: original.units.map((unit) => ({
      ...unit,
      lessons: unit.lessons.map((lesson) => ({ ...lesson, hasChanges: false })),
    })),
  }
  act(() => queryClient.setQueryData(queryKey, published))
  const inactive = await screen.findByRole<HTMLButtonElement>('button', {
    name: 'Все правки опубликованы',
  })
  // Недоступна, но не disabled: нажатая только что кнопка не теряет фокус
  expect(inactive.disabled).toBe(false)
  expect(inactive.getAttribute('aria-disabled')).toBe('true')

  for (const next of [
    { ...published, placementHasChanges: true },
    { ...published, draft: { ...published.draft, title: 'Новый заголовок' } },
    {
      ...published,
      units: published.units.map((unit) =>
        unit.key === 'first' ? { ...unit, draftPosition: 10 } : unit,
      ),
    },
  ]) {
    act(() => queryClient.setQueryData(queryKey, next))
    const ready = await screen.findByRole<HTMLButtonElement>('button', {
      name: 'Опубликовать правки · 1',
    })
    expect(ready.getAttribute('aria-disabled')).toBeNull()
  }
})

it('ищет урок по названию в разных модулях и показывает правки и закрытый доступ', async () => {
  await outline()
  expect(screen.getByRole('tab', { name: 'A1 · 2' }).getAttribute('aria-selected')).toBe('true')
  expect(screen.getByRole('link', { name: /^Открыть как ученик/ }).getAttribute('href')).toBe(
    'https://learn.example.test/courses/english',
  )
  fireEvent.change(screen.getByRole('searchbox', { name: 'Найти урок' }), {
    target: { value: 'дорогу' },
  })
  expect(screen.getByRole('tab', { name: 'A2 · 1' }).getAttribute('aria-selected')).toBe('true')
  expect(screen.getByRole('link', { name: 'Как найти дорогу' })).toBeTruthy()
  expect(screen.queryByRole('link', { name: 'Глагол to be' })).toBeNull()
  fireEvent.change(screen.getByRole('searchbox', { name: 'Найти урок' }), { target: { value: '' } })
  fireEvent.click(screen.getByRole('radio', { name: 'Правки · 1' }))
  expect(screen.getByRole('link', { name: 'Мои родственники' })).toBeTruthy()
  expect(screen.getByText('2 упражнения')).toBeTruthy()
  expect(screen.queryByRole('link', { name: 'Глагол to be' })).toBeNull()
  fireEvent.click(screen.getByRole('switch', { name: /^Доступ к юниту «Семья»/ }))
  await waitFor(() =>
    expect(
      (screen.getByRole('switch', { name: /^Доступ к юниту «Семья»/ }) as HTMLInputElement).checked,
    ).toBe(false),
  )
  fireEvent.click(screen.getByRole('radio', { name: 'Закрытые' }))
  expect(screen.getByRole('link', { name: 'Мои родственники' })).toBeTruthy()
  expect(screen.queryByRole('switch', { name: /^Доступ к юниту «Правило»/ })).toBeNull()
})

it('на узком экране переключает модули списком и даёт прямую ссылку на существующий банк', async () => {
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: true,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
  const { queryClient } = await outline()
  expect(screen.queryByRole('tablist', { name: 'Модули' })).toBeNull()
  fireEvent.change(screen.getByRole('combobox', { name: 'Модуль' }), { target: { value: 'a2' } })
  expect(screen.getByRole('link', { name: 'Как найти дорогу' })).toBeTruthy()
  expect(screen.queryByRole('link', { name: 'Глагол to be' })).toBeNull()

  const name = 'Банк вопросов теста уровня'
  expect(screen.queryByRole('link', { name })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Действия с курсом' }))
  expect(screen.getByRole('button', { name: 'Создать банк вопросов теста уровня' })).toBeTruthy()
  const { queryKey } = courseQuery(siteId, 'english')
  act(() =>
    queryClient.setQueryData(queryKey, (course) => course && { ...course, hasPlacement: true }),
  )
  expect((await screen.findByRole('link', { name })).getAttribute('href')).toBe(
    '/courses/english/placement',
  )
  expect(screen.queryByRole('button', { name: 'Создать банк вопросов теста уровня' })).toBeNull()
})

it('меняет доступ выбранных юнитов одним запросом и подтверждает публикацию', async () => {
  const { fetch } = await outline()
  fireEvent.click(screen.getByRole('checkbox', { name: 'Выбрать юнит «Правило»' }))
  fireEvent.click(screen.getByRole('checkbox', { name: 'Выбрать юнит «Семья»' }))
  const actions = screen.getByRole('region', { name: 'Действия с выбранными' })
  expect(within(actions).getByText('Выбрано 2')).toBeTruthy()
  fireEvent.click(within(actions).getByRole('button', { name: 'Закрыть' }))
  await waitFor(() =>
    expect(
      (screen.getByRole('switch', { name: /^Доступ к юниту «Правило»/ }) as HTMLInputElement)
        .checked,
    ).toBe(false),
  )
  expect(
    fetch.mock.calls
      .filter(([url]) => String(url).endsWith('/unit-access'))
      .map(([, init]) => JSON.parse(String(init?.body))),
  ).toEqual([{ ids: ['first', 'second'], access: 'locked' }])
  fireEvent.click(within(actions).getByRole('button', { name: 'Опубликовать правки' }))
  const confirm = await screen.findByRole('alertdialog')
  // Окно называет, что изменено в выбранных юнитах
  expect(within(confirm).getByText('Урок «Мои родственники»')).toBeTruthy()
  expect(fetch.mock.calls.some(([url]) => String(url).endsWith('/publish-units'))).toBe(false)
  fireEvent.click(within(confirm).getByRole('button', { name: 'Опубликовать правки' }))
  // Вместе с выбором уходит то, что видел человек: версии из оглавления
  await waitFor(() =>
    expect(
      fetch.mock.calls
        .filter(([url]) => String(url).endsWith('/publish-units'))
        .map(([, init]) => JSON.parse(String(init?.body))),
    ).toEqual([
      {
        ids: ['first', 'second'],
        seen: {
          course: 'course-v1',
          placement: 'bank-v1',
          order: ['first', 'second', 'third'],
          units: { first: 'first-v1', second: 'second-v1', third: 'third-v1' },
          lessons: {
            first: 'first-lesson-v1',
            second: 'second-lesson-v1',
            third: 'third-lesson-v1',
          },
        },
      },
    ]),
  )
})

it('переспрашивает, если публикация заберёт уроки у покупателей модуля', async () => {
  const { fetch } = await outline()
  const message = 'Юниты уходят из купленных модулей: «Семья» — из модуля «A1»'
  const refuse = () =>
    fetch.mockImplementationOnce(async () =>
      Response.json(
        { salesVersion: 'sales-v1', error: { code: PAID_ACCESS_CODE, message } },
        { status: 409 },
      ),
    )
  const bodies = () =>
    fetch.mock.calls
      .filter(([url]) => String(url).endsWith('/publish-units'))
      .map(([, init]) => JSON.parse(String(init?.body)))
  const publish = async () => {
    refuse()
    fireEvent.click(
      within(screen.getByRole('region', { name: 'Действия с выбранными' })).getByRole('button', {
        name: 'Опубликовать правки',
      }),
    )
    fireEvent.click(await screen.findByRole('button', { name: 'Опубликовать юнит' }))
    return screen.findByRole('alertdialog', { name: 'Забрать уроки у покупателей?' })
  }
  fireEvent.click(screen.getByRole('checkbox', { name: 'Выбрать юнит «Семья»' }))

  // Отказ оставляет всё как было и объясняет, почему не опубликовано
  const first = await publish()
  expect(within(first).getByText(message)).toBeTruthy()
  fireEvent.click(within(first).getByRole('button', { name: 'Отмена' }))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  expect(screen.getByText(message)).toBeTruthy()
  expect(bodies()).toHaveLength(1)

  const second = await publish()
  fireEvent.click(within(second).getByRole('button', { name: 'Опубликовать, несмотря на оплаты' }))
  expect(await screen.findByText('Изменения сохранены.')).toBeTruthy()
  const [, asked, confirmed] = bodies()
  expect(asked).not.toHaveProperty('paid')
  expect(confirmed).toEqual({ ...asked, paid: 'confirm', salesVersion: 'sales-v1' })
})

it('перед удалением юнита называет покупателей его модуля', async () => {
  const { fetch } = await outline()
  fetch.mockImplementationOnce(async () =>
    Response.json({ version: 'sales-v2', paidGrants: 0, moduleGrants: 2, products: 0 }),
  )
  fireEvent.click(screen.getByRole('button', { name: 'Действия с юнитом «Правило»' }))
  fireEvent.click(screen.getByRole('button', { name: 'Удалить юнит' }))
  const confirm = await screen.findByRole('alertdialog')
  expect(within(confirm).getByText(/к его модулю: 2/)).toBeTruthy()
  fireEvent.click(within(confirm).getByRole('button', { name: 'Удалить, несмотря на оплаты' }))
  await waitFor(() =>
    expect(
      fetch.mock.calls.some(([url]) => String(url).includes('paid=confirm&salesVersion=sales-v2')),
    ).toBe(true),
  )
})
