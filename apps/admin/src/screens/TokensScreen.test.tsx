// @vitest-environment happy-dom
import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { renderWithRouter } from '../test/render-with-router'
import { TokensScreen } from './TokensScreen'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('дополнительные группы при выпуске выключены и включаются независимо', async () => {
  vi.stubGlobal('fetch', async () => Response.json([]))
  await renderWithRouter(<TokensScreen />)
  const form = within(await screen.findByRole('form', { name: 'Выпустить токен' }))
  const blocks = form.getByRole<HTMLInputElement>('checkbox', { name: 'Черновики своих блоков' })
  const design = form.getByRole<HTMLInputElement>('checkbox', {
    name: 'Черновики темы, шапки и подвала',
  })
  const publish = form.getByRole<HTMLInputElement>('checkbox', { name: 'Публикация страниц' })
  const remove = form.getByRole<HTMLInputElement>('checkbox', {
    name: 'Удаление страниц и картинок',
  })
  expect(blocks.checked).toBe(false)
  expect(design.checked).toBe(false)
  expect(publish.checked).toBe(false)
  expect(remove.checked).toBe(false)
  fireEvent.click(blocks)
  expect(blocks.checked).toBe(true)
  expect(design.checked).toBe(false)
  fireEvent.click(design)
  expect(design.checked).toBe(true)
})
