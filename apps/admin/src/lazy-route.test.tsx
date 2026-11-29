// @vitest-environment happy-dom
import { act, render, screen } from '@testing-library/react'
import { StrictMode, Suspense } from 'react'
import { expect, it, vi } from 'vitest'
import { lazyRouteComponent } from './lazy-route'

it('ждёт экран в Suspense без условного React.use и сохраняет preload', async () => {
  const Loaded = ({ label }: { label: string }) => <h1>{label}</h1>
  const module = Promise.withResolvers<{ Loaded: typeof Loaded }>()
  const importer = vi.fn(() => module.promise)
  const Route = lazyRouteComponent(importer, 'Loaded')
  const error = vi.spyOn(console, 'error')
  try {
    render(
      <StrictMode>
        <Suspense fallback="Загрузка">
          <Route label="Курсы" />
        </Suspense>
      </StrictMode>,
    )
    expect(screen.getByText('Загрузка')).toBeTruthy()
    const preloaded = Route.preload?.()
    await act(async () => {
      module.resolve({ Loaded })
      await preloaded
    })
    expect(screen.getByRole('heading', { name: 'Курсы' })).toBeTruthy()
    expect(importer).toHaveBeenCalledTimes(1)
    expect(error.mock.calls.flat().join(' ')).not.toContain('This library called use() to suspend')
  } finally {
    error.mockRestore()
  }
})
