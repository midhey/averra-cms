// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { Sticker } from './Sticker'
import { Tape } from './Tape'

afterEach(cleanup)

describe('Sticker', () => {
  it('по умолчанию — первый оттенок, рукописный шрифт, наклон влево, ровный низ', () => {
    render(<Sticker>Small steps, big opportunities ♡</Sticker>)
    const sticker = screen.getByText('Small steps, big opportunities ♡')
    expect(sticker.dataset.tone).toBe('1')
    expect(sticker.dataset.font).toBe('hand')
    expect(sticker.dataset.tilt).toBe('left')
    expect(sticker.hasAttribute('data-torn')).toBe(false)
  })

  it('оттенок, зубчатый низ, обычный шрифт и элемент aside', () => {
    render(
      <Sticker as="aside" aria-label="Подсказка" tone={4} torn font="body" tilt="none">
        they = они
      </Sticker>,
    )
    const sticker = screen.getByRole('complementary', { name: 'Подсказка' })
    expect(sticker.dataset.tone).toBe('4')
    expect(sticker.dataset.font).toBe('body')
    expect(sticker.hasAttribute('data-torn')).toBe(true)
    expect(sticker.hasAttribute('data-tilt')).toBe(false)
  })
})

describe('Tape', () => {
  it('украшение без текста: скрыто от диктора, по умолчанию — по центру верхнего края', () => {
    const { container } = render(<Tape />)
    const tape = container.firstElementChild as HTMLElement
    expect(tape.getAttribute('aria-hidden')).toBe('true')
    expect(tape.dataset.position).toBe('top')
    expect(tape.textContent).toBe('')
  })

  it.each(['top-left', 'top-right', 'corner-left', 'corner-right'] as const)(
    'положение %s',
    (position) => {
      const { container } = render(<Tape position={position} />)
      expect((container.firstElementChild as HTMLElement).dataset.position).toBe(position)
    },
  )
})
