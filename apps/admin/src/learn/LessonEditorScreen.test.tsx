// @vitest-environment happy-dom
import { DRAFT_CHANGED_CODE, defaultTheme } from '@averra/schema'
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { renderWithRouter } from '../test/render-with-router'
import { LessonEditorScreen } from './LessonEditor'

const siteId = '275e2d57-beea-401f-ba32-10192c3fd5bc'
const base = `/api/sites/${siteId}`
const path = `${base}/learn/courses/photography`
const lessonPath = `${path}/lessons/light`
const revisionId = '8c14a850-081b-4537-9e1c-c4c976bf0308'

vi.mock('../use-site', () => ({ useSiteId: () => siteId, useSitePageTitle: () => undefined }))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const content = (title: string, text: string) => ({
  title,
  blocks: [{ id: 'theory', type: 'theory', props: { text } }],
})
const problem = (status: number, code: string, message: string) =>
  Response.json({ error: { code, message, issues: [] } }, { status })

/** Сервер урока. failing — перечитать урок не удаётся, хотя запись проходит */
async function openLesson() {
  const server = {
    failing: false,
    /** Ответ на чтение урока ждёт этого обещания: медленная связь */
    slow: undefined as Promise<void> | undefined,
    draft: content('Свет', 'Старое правило'),
    draftRevision: 7,
    published: undefined as unknown,
    sent: [] as { revision: number; content: ReturnType<typeof content> }[],
  }
  vi.stubGlobal('fetch', async (input: string | URL, init?: RequestInit) => {
    const { pathname } = new URL(input, window.location.origin)
    if (pathname === base) return Response.json({ access: 'owner', theme: defaultTheme })
    if (pathname === path)
      return Response.json({
        draft: { title: 'Фотография', exerciseSets: ['basic'] },
        published: null,
        units: [
          {
            key: 'unit',
            draft: { title: 'Юнит' },
            draftAccess: 'locked',
            access: 'free',
            lessons: [{ id: 'light', draftPosition: null }],
          },
        ],
      })
    if (pathname === `${lessonPath}/publish`) {
      server.published = JSON.parse(String(init?.body))
      return Response.json({ ok: true })
    }
    if (pathname === lessonPath && init?.method === 'PUT') {
      const sent = JSON.parse(String(init.body))
      server.sent.push(sent)
      if (sent.revision !== server.draftRevision)
        return problem(409, DRAFT_CHANGED_CODE, 'Черновик урока изменили')
      server.draft = sent.content
      server.draftRevision += 1
      return Response.json({ ok: true, draftRevision: server.draftRevision })
    }
    if (pathname === `${lessonPath}/revisions/${revisionId}/restore`) {
      server.draft = content('Свет', 'Правило из истории')
      server.draftRevision += 1
      return Response.json({ ok: true, draftRevision: server.draftRevision })
    }
    if (pathname === lessonPath && !server.failing) {
      await server.slow
      return Response.json({
        id: 'light',
        unitKey: 'unit',
        draft: server.draft,
        draftRevision: server.draftRevision,
        published: null,
        access: 'inherit',
        draftAccess: null,
        effectiveAccess: 'free',
      })
    }
    if (pathname === `${lessonPath}/revisions`)
      return Response.json([
        {
          id: revisionId,
          title: 'Свет',
          version: 1,
          publishedAt: '2026-12-01T10:00:00.000Z',
          author: null,
        },
      ])
    if (pathname === `${path}/revisions/${revisionId}`)
      return Response.json({
        version: 1,
        content: { type: 'lesson', content: content('Свет', 'Правило из истории') },
      })
    return problem(502, 'error', 'Сервер недоступен')
  })
  await renderWithRouter(<LessonEditorScreen slug="photography" id="light" />)
  const title = await screen.findByRole<HTMLInputElement>('textbox', { name: 'Название урока' })
  const outline = within(screen.getByRole('navigation', { name: 'Состав урока' }))
  return { server, title, outline }
}

const saveDraft = () => fireEvent.click(screen.getByRole('button', { name: 'Сохранить черновик' }))
const typeRule = (value: string) =>
  fireEvent.change(screen.getByRole('textbox', { name: /Правило|Текст/ }), { target: { value } })

it('показывает и подтверждает опубликованный доступ юнита при наследовании', async () => {
  const { server } = await openLesson()
  expect(screen.getByText('Как у юнита: открыт')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Опубликовать урок' }))
  await waitFor(() =>
    expect(server.published).toMatchObject({ access: 'inherit', unitAccess: 'free' }),
  )
})

it('после сохранения показывает сохранённый урок, даже если перечитать его не удалось', async () => {
  const { server, title, outline } = await openLesson()
  server.failing = true
  fireEvent.click(outline.getByRole('button', { name: /^Теория/ }))
  typeRule('Новое правило')
  saveDraft()
  await screen.findByText(/Черновик · сохранено/)
  expect(outline.getByRole('button', { name: /Новое правило/ })).toBeTruthy()

  // Следующее сохранение несёт обе правки, а не старый текст поверх новой ревизии
  fireEvent.change(title, { target: { value: 'Свет и тень' } })
  saveDraft()
  await waitFor(() => expect(server.sent).toHaveLength(2))
  expect(server.sent[1]).toEqual({ revision: 8, content: content('Свет и тень', 'Новое правило') })
  await waitFor(() => expect(title.value).toBe('Свет и тень'))
})

it('после возврата версии показывает её, даже если перечитать урок не удалось', async () => {
  const { server, title, outline } = await openLesson()
  fireEvent.click(screen.getByRole('button', { name: 'История' }))
  fireEvent.click(await screen.findByRole('button', { name: /Версия 1|№ ?1|v1/ }))
  const restore = await screen.findByRole('button', { name: 'Вернуть в черновик' })
  server.failing = true
  fireEvent.click(restore)
  const confirm = await screen.findByRole('alertdialog')
  fireEvent.click(within(confirm).getByRole('button', { name: 'Вернуть в черновик' }))
  await screen.findByText('Версия возвращена в черновик.')
  expect(outline.getByRole('button', { name: /Правило из истории/ })).toBeTruthy()

  fireEvent.change(title, { target: { value: 'Свет и тень' } })
  saveDraft()
  await waitFor(() => expect(server.sent).toHaveLength(1))
  expect(server.sent[0]).toEqual({
    revision: 8,
    content: content('Свет и тень', 'Правило из истории'),
  })
})

it('правки остаются на экране, если свежую версию загрузить не удалось', async () => {
  const { server, title } = await openLesson()
  fireEvent.change(title, { target: { value: 'Моя правка' } })
  server.draft = content('Правка коллеги', 'Старое правило')
  server.draftRevision = 8
  saveDraft()
  const fresh = await screen.findByRole('button', { name: 'Загрузить свежую версию' })
  server.failing = true
  fireEvent.click(fresh)
  expect(await screen.findByText(/Не удалось загрузить: Сервер недоступен/)).toBeTruthy()
  expect(title.value).toBe('Моя правка')
  expect(screen.queryByText('Загружена свежая версия черновика.')).toBeNull()

  server.failing = false
  fireEvent.click(screen.getByRole('button', { name: 'Загрузить свежую версию' }))
  await waitFor(() => expect(title.value).toBe('Правка коллеги'))
  expect(await screen.findByText('Загружена свежая версия черновика.')).toBeTruthy()
})

it('пока загружается свежая версия, поля урока не принимают правок', async () => {
  const { server, title } = await openLesson()
  fireEvent.change(title, { target: { value: 'Моя правка' } })
  server.draft = content('Правка коллеги', 'Старое правило')
  server.draftRevision = 8
  saveDraft()
  const fresh = await screen.findByRole('button', { name: 'Загрузить свежую версию' })
  const { promise, resolve } = Promise.withResolvers<void>()
  server.slow = promise
  fresh.focus()
  fireEvent.click(fresh)
  await waitFor(() => expect(title.disabled).toBe(true))
  const fields = screen.getByRole<HTMLFieldSetElement>('group', { name: 'Редактор урока' })
  expect(fields.disabled).toBe(true)
  // Нажатая кнопка остаётся в фокусе, а старые правки поверх загрузки не сохранить
  expect(document.activeElement).toBe(fresh)
  saveDraft()
  expect(server.sent).toHaveLength(1)

  resolve()
  await waitFor(() => expect(title.value).toBe('Правка коллеги'))
  await waitFor(() => expect(document.activeElement).toBe(title))
  expect(title.disabled).toBe(false)
  expect(fields.disabled).toBe(false)
})
