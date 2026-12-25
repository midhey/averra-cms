// @vitest-environment happy-dom
import { draftVersion } from '@averra/schema'
import { useQuery } from '@tanstack/react-query'
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { renderWithRouter } from '../test/render-with-router'
import {
  learnKey,
  type ReferenceArticleRow,
  referenceArticleQuery,
  referenceQuery,
} from './learn-api'
import { ReferenceEditor } from './ReferenceEditor'

const siteId = '275e2d57-beea-401f-ba32-10192c3fd5bc'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

// Опубликована ли статья «на сервере»: запрос снятия меняет флаг, обновление кеша его читает
let published = true

const row = () =>
  ({
    key: 'to-be',
    title: 'To be',
    level: 'A1',
    published,
    changed: false,
    publicUrl: null,
  }) as unknown as ReferenceArticleRow

/** Список статей из кеша: после записи useLearnWrite сбрасывает ключи обучения, и строка обновляется */
function Harness() {
  const { data } = useQuery({
    queryKey: [...learnKey(siteId), 'reference-test'],
    queryFn: async () => [row()],
    initialData: [row()],
  })
  return (
    <ReferenceEditor
      siteId={siteId}
      slug="english"
      articleKey="to-be"
      draft={undefined}
      articles={data}
      canPublish
      path="Справочник"
      onCreated={() => {}}
    />
  )
}

it('«Снять с публикации» не выключается во время запроса, а после него фокус — на «Опубликовать»', async () => {
  published = true
  let release: () => void = () => {}
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      await new Promise<void>((resolve) => {
        release = resolve
      })
      published = false
      return Response.json({ ok: true })
    }),
  )
  await renderWithRouter(<Harness />)
  const unpublish = screen.getByRole('button', { name: 'Снять с публикации' }) as HTMLButtonElement
  unpublish.focus()
  fireEvent.click(unpublish)

  // fieldset вокруг кнопки не выключился: кнопка занята, но в фокусе
  await waitFor(() => expect(unpublish.getAttribute('aria-busy')).toBe('true'))
  expect(unpublish.disabled).toBe(false)
  expect(document.activeElement).toBe(unpublish)
  const save = screen.getByRole('button', { name: 'Сохранить черновик' }) as HTMLButtonElement
  expect(save.disabled).toBe(false)
  expect(save.getAttribute('aria-disabled')).toBe('true')

  release()
  // Статья снята: кнопки «Снять с публикации» больше нет, фокус не на body
  await waitFor(() =>
    expect(screen.queryByRole('button', { name: 'Снять с публикации' })).toBeNull(),
  )
  await waitFor(() =>
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Опубликовать' })),
  )
})

const article = (title: string) => ({
  title,
  description: 'Как диафрагма влияет на снимок.',
  level: 'Начальный',
  intro: 'Диафрагма регулирует поток света.',
  sections: [{ heading: 'Отверстие', text: 'Сравним значения.' }],
  mistakes: [{ wrong: 'f/8 шире f/2', right: 'f/2 шире f/8', note: 'Чем меньше число, тем шире.' }],
  quiz: [
    {
      prompt: 'Где отверстие шире?',
      options: ['f/2', 'f/8'],
      answer: 0,
      explanation: 'Число f/2 меньше.',
    },
  ],
  related: [],
})

/** Статья из «сервера» через кеш: «Загрузить свежую версию» перечитывает её */
function ArticleHarness() {
  const { data } = useQuery(referenceArticleQuery(siteId, 'english', 'to-be'))
  if (!data) return null
  return (
    <ReferenceEditor
      siteId={siteId}
      slug="english"
      articleKey="to-be"
      draft={data.draft}
      version={data.version}
      articles={[row()]}
      canPublish={false}
      path="Справочник"
      onCreated={() => {}}
    />
  )
}

it('после 409 «Загрузить свежую версию» заменяет правки черновиком с сервера', async () => {
  // Черновик на сервере: агент сохранит свою правку, пока статья открыта
  let server = { draft: article('Диафрагма'), version: 'v1' }
  const versions: (string | null)[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = new URL(input, window.location.origin)
      if (init?.method === 'PUT') {
        versions.push(url.searchParams.get('version'))
        return Response.json(
          {
            error: {
              code: 'draft_changed',
              message: 'Черновик статьи изменили в другом месте',
              issues: [],
            },
          },
          { status: 409 },
        )
      }
      return Response.json({ key: 'to-be', published: null, ...server })
    }),
  )
  await renderWithRouter(<ArticleHarness />)
  const title = (await screen.findByRole('textbox', {
    name: 'Название статьи',
  })) as HTMLInputElement
  fireEvent.change(title, { target: { value: 'Моя правка' } })
  server = { draft: article('Правка агента'), version: 'v2' }
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить черновик' }))

  const fresh = await screen.findByRole('button', { name: 'Загрузить свежую версию' })
  expect(versions).toEqual(['v1'])
  // У статьи выход один: «поверх» нет, нужное копируют заранее
  expect(screen.queryByRole('button', { name: 'Сохранить мои правки поверх' })).toBeNull()
  fireEvent.click(fresh)
  await waitFor(() => expect(title.value).toBe('Правка агента'))
  await waitFor(() =>
    expect(screen.queryByRole('button', { name: 'Загрузить свежую версию' })).toBeNull(),
  )
  expect(screen.getByText('Загружена свежая версия черновика.')).toBeTruthy()
})

it('правки статьи остаются на экране, если свежую версию загрузить не удалось', async () => {
  let failing = false
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_input: string | URL, init?: RequestInit) => {
      if (init?.method === 'PUT')
        return Response.json(
          { error: { code: 'draft_changed', message: 'Черновик статьи изменили', issues: [] } },
          { status: 409 },
        )
      if (failing)
        return Response.json(
          { error: { code: 'error', message: 'Сервер недоступен', issues: [] } },
          { status: 502 },
        )
      return Response.json({
        key: 'to-be',
        published: null,
        draft: article('Диафрагма'),
        version: 'v1',
      })
    }),
  )
  await renderWithRouter(<ArticleHarness />)
  const title = (await screen.findByRole('textbox', {
    name: 'Название статьи',
  })) as HTMLInputElement
  fireEvent.change(title, { target: { value: 'Моя правка' } })
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить черновик' }))
  const fresh = await screen.findByRole('button', { name: 'Загрузить свежую версию' })
  failing = true
  fireEvent.click(fresh)
  expect(await screen.findByText('Не удалось загрузить: Сервер недоступен')).toBeTruthy()
  expect(title.value).toBe('Моя правка')
  // Конфликт не разрешён: кнопка остаётся, загрузку можно повторить
  expect(screen.getByRole('button', { name: 'Загрузить свежую версию' })).toBeTruthy()
})

it('во время сохранения поле названия не выключается и не теряет фокус, правки не принимаются', async () => {
  let release: () => void = () => {}
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_input: string | URL, init?: RequestInit) => {
      if (init?.method === 'PUT') {
        await new Promise<void>((resolve) => {
          release = resolve
        })
        return Response.json({ ok: true })
      }
      return Response.json({
        key: 'to-be',
        published: null,
        draft: article('Диафрагма'),
        version: 'v1',
      })
    }),
  )
  await renderWithRouter(<ArticleHarness />)
  const title = (await screen.findByRole('textbox', {
    name: 'Название статьи',
  })) as HTMLInputElement
  title.focus()
  fireEvent.change(title, { target: { value: 'Моя правка' } })
  const form = title.closest('form')
  if (!form) throw new Error('нет формы')
  // Enter из поля: форма отправляется, фокус остаётся в поле
  fireEvent.submit(form)

  await waitFor(() => expect(title.getAttribute('aria-busy')).toBe('true'))
  expect(title.disabled).toBe(false)
  expect(document.activeElement).toBe(title)
  fireEvent.change(title, { target: { value: 'Набрано во время записи' } })
  expect(title.value).toBe('Моя правка')

  release()
  await waitFor(() => expect(title.hasAttribute('aria-busy')).toBe(false))
})

it('пока загружается свежая версия, правки статьи не принимаются, а после неё — сразу', async () => {
  let server = { draft: article('Диафрагма'), version: 'v1' }
  let slow: Promise<void> | undefined
  const versions: (string | null)[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string | URL, init?: RequestInit) => {
      if (init?.method === 'PUT') {
        versions.push(new URL(input, window.location.origin).searchParams.get('version'))
        return Response.json(
          { error: { code: 'draft_changed', message: 'Черновик статьи изменили', issues: [] } },
          { status: 409 },
        )
      }
      await slow
      return Response.json({ key: 'to-be', published: null, ...server })
    }),
  )
  await renderWithRouter(<ArticleHarness />)
  const title = await screen.findByRole<HTMLInputElement>('textbox', { name: 'Название статьи' })
  fireEvent.change(title, { target: { value: 'Моя правка' } })
  const save = screen.getByRole('button', { name: 'Сохранить черновик' })
  fireEvent.click(save)
  const fresh = await screen.findByRole('button', { name: 'Загрузить свежую версию' })
  server = { draft: article('Правка агента'), version: 'v2' }
  const loading = Promise.withResolvers<void>()
  slow = loading.promise
  fireEvent.click(fresh)
  await waitFor(() => expect(title.getAttribute('aria-busy')).toBe('true'))
  fireEvent.change(title, { target: { value: 'Набрано во время загрузки' } })
  expect(title.value).toBe('Моя правка')
  fireEvent.click(save)
  expect(versions).toEqual(['v1'])

  // Черновик уже на экране: обновление остальных данных в фоне правкам не мешает
  slow = new Promise(() => {})
  loading.resolve()
  await waitFor(() => expect(title.value).toBe('Правка агента'))
  await waitFor(() => expect(document.activeElement).toBe(title))
  fireEvent.change(title, { target: { value: 'Новая правка' } })
  expect(title.value).toBe('Новая правка')
})

it('сохранилось, а перечитать не вышло: на экране сохранённое, второе сохранение ничего не затирает', async () => {
  let server = article('Диафрагма')
  let broken = false
  const sent: { version: string | null; content: { title: string; intro: string } }[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = new URL(input, window.location.origin)
      if (init?.method === 'PUT') {
        const { content } = JSON.parse(String(init.body))
        sent.push({ version: url.searchParams.get('version'), content })
        server = content
        broken = true
        return Response.json({ key: 'to-be', version: draftVersion(content) })
      }
      if (broken) return Response.json({}, { status: 502 })
      if (url.pathname.endsWith('/reference')) {
        return Response.json([{ ...row(), title: 'Диафрагма', published: true, changed: false }])
      }
      const first = article('Диафрагма')
      return Response.json({
        key: 'to-be',
        draft: server,
        published: first,
        version: draftVersion(server),
      })
    }),
  )
  function Screen() {
    const { data } = useQuery(referenceArticleQuery(siteId, 'english', 'to-be'))
    const { data: articles } = useQuery(referenceQuery(siteId, 'english'))
    if (!data || !articles) return null
    return (
      <ReferenceEditor
        siteId={siteId}
        slug="english"
        articleKey="to-be"
        draft={data.draft}
        version={data.version}
        articles={articles}
        canPublish
        path="Справочник"
        onCreated={() => {}}
      />
    )
  }
  await renderWithRouter(<Screen />)
  const field = (name: string) => screen.getByRole<HTMLInputElement>('textbox', { name })
  const save = () => fireEvent.click(screen.getByRole('button', { name: 'Сохранить черновик' }))
  await screen.findByRole('textbox', { name: 'Название статьи' })
  fireEvent.change(field('Название статьи'), { target: { value: 'Выдержка' } })
  save()
  await screen.findByText('Нет несохранённых изменений')
  expect(field('Название статьи').value).toBe('Выдержка')
  // Опубликованная статья разошлась с черновиком: её можно опубликовать снова
  expect(
    screen.getByRole('button', { name: 'Опубликовать' }).getAttribute('aria-disabled'),
  ).toBeNull()

  fireEvent.change(field('Уровень'), { target: { value: 'Средний' } })
  save()
  await waitFor(() => expect(sent).toHaveLength(2))
  expect(sent[1]).toMatchObject({
    version: draftVersion(sent[0]?.content),
    content: { title: 'Выдержка', level: 'Средний' },
  })
})
