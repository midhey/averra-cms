// @vitest-environment happy-dom
import { planPageRemoval } from '@averra/schema'
import { describe, expect, it } from 'vitest'
import { movesTitle, nestedFate, rebuildNote } from './page-moves'

const move = (from: string, to: string) => ({ from, to, title: from })

it('заголовок списка адресов склоняется, до десяти — словами', () => {
  expect([1, 2, 5, 10, 11, 21, 22].map(movesTitle)).toEqual([
    'Сменится адрес',
    'Сменятся два адреса',
    'Сменятся пять адресов',
    'Сменятся десять адресов',
    'Сменятся 11 адресов',
    'Сменится 21 адрес',
    'Сменятся 22 адреса',
  ])
})

it('о пересборке — только если меняется адрес страницы, которая на сайте', () => {
  const moves = (...live: string[]) =>
    ['vakansii', 'vakansii/plitka'].map((from) => ({
      from,
      to: `o/${from}`,
      published: live.includes(from),
    }))
  expect(rebuildNote('vakansii', moves('vakansii'))).toMatch(/^Страница уже на сайте/)
  expect(rebuildNote('vakansii', moves('vakansii/plitka'))).toMatch(/^Вложенные/)
  expect(rebuildNote('vakansii', moves())).toBeUndefined()
})

describe('что станет с вложенными при удалении раздела', () => {
  const pages = [
    { slug: 'o', title: 'О студии' },
    { slug: 'o/v', title: 'Вакансии' },
    { slug: 'o/v/plitka', title: 'Мастер по плитке' },
  ]
  const fate = (slug: string, list = pages) => {
    const plan = planPageRemoval(list, slug)
    return plan.ok ? nestedFate(slug, plan.moves, list) : plan.message
  }

  it('одна вложенная — названа, с разделом, куда перейдёт', () => {
    expect(fate('o/v')).toBe(
      'Внутри неё есть страница «Мастер по плитке». Она останется и перейдёт в раздел «О студии», адрес станет ',
    )
  })

  it('у страницы верхнего уровня раздела выше нет', () => {
    expect(
      fate('v', [pages[0], { slug: 'v', title: 'В' }, { slug: 'v/p', title: 'П' }] as never),
    ).toBe(
      'Внутри неё есть страница «П». Она останется и станет страницей без раздела, адрес станет ',
    )
  })

  it('несколько — числом, адреса идут списком', () => {
    expect(fate('o')).toBe(
      'Внутри неё 2 страницы. Они останутся и поднимутся на уровень выше, адреса сменятся:',
    )
  })
})
