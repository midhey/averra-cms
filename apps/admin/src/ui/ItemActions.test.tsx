// @vitest-environment happy-dom
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useRef, useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AddItemButton } from './AddItemButton'
import { ItemActions } from './ItemActions'
import { moveItem } from './sortable'

afterEach(cleanup)

/** Список с ItemActions у каждого пункта и «Добавить» под ним — как поля блока и меню шапки */
function List({
  initial,
  max = 10,
  confirm = () => true,
  min = 0,
}: {
  initial: string[]
  max?: number
  confirm?: () => boolean
  min?: number
}) {
  const [items, setItems] = useState(initial)
  const add = useRef<HTMLButtonElement>(null)
  return (
    <>
      <ol>
        {items.map((item, index) => (
          <li key={item}>
            {item}
            <ItemActions
              noun="пункт"
              name={item}
              index={index}
              count={items.length}
              onMove={(from, to) => setItems((list) => [...moveItem(list, from, to)])}
              focus={{ fallback: () => add.current }}
              removeUnavailable={items.length > min ? undefined : 'меньше пунктов быть не может'}
              onRemove={() => {
                if (!confirm()) return false
                setItems((list) => list.filter((other) => other !== item))
                return true
              }}
            />
          </li>
        ))}
      </ol>
      <AddItemButton
        ref={add}
        limit={items.length >= max ? `Пунктов не больше ${max}` : undefined}
        onAdd={() => setItems((list) => [...list, `Пункт ${list.length + 1}`])}
      >
        Добавить пункт
      </AddItemButton>
    </>
  )
}

describe('ItemActions', () => {
  it('подписи называют пункт: диктор различает кнопки соседних пунктов', () => {
    render(<List initial={['Цены', 'Отзывы']} />)
    expect(screen.getByRole('button', { name: 'Поднять пункт «Цены»' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Опустить пункт «Отзывы»' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Удалить пункт «Отзывы»' })).toBeTruthy()
  })

  it('у единственного пункта стрелок нет — двигать некуда', () => {
    render(<List initial={['Цены']} />)
    expect(screen.queryByRole('button', { name: /Поднять/ })).toBeNull()
    expect(screen.getByRole('button', { name: 'Удалить пункт «Цены»' })).toBeTruthy()
  })

  it('после удаления фокус — на «Удалить» соседа, у последнего — на «Добавить»', async () => {
    const user = userEvent.setup()
    render(<List initial={['Цены', 'Отзывы']} />)
    await user.click(screen.getByRole('button', { name: 'Удалить пункт «Цены»' }))
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole('button', { name: 'Удалить пункт «Отзывы»' }),
      ),
    )
    await user.click(screen.getByRole('button', { name: 'Удалить пункт «Отзывы»' }))
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Добавить пункт' })),
    )
  })

  it('передумали в подтверждении — пункт на месте, фокус не уходит', async () => {
    const user = userEvent.setup()
    render(<List initial={['Цены', 'Отзывы']} confirm={() => false} />)
    const remove = screen.getByRole('button', { name: 'Удалить пункт «Цены»' })
    await user.click(remove)
    expect(screen.getByText('Цены')).toBeTruthy()
    expect(document.activeElement).toBe(remove)
  })

  it('удалить нельзя — корзина в фокусе с причиной, нажатие не срабатывает', async () => {
    const confirm = vi.fn(() => true)
    const user = userEvent.setup()
    render(<List initial={['Цены']} min={1} confirm={confirm} />)
    const remove = screen.getByRole('button', { name: 'Удалить пункт «Цены»' })
    expect(remove.getAttribute('aria-disabled')).toBe('true')
    expect(remove.getAttribute('title')).toBe('Удалить пункт «Цены» · меньше пунктов быть не может')
    await user.click(remove)
    expect(confirm).not.toHaveBeenCalled()
  })
})

describe('AddItemButton', () => {
  it('на пределе недоступна, пояснение связано с кнопкой; нажатие не добавляет', async () => {
    const user = userEvent.setup()
    render(<List initial={['Цены']} max={2} />)
    const add = screen.getByRole('button', { name: 'Добавить пункт' })
    expect(add.getAttribute('aria-disabled')).toBeNull()
    await user.click(add)
    expect(screen.getByText('Пункт 2')).toBeTruthy()
    expect(add.getAttribute('aria-disabled')).toBe('true')
    const note = document.getElementById(add.getAttribute('aria-describedby') ?? '')
    expect(note?.textContent).toBe('Пунктов не больше 2')
    await user.click(add)
    expect(screen.queryByText('Пункт 3')).toBeNull()
  })
})
