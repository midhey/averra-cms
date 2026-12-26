// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createRef, useState } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import styles from './Checkbox.module.scss'
import { CHECKBOX_STYLE } from './control-style'
import { Checkbox, counterText, FloatingInput, Select, TextArea, TextInput } from './Field'
import fieldStyles from './Field.module.scss'

afterEach(cleanup)

/** Тексты, на которые ссылается aria-describedby поля */
function descriptionOf(element: HTMLElement) {
  return (element.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .filter(Boolean)
    .map((id) => document.getElementById(id)?.textContent)
}

describe('поля', () => {
  it('подпись связана с полем, подсказка и ошибка — в aria-describedby', () => {
    render(<TextInput label="Почта" hint="На неё придут заявки" error="Неверный адрес" />)
    const input = screen.getByLabelText('Почта')
    expect(input.tagName).toBe('INPUT')
    expect(input.getAttribute('aria-invalid')).toBe('true')
    expect(descriptionOf(input)).toEqual(['На неё придут заявки', 'Неверный адрес'])
  })

  it('свой aria-describedby экрана не теряется, а склеивается с подсказкой и ошибкой', () => {
    render(
      <>
        <p id="outer">Адрес увидят посетители</p>
        <TextInput label="Адрес" aria-describedby="outer" hint="Латиница" error="Занят" />
        <TextArea label="Описание" aria-describedby="outer" />
        <Select label="Роль" aria-describedby="outer" error="Выберите роль">
          <option value="admin">Администратор</option>
        </Select>
        <Checkbox label="Согласие" aria-describedby="outer" hint="Обязательно" />
      </>,
    )
    expect(descriptionOf(screen.getByLabelText('Адрес'))).toEqual([
      'Адрес увидят посетители',
      'Латиница',
      'Занят',
    ])
    expect(descriptionOf(screen.getByLabelText('Описание'))).toEqual(['Адрес увидят посетители'])
    expect(descriptionOf(screen.getByLabelText('Роль'))).toEqual([
      'Адрес увидят посетители',
      'Выберите роль',
    ])
    expect(descriptionOf(screen.getByLabelText('Согласие'))).toEqual([
      'Адрес увидят посетители',
      'Обязательно',
    ])
  })

  it('ошибка флажка: в описании поля, а с announceError — ещё и role="alert"', () => {
    const { rerender } = render(<Checkbox label="Согласие" error="Нужно согласие" />)
    const box = screen.getByRole('checkbox', { name: 'Согласие' })
    expect(box.getAttribute('aria-invalid')).toBe('true')
    expect(descriptionOf(box)).toEqual(['Нужно согласие'])
    expect(screen.queryByRole('alert')).toBeNull()
    rerender(<Checkbox label="Согласие" error="Нужно согласие" announceError />)
    expect(screen.getByRole('alert').textContent).toBe('Нужно согласие')
  })

  it('без ошибки нет aria-invalid и пустого aria-describedby', () => {
    render(<TextInput label="Имя" />)
    const input = screen.getByLabelText('Имя')
    expect(input.hasAttribute('aria-invalid')).toBe(false)
    expect(input.hasAttribute('aria-describedby')).toBe(false)
    expect(input.getAttribute('autocomplete')).toBe('off')
  })

  it('скрытая подпись остаётся доступным именем', () => {
    render(<TextInput label="Найти страницу" hideLabel type="search" />)
    expect(screen.getByRole('searchbox', { name: 'Найти страницу' })).toBeTruthy()
  })

  it('иконка слева — только рисунок: скрыта от диктора, имя поля — подпись', () => {
    const { container } = render(
      <TextInput label="Найти страницу" hideLabel type="search" icon="search" />,
    )
    expect(screen.getByRole('searchbox', { name: 'Найти страницу' })).toBeTruthy()
    const svg = container.querySelector('svg')
    expect(svg?.getAttribute('aria-hidden')).toBe('true')
    expect(svg?.nextElementSibling?.tagName).toBe('INPUT')
  })

  it('приставка видна, но не входит в имя поля', () => {
    render(<TextInput label="Адрес" prefix="/" />)
    expect(screen.getByRole('textbox', { name: 'Адрес' })).toBeTruthy()
    expect(screen.getByText('/').closest('[aria-hidden="true"]')).toBeTruthy()
  })

  it('счётчик символов считает ввод и не обрезает длинный текст', async () => {
    function Title() {
      const [value, setValue] = useState('Ремонт')
      return (
        <TextArea
          label="Заголовок"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          maxChars={10}
          hint="станет h1 страницы"
        />
      )
    }
    const user = userEvent.setup()
    render(<Title />)
    const textarea = screen.getByLabelText('Заголовок')
    expect(descriptionOf(textarea)).toEqual(['станет h1 страницы', '6 из 10 символов'])
    expect(textarea.hasAttribute('maxlength')).toBe(false)
    await user.type(textarea, ' квартир')
    expect((textarea as HTMLTextAreaElement).value).toBe('Ремонт квартир')
    expect(descriptionOf(textarea)).toContain('14 из 10 символов')
    expect(textarea.getAttribute('aria-invalid')).toBe('true')
  })

  it('короткий счётчик показывает только числа, а диктор слышит, что считают', () => {
    render(<TextInput label="Коротко" value="Текст" maxChars={200} shortCounter readOnly />)
    const input = screen.getByRole('textbox', { name: 'Коротко' })
    expect(descriptionOf(input)).toEqual(['5 из 200 символов'])
    expect(screen.getByText('символов').className).toBe('visually-hidden')
  })

  it('«из 21 символа», «из 120 символов»', () => {
    expect(counterText(3, 21)).toBe('3 из 21 символа')
    expect(counterText(3, 11)).toBe('3 из 11 символов')
    expect(counterText(49, 120)).toBe('49 из 120 символов')
  })

  it('выпадающий список подписан и выбирается', async () => {
    const user = userEvent.setup()
    render(
      <Select label="Роль" defaultValue="client">
        <option value="client">Клиент</option>
        <option value="editor">Редактор</option>
      </Select>,
    )
    const select = screen.getByRole('combobox', { name: 'Роль' })
    await user.selectOptions(select, 'editor')
    expect((select as HTMLSelectElement).value).toBe('editor')
  })
})

describe('вид поля — пропсами, а не правилами страницы', () => {
  it('size: large — высокое поле поиска, title — поле-заголовок, по умолчанию ни того ни другого', () => {
    render(
      <>
        <TextInput label="Поиск" size="large" />
        <TextInput label="Название урока" size="title" />
        <TextInput label="Почта" />
      </>,
    )
    const search = screen.getByLabelText('Поиск')
    const title = screen.getByLabelText('Название урока')
    const plain = screen.getByLabelText('Почта')
    expect(search.classList.contains(fieldStyles.inputLarge as string)).toBe(true)
    expect(title.classList.contains(fieldStyles.inputTitle as string)).toBe(true)
    expect(plain.classList.contains(fieldStyles.inputLarge as string)).toBe(false)
    expect(plain.classList.contains(fieldStyles.inputTitle as string)).toBe(false)
    // Числовой атрибут size поля в DOM не попадает: пропс занят видом
    expect(search.hasAttribute('size')).toBe(false)
  })

  it('code — вид поля для кода из письма', () => {
    render(
      <>
        <FloatingInput label="Код из письма" code />
        <FloatingInput label="Почта" />
      </>,
    )
    expect(
      screen.getByLabelText('Код из письма').classList.contains(fieldStyles.code as string),
    ).toBe(true)
    expect(screen.getByLabelText('Почта').classList.contains(fieldStyles.code as string)).toBe(
      false,
    )
  })
})

describe('Checkbox', () => {
  it('variant выбирает класс, по умолчанию — CHECKBOX_STYLE', () => {
    const { rerender } = render(<Checkbox label="Выбор" />)
    const wrapper = () => screen.getByRole('checkbox').parentElement?.parentElement
    expect(wrapper()?.classList.contains(styles[CHECKBOX_STYLE] as string)).toBe(true)
    for (const variant of ['classic', 'soft'] as const) {
      rerender(<Checkbox label="Выбор" variant={variant} />)
      expect(wrapper()?.classList.contains(styles[variant] as string)).toBe(true)
    }
  })

  it('indeterminate задаёт нативный mixed, ref остаётся доступен', async () => {
    const user = userEvent.setup()
    const ref = createRef<HTMLInputElement>()
    const { rerender } = render(<Checkbox ref={ref} label="Все пункты" indeterminate />)
    const input = screen.getByRole('checkbox') as HTMLInputElement
    expect(ref.current).toBe(input)
    expect(input.indeterminate).toBe(true)
    expect(input.hasAttribute('aria-checked')).toBe(false)
    await user.click(screen.getByText('Все пункты'))
    expect(input.indeterminate).toBe(false)
    expect(input.checked).toBe(true)
    rerender(<Checkbox ref={ref} label="Все пункты" indeterminate={false} />)
    expect(input.indeterminate).toBe(false)
  })

  it.each([false, true])('disabled не меняет отметку %s', async (checked) => {
    const user = userEvent.setup()
    render(<Checkbox label="Нет доступа" disabled defaultChecked={checked} />)
    const input = screen.getByRole('checkbox') as HTMLInputElement
    await user.click(screen.getByText('Нет доступа'))
    await user.tab()
    await user.keyboard(' ')
    expect(document.activeElement).not.toBe(input)
    expect(input.checked).toBe(checked)
  })

  it('нажимается по подписи, подсказка и ошибка связаны', async () => {
    const user = userEvent.setup()
    render(<Checkbox label="Согласие" hint="Без него форма не уйдёт" error="Отметьте флажок" />)
    const checkbox = screen.getByRole('checkbox', { name: 'Согласие' })
    await user.click(screen.getByText('Согласие'))
    expect((checkbox as HTMLInputElement).checked).toBe(true)
    expect(checkbox.getAttribute('aria-invalid')).toBe('true')
    expect(descriptionOf(checkbox)).toEqual(['Без него форма не уйдёт', 'Отметьте флажок'])
  })

  it('с клавиатуры — пробелом', async () => {
    const user = userEvent.setup()
    render(<Checkbox label="Флажок" />)
    await user.tab()
    await user.keyboard(' ')
    expect((screen.getByRole('checkbox', { name: 'Флажок' }) as HTMLInputElement).checked).toBe(
      true,
    )
  })
})

describe('показать пароль', () => {
  it('поле пароля — с кнопкой-глазом: показывает и скрывает символы, пароль не теряется', async () => {
    const user = userEvent.setup()
    render(<TextInput label="Пароль" type="password" defaultValue="секрет-1" />)
    const input = screen.getByLabelText('Пароль') as HTMLInputElement
    expect(input.type).toBe('password')

    const show = screen.getByRole('button', { name: 'Показать символы' })
    expect(show.getAttribute('aria-pressed')).toBe('false')
    await user.click(show)
    expect(input.type).toBe('text')
    expect(input.value).toBe('секрет-1')
    const hide = screen.getByRole('button', { name: 'Скрыть символы' })
    expect(hide.getAttribute('aria-pressed')).toBe('true')
    await user.click(hide)
    expect(input.type).toBe('password')
  })

  it('обычному полю кнопки нет', () => {
    render(<TextInput label="Имя" />)
    expect(screen.queryByRole('button')).toBeNull()
  })
})
