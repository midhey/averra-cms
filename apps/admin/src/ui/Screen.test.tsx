// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PageHeader } from './PageHeader'
import { Screen } from './Screen'
import styles from './Screen.module.scss'

const column = (
  <Screen layout="column">
    <PageHeader title="Настройки" />
  </Screen>
)
const wide = (
  <Screen layout="wide">
    <PageHeader title="Статистика" />
  </Screen>
)
const toggle = () => screen.getByRole('button', { name: 'Во всю ширину' })
const main = () => screen.getByRole('main')

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  localStorage.clear()
})

describe('ширина экрана', () => {
  it('меняет ширину с клавиатуры и восстанавливает выбор при открытии колонки', async () => {
    const user = userEvent.setup()
    const { unmount } = render(column)
    expect(main().className.split(' ')).toContain(styles.column)
    expect(main().className.split(' ')).not.toContain(styles.fullWidth)
    expect(toggle().getAttribute('aria-pressed')).toBe('false')
    const collapsedIcon = toggle().querySelector('svg')?.innerHTML

    await user.tab()
    expect(document.activeElement).toBe(toggle())
    await user.keyboard(' ')
    expect(toggle().getAttribute('aria-pressed')).toBe('true')
    expect(toggle().querySelector('svg')?.innerHTML).not.toBe(collapsedIcon)
    expect(main().className.split(' ')).toContain(styles.fullWidth)

    unmount()
    const { rerender } = render(wide)
    expect(main().className).toBe(styles.screen)
    expect(screen.queryByRole('button', { name: 'Во всю ширину' })).toBeNull()

    rerender(column)
    expect(toggle().getAttribute('aria-pressed')).toBe('true')
    await user.tab()
    await user.keyboard('{Enter}')
    expect(toggle().getAttribute('aria-pressed')).toBe('false')
    expect(main().className.split(' ')).not.toContain(styles.fullWidth)
    expect(localStorage.getItem('averra-admin-full-width')).toBe('false')
  })

  it('применяет выбор на время работы, пока хранилище закрыто', async () => {
    const denyStorage = () => {
      throw new Error('Хранилище недоступно')
    }
    const read = vi.spyOn(localStorage, 'getItem').mockImplementation(denyStorage)
    const write = vi.spyOn(localStorage, 'setItem').mockImplementation(denyStorage)
    const user = userEvent.setup()
    const { unmount } = render(column)

    expect(toggle().getAttribute('aria-pressed')).toBe('false')
    await user.click(toggle())
    expect(toggle().getAttribute('aria-pressed')).toBe('true')

    unmount()
    render(column)
    expect(toggle().getAttribute('aria-pressed')).toBe('true')

    read.mockRestore()
    write.mockRestore()
    await user.click(toggle())
    expect(toggle().getAttribute('aria-pressed')).toBe('false')
  })
})
