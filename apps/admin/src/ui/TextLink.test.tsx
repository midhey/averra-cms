// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TextLink, TextLinkButton, textLinkClassName } from './TextLink'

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

describe('TextLinkButton', () => {
  it('aria-disabled: остаётся в фокусе, нажатие не срабатывает', async () => {
    const onClick = vi.fn()
    const user = userEvent.setup()
    render(
      <TextLinkButton aria-disabled onClick={onClick}>
        Отправить код ещё раз
      </TextLinkButton>,
    )
    const button = screen.getByRole('button', { name: 'Отправить код ещё раз' })
    expect(button.hasAttribute('disabled')).toBe(false)
    expect(button.getAttribute('aria-disabled')).toBe('true')
    await user.tab()
    expect(document.activeElement).toBe(button)
    await user.click(button)
    await user.keyboard('{Enter}')
    expect(onClick).not.toHaveBeenCalled()
  })

  it('при загрузке — aria-busy и спиннер, нажатие не срабатывает', async () => {
    const onClick = vi.fn()
    const user = userEvent.setup()
    render(
      <TextLinkButton loading onClick={onClick}>
        Изменить почту
      </TextLinkButton>,
    )
    const button = screen.getByRole('button', { name: 'Изменить почту' })
    expect(button.getAttribute('aria-busy')).toBe('true')
    expect(button.getAttribute('aria-disabled')).toBe('true')
    expect(button.querySelector('[aria-hidden="true"]')).not.toBeNull()
    await user.click(button)
    expect(onClick).not.toHaveBeenCalled()
  })

  it('aria-busy экрана сохраняется: форма занята, а ссылка-кнопка не своя загрузка', () => {
    render(
      <TextLinkButton aria-disabled aria-busy>
        Отправить код ещё раз
      </TextLinkButton>,
    )
    const button = screen.getByRole('button', { name: 'Отправить код ещё раз' })
    expect(button.getAttribute('aria-busy')).toBe('true')
    expect(button.querySelector('[aria-hidden="true"]')).toBeNull()
  })

  it('доступная нажимается и по умолчанию не отправляет форму', async () => {
    const onClick = vi.fn()
    const user = userEvent.setup()
    render(<TextLinkButton onClick={onClick}>Изменить почту</TextLinkButton>)
    const button = screen.getByRole('button', { name: 'Изменить почту' })
    expect(button).toHaveProperty('type', 'button')
    expect(button.hasAttribute('aria-disabled')).toBe(false)
    await user.click(button)
    expect(onClick).toHaveBeenCalledTimes(1)
  })
})
