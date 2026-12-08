// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { HandNote } from './HandNote'
import { Stamp } from './Stamp'

afterEach(cleanup)

describe('Stamp', () => {
  it('по умолчанию — «пройдено», средний, с наклоном; текст штампа читается', () => {
    render(<Stamp>Верно</Stamp>)
    const stamp = screen.getByText('Верно')
    expect(stamp.dataset.tone).toBe('success')
    expect(stamp.dataset.size).toBe('medium')
    expect(stamp.dataset.tilt).toBe('left')
  })

  it('сокращение на штампе: диктор слышит подпись, а не «4/5»', () => {
    const { container } = render(
      <Stamp tone="ink" size="small" tilt="right" label="4 из 5 верно">
        4/5
      </Stamp>,
    )
    const stamp = container.firstElementChild as HTMLElement
    expect(stamp.dataset.tone).toBe('ink')
    expect(stamp.dataset.size).toBe('small')
    expect(screen.getByText('4/5').getAttribute('aria-hidden')).toBe('true')
    expect(screen.getByText('4 из 5 верно').className).toBe('visually-hidden')
  })
})

describe('HandNote', () => {
  it('отдельная строка чернилами пометок, без стрелки и наклона', () => {
    render(<HandNote>выберите тетрадь</HandNote>)
    const note = screen.getByText('выберите тетрадь')
    expect(note.tagName).toBe('P')
    expect(note.dataset.tone).toBe('ink')
    expect(note.querySelector('svg')).toBeNull()
    expect(note.hasAttribute('data-tilt')).toBe(false)
  })

  it.each(['right', 'down', 'up-right'] as const)(
    'стрелка %s — рисунок, скрытый от диктора',
    (arrow) => {
      render(
        <HandNote as="span" arrow={arrow} tone="muted" size="small" tilt="left">
          см. также
        </HandNote>,
      )
      const note = screen.getByText('см. также')
      expect(note.tagName).toBe('SPAN')
      expect(note.dataset.arrow).toBe(arrow)
      const svg = note.querySelector('svg')
      expect(svg?.getAttribute('aria-hidden')).toBe('true')
      expect(svg?.querySelectorAll('path')).toHaveLength(2)
    },
  )
})
