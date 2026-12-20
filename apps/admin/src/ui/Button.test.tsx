// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Button, buttonClassName, IconButton, iconButtonClassName } from './Button'
import { Icon, iconNames } from './Icon'

afterEach(cleanup)

describe('Button', () => {
  it('у каждого вида и размера свой класс; размер по умолчанию — средний', () => {
    const variants = ['primary', 'secondary', 'quiet', 'inverse', 'danger'] as const
    const looks = variants.map((variant) => buttonClassName({ variant }))
    expect(new Set(looks).size).toBe(variants.length)
    expect(buttonClassName({ size: 'medium' })).toBe(buttonClassName())
    expect(buttonClassName({ size: 'large' })).not.toBe(buttonClassName({ size: 'small' }))
    render(
      <Button variant="inverse" size="large">
        Начать
      </Button>,
    )
    expect(screen.getByRole('button', { name: 'Начать' }).className).toBe(
      buttonClassName({ variant: 'inverse', size: 'large' }),
    )
  })

  it('brand, wrap и align — пропсы мастера: странице не нужно перебивать кнопку по тегу', () => {
    expect(buttonClassName({ variant: 'brand' })).not.toBe(
      buttonClassName({ variant: 'secondary' }),
    )
    expect(buttonClassName({ wrap: true })).not.toBe(buttonClassName())
    expect(buttonClassName({ align: 'start' })).not.toBe(buttonClassName())
    expect(buttonClassName({ align: 'center' })).toBe(buttonClassName())
    render(
      <Button wrap align="start">
        Длинный пункт меню
      </Button>,
    )
    const button = screen.getByRole('button', { name: 'Длинный пункт меню' })
    expect(button.className).toBe(buttonClassName({ wrap: true, align: 'start' }))
    // wrap — пропс вида, в DOM атрибутом не уходит
    expect(button.hasAttribute('wrap')).toBe(false)
  })

  it('по умолчанию type="button": случайно форму не отправит', () => {
    render(<Button>Сохранить</Button>)
    expect(screen.getByRole('button', { name: 'Сохранить' })).toHaveProperty('type', 'button')
  })

  it('отправку формы объявляют явно', () => {
    render(<Button type="submit">Войти</Button>)
    expect(screen.getByRole('button', { name: 'Войти' })).toHaveProperty('type', 'submit')
  })

  it('при загрузке остаётся в фокусе, но нажатие не срабатывает', async () => {
    const onClick = vi.fn()
    const user = userEvent.setup()
    render(
      <Button loading onClick={onClick}>
        Сохраняю…
      </Button>,
    )
    const button = screen.getByRole('button', { name: 'Сохраняю…' })
    expect(button.getAttribute('aria-busy')).toBe('true')
    expect(button.getAttribute('aria-disabled')).toBe('true')
    expect(button.hasAttribute('disabled')).toBe(false)
    await user.tab()
    expect(document.activeElement).toBe(button)
    await user.click(button)
    await user.keyboard('{Enter}')
    expect(onClick).not.toHaveBeenCalled()
  })

  it('загрузка не отправляет форму', async () => {
    const onSubmit = vi.fn((event: SubmitEvent) => event.preventDefault())
    const user = userEvent.setup()
    render(
      <form onSubmit={(event) => onSubmit(event.nativeEvent as SubmitEvent)}>
        <Button type="submit" loading>
          Отправить
        </Button>
      </form>,
    )
    await user.click(screen.getByRole('button', { name: 'Отправить' }))
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('без загрузки нажатие доходит; выключенная — нет', async () => {
    const onClick = vi.fn()
    const user = userEvent.setup()
    render(
      <>
        <Button onClick={onClick}>Да</Button>
        <Button onClick={onClick} disabled>
          Нет
        </Button>
      </>,
    )
    await user.click(screen.getByRole('button', { name: 'Да' }))
    const disabled = screen.getByRole('button', { name: 'Нет' })
    expect(disabled.getAttribute('aria-disabled')).toBe('true')
    expect(disabled.getAttribute('title')).toBe('Действие недоступно')
    await user.click(disabled)
    expect(onClick).toHaveBeenCalledTimes(1)
  })

  it('aria-disabled снаружи гасит нажатие сам: фокус остаётся, обработчик не вызывается', async () => {
    const onClick = vi.fn()
    const user = userEvent.setup()
    render(
      <Button aria-disabled onClick={onClick}>
        Отозвать
      </Button>,
    )
    const button = screen.getByRole('button', { name: 'Отозвать' })
    expect(button.hasAttribute('disabled')).toBe(false)
    await user.tab()
    expect(document.activeElement).toBe(button)
    await user.click(button)
    await user.keyboard('{Enter}')
    await user.keyboard(' ')
    expect(onClick).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(button)
  })

  it('недоступная кнопка отправки не отправляет форму — ни кликом, ни Enter из поля', async () => {
    const onSubmit = vi.fn((event: SubmitEvent) => event.preventDefault())
    const user = userEvent.setup()
    render(
      <form onSubmit={(event) => onSubmit(event.nativeEvent as SubmitEvent)}>
        <label>
          Название
          <input name="title" />
        </label>
        <Button type="submit" aria-disabled="true">
          Сохранить
        </Button>
      </form>,
    )
    await user.click(screen.getByRole('button', { name: 'Сохранить' }))
    await user.type(screen.getByRole('textbox', { name: 'Название' }), 'А{Enter}')
    expect(onSubmit).not.toHaveBeenCalled()
  })
})

describe('IconButton', () => {
  it('подпись — доступное имя и подсказка, иконка скрыта от диктора', () => {
    render(<IconButton label="Закрыть" icon="close" />)
    const button = screen.getByRole('button', { name: 'Закрыть' })
    expect(button.getAttribute('title')).toBe('Закрыть')
    expect(button.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true')
  })

  it('главная кнопка-иконка — заливка primary и квадрат выбранного размера', () => {
    render(<IconButton label="Слушать" icon="play" variant="primary" size="large" />)
    const button = screen.getByRole('button', { name: 'Слушать' })
    expect(button.className).toBe(iconButtonClassName({ variant: 'primary', size: 'large' }))
    expect(button.className).toContain(buttonClassName({ variant: 'primary', size: 'large' }))
  })

  it('при загрузке — спиннер вместо иконки, остаётся в фокусе, нажатие не срабатывает', async () => {
    const onClick = vi.fn()
    const user = userEvent.setup()
    render(<IconButton label="Выйти" icon="logout" loading onClick={onClick} />)
    const button = screen.getByRole('button', { name: 'Выйти' })
    expect(button.getAttribute('aria-busy')).toBe('true')
    expect(button.getAttribute('aria-disabled')).toBe('true')
    expect(button.hasAttribute('disabled')).toBe(false)
    expect(button.querySelector('svg')).toBeNull()
    await user.tab()
    await user.keyboard('{Enter}')
    expect(onClick).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(button)
  })

  it('aria-disabled снаружи гасит нажатие и подсказывает, что действие недоступно', async () => {
    const onClick = vi.fn()
    const user = userEvent.setup()
    render(<IconButton label="Удалить пункт" icon="trash" aria-disabled onClick={onClick} />)
    const button = screen.getByRole('button', { name: 'Удалить пункт' })
    expect(button.getAttribute('aria-disabled')).toBe('true')
    expect(button.getAttribute('title')).toBe('Удалить пункт · действие недоступно')
    await user.click(button)
    expect(onClick).not.toHaveBeenCalled()
  })

  it('доступная кнопка-иконка нажимается', async () => {
    const onClick = vi.fn()
    const user = userEvent.setup()
    render(<IconButton label="Закрыть" icon="close" onClick={onClick} />)
    await user.click(screen.getByRole('button', { name: 'Закрыть' }))
    expect(onClick).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: 'Закрыть' }).hasAttribute('aria-disabled')).toBe(
      false,
    )
  })

  it('компактный круг — размер и форма пропсами мастера', () => {
    render(
      <IconButton
        label="Озвучить слово"
        icon="play"
        variant="secondary"
        size="compact"
        shape="round"
      />,
    )
    const button = screen.getByRole('button', { name: 'Озвучить слово' })
    const look = iconButtonClassName({ variant: 'secondary', size: 'compact', shape: 'round' })
    expect(button.className).toBe(look)
    expect(look).toContain(buttonClassName({ variant: 'secondary', size: 'compact' }))
    // Круг — отдельный класс: квадратная того же размера отличается только им
    const square = iconButtonClassName({ variant: 'secondary', size: 'compact' })
    expect(look.startsWith(square)).toBe(true)
    expect(look).not.toBe(square)
  })

  it('без подписи не компилируется', () => {
    // @ts-expect-error label обязателен: кнопки-иконки без имени не бывает
    const element = <IconButton icon="close" />
    expect(element).toBeTruthy()
  })
})

describe('Icon', () => {
  it.each(iconNames)('%s — обводка currentColor, без своих цветов, скрыта от диктора', (name) => {
    const { container } = render(<Icon name={name} />)
    const svg = container.querySelector('svg')
    expect(svg?.getAttribute('aria-hidden')).toBe('true')
    expect(svg?.getAttribute('focusable')).toBe('false')
    expect(svg?.getAttribute('fill')).toBe('none')
    expect(svg?.getAttribute('stroke')).toBe('currentColor')
    for (const element of svg?.querySelectorAll('*') ?? []) {
      expect(element.getAttribute('fill') ?? 'none').toBe('none')
      expect(element.getAttribute('stroke') ?? 'currentColor').toBe('currentColor')
    }
  })
})
