// @vitest-environment happy-dom
import { useQuery } from '@tanstack/react-query'
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { renderWithRouter } from '../test/render-with-router'
import { learnKey, type ReferenceArticleRow } from './learn-api'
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
