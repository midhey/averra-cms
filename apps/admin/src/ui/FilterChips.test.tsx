// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { FilterChips } from './FilterChips'

afterEach(cleanup)

type Filter = 'all' | 'due' | 'learned'

function Words() {
  const [value, setValue] = useState<Filter>('all')
  return (
    <FilterChips
      label="Показать слова"
      value={value}
      onChange={setValue}
      options={[
        { value: 'all', label: 'Все', count: 128 },
        { value: 'due', label: 'Пора повторить', count: 12 },
        { value: 'learned', label: 'Выучены' },
      ]}
    />
  )
}

describe('FilterChips', () => {
  it('группа кнопок aria-pressed: выбран ровно один фильтр, счётчик — в подписи', async () => {
    const user = userEvent.setup()
    render(<Words />)
    expect(screen.getByRole('group', { name: 'Показать слова' })).toBeTruthy()
    const all = screen.getByRole('button', { name: /^Все\s*128$/u })
    const due = screen.getByRole('button', { name: /^Пора повторить\s*12$/u })
    expect(all.getAttribute('aria-pressed')).toBe('true')
    expect(due.getAttribute('aria-pressed')).toBe('false')
    await user.click(due)
    expect(due.getAttribute('aria-pressed')).toBe('true')
    expect(all.getAttribute('aria-pressed')).toBe('false')
    expect(screen.getByRole('button', { name: 'Выучены' }).getAttribute('type')).toBe('button')
  })
})
