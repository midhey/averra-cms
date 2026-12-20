// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { ChoiceOption } from './ChoiceOption'

afterEach(cleanup)

describe('ChoiceOption', () => {
  it('вариант и итог — атрибуты разметки миксина choice-option, радио внутри подписи', () => {
    render(
      <>
        <ChoiceOption>
          <input type="radio" name="q" /> <span data-part="option-text">Первый</span>
        </ChoiceOption>
        <ChoiceOption appearance="card" result="incorrect">
          <input type="radio" name="q" defaultChecked /> <span>Второй</span>
        </ChoiceOption>
      </>,
    )
    const [first, second] = screen.getAllByRole('radio')
    const pill = first?.closest('label')
    const card = second?.closest('label')
    expect(pill?.dataset.part).toBe('option')
    expect(pill?.dataset.appearance).toBe('pill')
    expect(pill?.dataset.result).toBeUndefined()
    expect(card?.dataset.appearance).toBe('card')
    expect(card?.dataset.result).toBe('incorrect')
    expect(screen.getByRole('radio', { name: 'Первый' })).toBe(first)
  })
})
