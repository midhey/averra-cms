// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { type ComponentProps, useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LongTextField } from './LongTextField'

afterEach(cleanup)

function Example({
  initial,
  ...props
}: { initial: string } & Omit<
  ComponentProps<typeof LongTextField>,
  'label' | 'value' | 'onChange'
>) {
  const [value, setValue] = useState(initial)
  return <LongTextField label="Текст" {...props} value={value} onChange={setValue} />
}

describe('Длинный текст', () => {
  it.each([true, false])('меняет высоту по содержимому при expandable=%s', (expandable) => {
    render(<Example initial="Короткий текст" expandable={expandable} />)
    const area = screen.getByLabelText<HTMLTextAreaElement>('Текст')
    // В happy-dom нет раскладки. Браузер считает переносы и возвращает высоту через scrollHeight
    Object.defineProperty(area, 'scrollHeight', {
      get: () => area.value.split('\n').length * 20 + 22,
    })
    fireEvent.change(area, { target: { value: 'Строка\n'.repeat(10) } })
    expect(area.style.blockSize).toBe('242px')
    fireEvent.change(area, { target: { value: 'Снова короткий текст' } })
    expect(area.style.blockSize).toBe('42px')
    expect(Boolean(screen.queryByRole('button', { name: 'Развернуть Текст' }))).toBe(expandable)
  })

  it('разворачивает по клавиатуре, сохраняет значение и возвращает фокус по «Готово» и Esc', async () => {
    const user = userEvent.setup()
    render(<Example initial="Текст черновика" />)
    const opener = screen.getByRole('button', { name: 'Развернуть Текст' })
    await user.tab()
    expect(document.activeElement).toBe(opener)
    await user.keyboard('{Enter}')
    const dialog = screen.getByRole<HTMLDialogElement>('dialog', {
      name: 'Редактирование текста',
    })
    const editor = within(dialog).getByLabelText<HTMLTextAreaElement>('Текст')
    expect(document.activeElement).toBe(editor)
    expect(editor.value).toBe('Текст черновика')
    fireEvent.change(editor, { target: { value: 'Новый черновик' } })
    await user.click(within(dialog).getByRole('button', { name: 'Готово' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByLabelText<HTMLTextAreaElement>('Текст').value).toBe('Новый черновик')
    expect(document.activeElement).toBe(opener)

    await user.keyboard(' ')
    const reopened = screen.getByRole<HTMLDialogElement>('dialog')
    const field = within(reopened).getByLabelText<HTMLTextAreaElement>('Текст')
    fireEvent.change(field, { target: { value: 'Правка перед Esc' } })
    // Нативный Esc закрывает окно и вызывает close. В happy-dom моделируем это напрямую
    reopened.close()
    await waitFor(() => expect(reopened.isConnected).toBe(false))
    expect(screen.getByLabelText<HTMLTextAreaElement>('Текст').value).toBe('Правка перед Esc')
    expect(document.activeElement).toBe(opener)
  })

  it('форматирует текущую строку и выделение, оставляя фокус и текст в поле', async () => {
    const user = userEvent.setup()
    render(<Example initial={'Условия\n\nПервый\nВторой\nПосле списка'} format="text-body" />)
    const area = screen.getByLabelText<HTMLTextAreaElement>('Текст')
    area.setSelectionRange(2, 2)
    await user.click(screen.getByRole('button', { name: 'Заголовок' }))
    expect(area.value).toBe('## Условия\n\nПервый\nВторой\nПосле списка')
    expect(area.selectionStart).toBe(5)
    expect(document.activeElement).toBe(area)

    const from = area.value.indexOf('Первый')
    area.setSelectionRange(from, area.value.indexOf('После списка'))
    await user.click(screen.getByRole('button', { name: 'Список' }))
    expect(area.value).toBe('## Условия\n\n- Первый\n- Второй\nПосле списка')
    await user.click(screen.getByRole('button', { name: 'Список' }))
    expect(area.value).toBe('## Условия\n\n- Первый\n- Второй\nПосле списка')
    expect(document.activeElement).toBe(area)
  })

  it('переносит подсказку, счётчик и ошибку в окно', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(
      <LongTextField
        label="Текст"
        value="Теория"
        maxChars={5}
        hint="Абзацы разделяются пустой строкой."
        error="Исправьте текст"
        onChange={onChange}
      />,
    )
    await user.click(screen.getByRole('button', { name: 'Развернуть Текст' }))
    const dialog = within(screen.getByRole('dialog'))
    const area = dialog.getByLabelText('Текст')
    const descriptions = area.getAttribute('aria-describedby')?.split(' ') ?? []
    expect(descriptions.map((id) => document.getElementById(id)?.textContent)).toEqual([
      'Абзацы разделяются пустой строкой.',
      '6 из 5 символов',
      'Исправьте текст',
    ])
    expect(area.getAttribute('aria-invalid')).toBe('true')
    expect(dialog.queryByRole('button', { name: 'Список' })).toBeNull()
  })
})
