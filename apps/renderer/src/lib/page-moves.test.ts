import { describe, expect, it } from 'vitest'
import { movedPagePath } from './page-moves'

const moves = [
  { from: 'ceny', to: 'uslugi/ceny' },
  { from: 'uslugi/remont', to: 'remont' },
  { from: 'o-nas', to: 'index' },
]

describe('прежние адреса перенесённых страниц в dev-рендерере', () => {
  it('путь с чертой и без неё ведёт на нынешний адрес', () => {
    for (const path of ['/ceny', '/ceny/']) expect(movedPagePath(moves, path)).toBe('/uslugi/ceny/')
    expect(movedPagePath(moves, '/uslugi/remont/')).toBe('/remont/')
    expect(movedPagePath(moves, '/o-nas/')).toBe('/')
  })

  it('незнакомый и непохожий на страницу путь — без редиректа', () => {
    for (const path of ['/', '/uslugi/', '/uslugi/ceny/', '/og/ceny.png', '/%D1%86/']) {
      expect(movedPagePath(moves, path)).toBeUndefined()
    }
  })
})
