// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { type QueryLike, QueryState } from './QueryState'

afterEach(cleanup)

const query = <T,>(patch: Partial<QueryLike<T>>): QueryLike<T> => ({
  data: undefined,
  error: null,
  isPending: true,
  isFetching: false,
  refetch: () => undefined,
  ...patch,
})

function List({ state }: { state: QueryLike<string[]> }) {
  return (
    <QueryState
      query={state}
      loading="Загружаем ссылки"
      errorTitle="Не удалось загрузить ссылки"
      isEmpty={(items) => items.length === 0}
      empty={<p>Ссылок нет.</p>}
    >
      {(items) => (
        <ul>
          {items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      )}
    </QueryState>
  )
}

describe('QueryState', () => {
  it('загрузка — скелетон с role="status" и подписью для диктора', () => {
    render(<List state={query({})} />)
    const status = screen.getByRole('status')
    expect(status.getAttribute('aria-busy')).toBe('true')
    expect(status.textContent).toContain('Загружаем ссылки')
  })

  it('ошибка — role="alert" с текстом API и «Повторить», которая перезапрашивает', async () => {
    const refetch = vi.fn()
    const user = userEvent.setup()
    render(
      <List state={query({ isPending: false, error: new Error('API не отвечает'), refetch })} />,
    )
    const alert = screen.getByRole('alert')
    expect(alert.textContent).toContain('Не удалось загрузить ссылки')
    expect(alert.textContent).toContain('API не отвечает')
    await user.click(screen.getByRole('button', { name: 'Повторить' }))
    expect(refetch).toHaveBeenCalledTimes(1)
  })

  it('повтор идёт — «Повторить» занята и второй запрос не уходит', async () => {
    const refetch = vi.fn()
    const user = userEvent.setup()
    render(
      <List
        state={query({ isPending: false, isFetching: true, error: new Error('Сбой'), refetch })}
      />,
    )
    const retry = screen.getByRole('button', { name: 'Повторить' })
    expect(retry.getAttribute('aria-busy')).toBe('true')
    await user.click(retry)
    expect(refetch).not.toHaveBeenCalled()
  })

  it('пусто — то, что передал экран; есть данные — содержимое', () => {
    const { rerender } = render(<List state={query({ isPending: false, data: [] })} />)
    expect(screen.getByText('Ссылок нет.')).toBeTruthy()
    expect(screen.queryByRole('status')).toBeNull()
    rerender(<List state={query({ isPending: false, data: ['Для клиента'] })} />)
    expect(screen.getByRole('listitem').textContent).toBe('Для клиента')
  })

  it('данные уже есть, а повтор упал — показываем данные, а не ошибку', () => {
    render(<List state={query({ isPending: false, data: ['Старое'], error: new Error('Сбой') })} />)
    expect(screen.getByText('Старое')).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
  })
})
