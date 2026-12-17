// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { NameForm } from './ProfileScreen'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('«Сохранить имя» после сохранения недоступна, но не disabled: фокус остаётся на ней', async () => {
  const fetch = vi.fn(async (_input: string | URL, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body))
    return Response.json({ user: { id: 'u1', email: 'anna@example.com', name: body.name } })
  })
  vi.stubGlobal('fetch', fetch)
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const view = (name: string) => (
    <QueryClientProvider client={queryClient}>
      <NameForm name={name} />
    </QueryClientProvider>
  )
  const { rerender } = render(view('Анна'))
  const save = screen.getByRole('button', { name: 'Сохранить имя' }) as HTMLButtonElement
  expect(save.disabled).toBe(false)
  expect(save.getAttribute('aria-disabled')).toBe('true')
  // Имя не менялось: отправка формы ничего не делает
  fireEvent.click(save)
  expect(fetch).not.toHaveBeenCalled()

  fireEvent.change(screen.getByRole('textbox', { name: 'Имя' }), {
    target: { value: 'Анна Петрова' },
  })
  expect(save.getAttribute('aria-disabled')).toBeNull()
  save.focus()
  fireEvent.click(save)
  await screen.findByText('Имя сохранено')
  expect(fetch).toHaveBeenCalledOnce()
  // Экран профиля передаёт форме имя из обновлённого кеша — как после ответа API
  rerender(view('Анна Петрова'))
  // Форма получила новое имя из ответа, правок нет — но нажатая кнопка в фокусе
  await waitFor(() => expect(save.getAttribute('aria-disabled')).toBe('true'))
  expect(document.activeElement).toBe(save)
})
