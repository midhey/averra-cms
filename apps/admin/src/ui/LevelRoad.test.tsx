// @vitest-environment happy-dom
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { LevelRoad } from './LevelRoad'
import { LevelTag } from './LevelTag'
import { levelAt } from './notebook'
import { SegmentedProgress } from './SegmentedProgress'

afterEach(cleanup)

const levels = [
  { code: 'A1', title: 'Начальный', description: 'Hello! · Моя семья', meta: '44 урока →' },
  { code: 'A2', title: 'Элементарный', meta: '44 урока →' },
  { code: 'B1', title: 'Средний', meta: '44 урока →', level: 5 as const },
]

describe('LevelTag', () => {
  it('плашка уровня: номер цвета — в data-level, текст — код из курса', () => {
    render(
      <LevelTag level={3} title="Уровень B1 — средний">
        B1
      </LevelTag>,
    )
    const tag = screen.getByText('B1')
    expect(tag.dataset.level).toBe('3')
    expect(tag.dataset.shape).toBe('tag')
    expect(tag.title).toBe('Уровень B1 — средний')
  })

  it('язычок над карточкой', () => {
    render(
      <LevelTag level={6} shape="tab">
        C2
      </LevelTag>,
    )
    expect(screen.getByText('C2').dataset.shape).toBe('tab')
  })

  it('цвет по позиции: после шестого уровня — снова первый', () => {
    expect([0, 1, 5, 6, 13].map(levelAt)).toEqual([1, 2, 6, 1, 2])
  })
})

describe('LevelRoad', () => {
  it('карточки: пройден, текущий, впереди — текстом у диктора; «вы здесь» над текущим', () => {
    render(<LevelRoad label="Уровни курса" items={levels} current={1} />)
    const road = screen.getByRole('list', { name: 'Уровни курса' })
    expect(road.dataset.variant).toBe('cards')
    const items = within(road).getAllByRole('listitem')
    expect(items.map((item) => item.dataset.state)).toEqual(['done', 'current', 'ahead'])
    expect(items[0]?.textContent).toContain(', пройден')
    expect(items[1]?.getAttribute('aria-current')).toBe('step')
    expect(items[1]?.textContent).toContain(', текущий уровень')
    expect(items.map((item) => item.dataset.level)).toEqual(['1', '2', '5'])
    const here = items[1]?.querySelector('[data-part="here"]')
    expect(here?.getAttribute('aria-hidden')).toBe('true')
    expect(here?.textContent).toBe('вы здесь ↓')
    expect(items[0]?.querySelector('[data-part="here"]')).toBeNull()
    expect(items[0]?.querySelector('[data-part="tab"]')?.textContent).toBe('A1')
  })

  it('ссылка уровня — подпись низа карточки', () => {
    render(
      <LevelRoad
        label="Уровни"
        current={0}
        items={[
          {
            code: 'A1',
            title: 'Начальный',
            meta: '44 урока →',
            link: (props) => <a href="/a1" {...props} />,
          },
        ]}
      />,
    )
    expect(screen.getByRole('link', { name: '44 урока →' }).getAttribute('href')).toBe('/a1')
  })

  it('можно начать с высокого уровня, и ранние уровни остаются непройденными', () => {
    render(
      <LevelRoad
        label="Уровни"
        items={levels.map((item) => ({ ...item, completed: false }))}
        current={2}
      />,
    )
    expect(screen.getAllByRole('listitem').map((item) => item.dataset.state)).toEqual([
      'ahead',
      'ahead',
      'current',
    ])
    expect(screen.queryByText('✓ Пройден')).toBeNull()
  })

  it('шкала: только коды, текущий отмечен; без текущего все впереди', () => {
    const { rerender } = render(
      <LevelRoad label="Шкала уровней" variant="scale" items={levels} current={2} />,
    )
    const road = screen.getByRole('list', { name: 'Шкала уровней' })
    expect(road.dataset.variant).toBe('scale')
    expect(road.querySelector('[data-part="card"]')).toBeNull()
    expect(within(road).getAllByRole('listitem')[2]?.getAttribute('aria-current')).toBe('step')
    rerender(<LevelRoad label="Шкала уровней" variant="scale" items={levels} current={-1} />)
    const states = within(road)
      .getAllByRole('listitem')
      .map((item) => item.dataset.state)
    expect(states).toEqual(['ahead', 'ahead', 'ahead'])
  })
})

describe('SegmentedProgress', () => {
  it('шаги урока: подписи только для диктора, состояние каждого отрезка текстом', () => {
    render(
      <SegmentedProgress label="Шаги урока" segments={['Шаг 1', 'Шаг 2', 'Шаг 3']} current={1} />,
    )
    const bar = screen.getByRole('list', { name: 'Шаги урока' })
    expect(bar.hasAttribute('data-labels')).toBe(false)
    const steps = within(bar).getAllByRole('listitem')
    expect(steps.map((step) => step.textContent)).toEqual([
      'Шаг 1, пройден',
      'Шаг 2, текущий',
      'Шаг 3, впереди',
    ])
    expect(steps[1]?.getAttribute('aria-current')).toBe('step')
    expect(steps[0]?.querySelector('[data-part="label"]')?.className).toBe('visually-hidden')
  })

  it('части теста с видимыми подписями; всё пройдено, когда current равен длине', () => {
    render(
      <SegmentedProgress
        label="Части теста"
        segments={['Грамматика', 'Лексика']}
        current={2}
        showLabels
      />,
    )
    const bar = screen.getByRole('list', { name: 'Части теста' })
    expect(bar.hasAttribute('data-labels')).toBe(true)
    const parts = within(bar).getAllByRole('listitem')
    expect(parts.map((part) => part.dataset.state)).toEqual(['done', 'done'])
    expect(parts.some((part) => part.hasAttribute('aria-current'))).toBe(false)
    expect(parts[0]?.querySelector('[data-part="label"]')?.hasAttribute('class')).toBe(false)
  })
})
