// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { CardStack } from './CardStack'
import { FolderCard } from './FolderCard'

afterEach(cleanup)

describe('FolderCard', () => {
  it('одна ссылка на всю папку: подпись действия, стрелка скрыта от диктора', () => {
    render(
      <FolderCard
        label="Словарь"
        value="12"
        note="слов к повтору сегодня"
        action="Открыть словарь"
        href="/vocab"
        tone={2}
        tilt="left"
      />,
    )
    const link = screen.getByRole('link', { name: 'Открыть словарь' })
    expect(link.getAttribute('href')).toBe('/vocab')
    const card = link.closest('article') as HTMLElement
    expect(card.dataset.tone).toBe('2')
    expect(card.dataset.tilt).toBe('left')
    expect(card.querySelector('[data-part="value"]')?.textContent).toBe('12')
    expect(card.querySelector('[data-part="note"]')?.textContent).toBe('слов к повтору сегодня')
    expect(screen.getAllByRole('link')).toHaveLength(1)
  })

  it('ссылка роутера получает подпись; без пометки абзаца нет', () => {
    render(
      <FolderCard
        label="Прогресс"
        value="0 XP"
        action="Мой прогресс"
        link={(props) => <a href="/progress" data-router="" {...props} />}
      />,
    )
    const link = screen.getByRole('link', { name: 'Мой прогресс' })
    expect(link.hasAttribute('data-router')).toBe(true)
    expect(link.closest('article')?.querySelector('[data-part="note"]')).toBeNull()
    expect(link.closest('article')?.getAttribute('data-tone')).toBe('1')
  })
})

describe('CardStack', () => {
  it('два листа под карточкой скрыты от диктора, содержимое — в верхней карточке', () => {
    render(
      <CardStack aria-label="На сегодня" role="group">
        <p>to borrow</p>
      </CardStack>,
    )
    const stack = screen.getByRole('group', { name: 'На сегодня' })
    const sheets = stack.querySelectorAll('[data-sheet]')
    expect(sheets).toHaveLength(2)
    for (const sheet of sheets) expect(sheet.getAttribute('aria-hidden')).toBe('true')
    expect(screen.getByText('to borrow').parentElement?.dataset.part).toBe('card')
  })

  it('один лист под карточкой', () => {
    const { container } = render(<CardStack depth={1}>Карточка</CardStack>)
    expect(container.querySelectorAll('[data-sheet]')).toHaveLength(1)
    expect((container.firstElementChild as HTMLElement).dataset.depth).toBe('1')
  })
})
