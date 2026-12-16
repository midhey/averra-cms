// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { BurgerMenu } from './BurgerMenu'
import { LogoText } from './LogoText'

afterEach(cleanup)

function Menu({ insideCourses = false }: { insideCourses?: boolean }) {
  return (
    <BurgerMenu
      logo={<LogoText text="ValLex English" highlight="Lex" href="/" size="small" />}
      label="Разделы кабинета"
      items={[
        { label: 'Главная', href: '#home', current: !insideCourses },
        {
          label: 'Курсы',
          current: insideCourses ? 'location' : undefined,
          link: (props) => <a href="#courses" data-router="" {...props} />,
        },
      ]}
      actions={<a href="#login">Войти в кабинет</a>}
    />
  )
}

describe('BurgerMenu', () => {
  it('одна строка: логотип и кнопка «Меню» на <details>, меню закрыто', () => {
    render(<Menu />)
    const summary = screen.getByText('Меню')
    expect(summary.tagName).toBe('SUMMARY')
    const details = summary.closest('details') as HTMLDetailsElement
    expect(details.open).toBe(false)
    const icon = summary.querySelector('[data-part="burger-icon"]')
    expect(icon?.getAttribute('aria-hidden')).toBe('true')
    expect(screen.getByRole('link', { name: 'ValLex English' }).closest('details')).toBeNull()
  })

  it('текущий раздел отмечен aria-current и пометкой; кнопки — внизу меню', () => {
    const { container } = render(<Menu />)
    const nav = container.querySelector('nav[aria-label="Разделы кабинета"]') as HTMLElement
    const home = nav.querySelector('a[aria-current="page"]')
    expect(home?.textContent).toBe('Главнаявы здесь')
    expect(home?.querySelector('[data-part="here"]')?.textContent).toBe('вы здесь')
    const courses = nav.querySelector('a[data-router]')
    expect(courses?.textContent).toBe('Курсы')
    expect(courses?.hasAttribute('aria-current')).toBe(false)
    expect(nav.querySelector('[data-part="actions"]')?.textContent).toBe('Войти в кабинет')
  })

  it('выбор пункта и Esc закрывают меню, Esc возвращает фокус на кнопку', async () => {
    const user = userEvent.setup()
    render(<Menu />)
    const summary = screen.getByText('Меню')
    const details = summary.closest('details') as HTMLDetailsElement
    details.open = true
    await user.click(screen.getByRole('link', { name: 'Курсы' }))
    expect(details.open).toBe(false)
    details.open = true
    fireEvent.keyDown(details, { key: 'Escape' })
    expect(details.open).toBe(false)
    expect(document.activeElement).toBe(summary)
  })

  it('выбор пункта переводит фокус на кнопку меню, а не на скрытую ссылку', async () => {
    const user = userEvent.setup()
    render(<Menu />)
    const summary = screen.getByText('Меню')
    const details = summary.closest('details') as HTMLDetailsElement
    details.open = true
    await user.click(screen.getByRole('link', { name: 'Курсы' }))
    expect(document.activeElement).toBe(summary)
  })

  it('Esc закрывает меню и при фокусе вне его; фокус остаётся на месте', () => {
    render(
      <>
        <Menu />
        <button type="button">На странице</button>
      </>,
    )
    const details = screen.getByText('Меню').closest('details') as HTMLDetailsElement
    const outside = screen.getByRole('button', { name: 'На странице' })
    details.open = true
    outside.focus()
    fireEvent.keyDown(outside, { key: 'Escape' })
    expect(details.open).toBe(false)
    expect(document.activeElement).toBe(outside)
  })

  it('фокус ушёл из меню наружу — меню закрывается', () => {
    render(
      <>
        <Menu />
        <button type="button">На странице</button>
      </>,
    )
    const details = screen.getByText('Меню').closest('details') as HTMLDetailsElement
    const outside = screen.getByRole('button', { name: 'На странице' })
    details.open = true
    fireEvent.focusOut(screen.getByRole('link', { name: 'Курсы' }), { relatedTarget: outside })
    expect(details.open).toBe(false)
  })

  it('внутри раздела помечает его как текущее место', () => {
    const { container } = render(<Menu insideCourses />)
    const courses = container.querySelector('a[data-router]')
    expect(courses?.getAttribute('aria-current')).toBe('location')
    expect(courses?.querySelector('[data-part="here"]')?.textContent).toBe('вы здесь')
  })
})

describe('LogoText', () => {
  it('название текстом, выделенная часть — <em>, росчерк скрыт от диктора', () => {
    const { container } = render(<LogoText text="ValLex English" highlight="Lex" />)
    const logo = container.firstElementChild as HTMLElement
    expect(logo.tagName).toBe('SPAN')
    expect(logo.textContent).toBe('ValLex English')
    expect(logo.querySelector('em')?.textContent).toBe('Lex')
    expect(logo.querySelector('[data-part="flourish"]')?.getAttribute('aria-hidden')).toBe('true')
    expect(logo.querySelector('[data-part="pencil"]')).toBeNull()
    expect(logo.dataset.size).toBe('medium')
    expect(logo.dataset.tone).toBe('default')
  })

  it('выделения нет в тексте — название целиком без <em>', () => {
    const { container } = render(<LogoText text="Averra" highlight="Lex" />)
    expect(container.querySelector('em')).toBeNull()
    expect(container.textContent).toBe('Averra')
  })

  it('ссылка на главную: обычная <a> или Link роутера с тем же видом', () => {
    const { rerender } = render(
      <LogoText text="ValLex English" highlight="Lex" href="/" size="small" pencil />,
    )
    const link = screen.getByRole('link', { name: 'ValLex English' })
    expect(link.getAttribute('href')).toBe('/')
    expect(link.dataset.size).toBe('small')
    expect(link.querySelector('[data-part="pencil"]')?.getAttribute('aria-hidden')).toBe('true')
    rerender(
      <LogoText
        text="ValLex English"
        tone="inverse"
        link={(props) => <a href="/learn" data-router="" {...props} />}
      />,
    )
    const routed = screen.getByRole('link', { name: 'ValLex English' })
    expect(routed.hasAttribute('data-router')).toBe(true)
    expect(routed.dataset.tone).toBe('inverse')
  })
})
