// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Disclosure, disclosureVariants } from './Disclosure'

afterEach(cleanup)

describe('Disclosure', () => {
  it('настоящие details/summary: работает без скрипта, вид — в data-variant', () => {
    render(
      <Disclosure summary="Все темы" variant="toc">
        <p>Список</p>
      </Disclosure>,
    )
    const details = screen.getByText('Все темы').closest('details')
    expect(details?.querySelector(':scope > summary')?.textContent).toBe('Все темы')
    expect(details?.getAttribute('data-variant')).toBe('toc')
    expect(details?.open).toBe(false)
  })

  it.each(disclosureVariants)('вид %s — проп, а не класс снаружи', (variant) => {
    render(
      <Disclosure summary="Заголовок" variant={variant}>
        Текст
      </Disclosure>,
    )
    const details = screen.getByText('Заголовок').closest('details')
    expect(details?.getAttribute('data-variant')).toBe(variant)
  })

  it('по умолчанию тихая; open и onToggle — как у details', async () => {
    const onToggle = vi.fn()
    const user = userEvent.setup()
    render(
      <Disclosure summary="Проверить ответ" open onToggle={onToggle}>
        Верно: B
      </Disclosure>,
    )
    const details = screen.getByText('Проверить ответ').closest('details') as HTMLDetailsElement
    expect(details.getAttribute('data-variant')).toBe('quiet')
    expect(details.open).toBe(true)
    await user.click(screen.getByText('Проверить ответ'))
    await vi.waitFor(() => expect(onToggle).toHaveBeenCalled())
  })
})
