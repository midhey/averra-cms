// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { PaperSheet } from './PaperSheet'
import { Tape } from './Tape'

afterEach(cleanup)

describe('PaperSheet', () => {
  it('по умолчанию — линованный лист без поля и наклона, содержимое в теле', () => {
    const { container } = render(<PaperSheet>I am a student.</PaperSheet>)
    const sheet = container.firstElementChild as HTMLElement
    expect(sheet.dataset.rule).toBe('lined')
    expect(sheet.hasAttribute('data-margin')).toBe(false)
    expect(sheet.hasAttribute('data-tilt')).toBe(false)
    expect(sheet.querySelector('header')).toBeNull()
    expect(sheet.querySelector(':scope > div')?.textContent).toBe('I am a student.')
  })

  it('шапка с припиской, клетка, наклон, скотч и элемент section с названием', () => {
    render(
      <PaperSheet
        as="section"
        aria-label="Пример урока"
        rule="grid"
        tilt="left"
        title="Попробуйте · урок 1"
        titleAside={<span>A1</span>}
      >
        <Tape position="top-right" />
        Текст
      </PaperSheet>,
    )
    const sheet = screen.getByRole('region', { name: 'Пример урока' })
    expect(sheet.dataset.rule).toBe('grid')
    expect(sheet.dataset.tilt).toBe('left')
    expect(sheet.querySelector('header')?.textContent).toBe('Попробуйте · урок 1A1')
    const tape = sheet.querySelector('[data-position]')
    expect(tape?.getAttribute('aria-hidden')).toBe('true')
    expect(tape?.getAttribute('data-position')).toBe('top-right')
  })

  it('нумерация строк включает поле: номера — у пунктов списка внутри листа', () => {
    render(
      <PaperSheet numbered>
        <ol aria-label="Упражнение">
          <li>This is my brother.</li>
          <li>I am twelve.</li>
        </ol>
      </PaperSheet>,
    )
    const sheet = screen.getByRole('list', { name: 'Упражнение' }).closest('[data-rule]')
    expect(sheet?.hasAttribute('data-numbered')).toBe(true)
    expect(sheet?.hasAttribute('data-margin')).toBe(true)
    expect(screen.getAllByRole('listitem')).toHaveLength(2)
  })
})
