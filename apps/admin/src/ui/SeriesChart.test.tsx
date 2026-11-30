// @vitest-environment happy-dom
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { BarChart, chartEmptyMessage, LineChart } from './SeriesChart'

afterEach(cleanup)

it('столбики показывают точные суммы и возвраты по фокусу, стрелками и при наведении', async () => {
  const user = userEvent.setup()
  render(
    <BarChart
      title="Выручка"
      valueLabel="Рубли"
      points={[
        { label: 'Понедельник', value: 500 },
        { label: 'Вторник', value: -100, detail: 'Один возврат' },
      ]}
    />,
  )
  const toggle = screen.getByRole('button', { name: 'Таблицей' })
  const first = screen.getByRole('button', { name: 'Понедельник. 500' })
  const second = screen.getByRole('button', { name: 'Вторник. -100. Один возврат' })
  await user.tab()
  expect(document.activeElement).toBe(toggle)
  await user.tab()
  expect(document.activeElement).toBe(first)
  expect(screen.getByRole('tooltip').textContent).toContain('500')
  await user.keyboard('{ArrowRight}')
  expect(document.activeElement).toBe(second)
  expect(screen.getByRole('tooltip').textContent).toContain('-100 · Один возврат')
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('tooltip')).toBeNull()
  await user.hover(first)
  expect(screen.getByRole('tooltip').textContent).toContain('Понедельник')
  await user.unhover(first)
  expect(screen.queryByRole('tooltip')).toBeNull()
})

it('переключает линию на таблицу с теми же значениями и отметкой платного юнита', async () => {
  const user = userEvent.setup()
  render(
    <LineChart
      title="Прогресс"
      category="Юнит"
      valueLabel="Дошли"
      points={[
        { label: 'Начало', value: 100 },
        { label: 'Практика', value: 60, marker: 'Первый платный юнит' },
      ]}
      max={100}
      formatValue={(value) => `${value}%`}
    />,
  )
  const toggle = screen.getByRole('button', { name: 'Таблицей' })
  await user.tab()
  await user.keyboard(' ')
  expect(toggle.getAttribute('aria-pressed')).toBe('true')
  const table = screen.getByRole('table', { name: 'Прогресс' })
  expect(within(table).getByRole('rowheader', { name: 'Начало' })).toBeTruthy()
  const row = within(table).getByRole('row', { name: 'Практика 60% Первый платный юнит' })
  expect(within(row).getByRole('cell', { name: '60%' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: /Практика/ })).toBeNull()
  await user.keyboard(' ')
  expect(screen.queryByRole('table')).toBeNull()
  expect(screen.getByRole('button', { name: /Практика/ })).toBeTruthy()
})

it('объясняет пустое состояние, загрузку и ошибку с повтором', async () => {
  const user = userEvent.setup()
  const onRetry = vi.fn()
  const props = { title: 'Выручка', valueLabel: 'Рубли' }
  const { rerender } = render(<BarChart {...props} />)
  expect(screen.getByText(chartEmptyMessage)).toBeTruthy()
  rerender(<BarChart {...props} loading />)
  expect(screen.getByRole('status').textContent).toBe('Загружаем данные…')
  rerender(<BarChart {...props} error="Сервер не ответил" onRetry={onRetry} />)
  expect(screen.getByRole('alert').textContent).toContain('Сервер не ответил')
  await user.click(screen.getByRole('button', { name: 'Повторить' }))
  expect(onRetry).toHaveBeenCalledOnce()
})
