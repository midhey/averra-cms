// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { TextLink, textLinkClassName } from './TextLink'

afterEach(cleanup)

describe('TextLink', () => {
  it('обычная и ссылка-действие различаются классом, атрибуты ссылки сохраняются', () => {
    render(
      <>
        <TextLink href="/a">Обычная</TextLink>
        <TextLink href="/b" variant="action" className="extra">
          Все курсы →
        </TextLink>
      </>,
    )
    const plain = screen.getByRole('link', { name: 'Обычная' })
    const action = screen.getByRole('link', { name: 'Все курсы →' })
    expect(plain.getAttribute('href')).toBe('/a')
    expect(plain.className).toBe(textLinkClassName())
    expect(action.className).toContain(textLinkClassName({ variant: 'action' }))
    expect(action.className).toContain('extra')
    expect(textLinkClassName({ variant: 'action' })).not.toBe(textLinkClassName())
  })
})
