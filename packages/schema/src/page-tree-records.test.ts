import { describe, expect, it } from 'vitest'
import {
  type AddressEntry,
  planPageMove,
  planPageRemoval,
  planRecordMoves,
  recordSectionIssue,
} from './page-tree'

// Записи живут в одном пространстве адресов со страницами и переезжают вместе с разделом

const page = (slug: string, title = slug): AddressEntry => ({ slug, title })
const record = (slug: string, title = slug): AddressEntry => ({ slug, title, record: `id-${slug}` })
const entries = [
  page('index'),
  page('o-studii', 'О студии'),
  page('o-studii/uslugi', 'Услуги'),
  record('o-studii/uslugi/remont', 'Ремонт'),
  page('o-studii/uslugi/ceny', 'Цены'),
]

describe('перенос страницы раздела', () => {
  it('записи получают новые адреса вместе со страницами', () => {
    const plan = planPageMove(entries, 'o-studii/uslugi', { parent: null, segment: 'uslugi' })
    expect(plan).toEqual({
      ok: true,
      moves: [
        { from: 'o-studii/uslugi', to: 'uslugi', title: 'Услуги' },
        { from: 'o-studii/uslugi/ceny', to: 'uslugi/ceny', title: 'Цены' },
        {
          from: 'o-studii/uslugi/remont',
          to: 'uslugi/remont',
          title: 'Ремонт',
          record: 'id-o-studii/uslugi/remont',
        },
      ],
    })
  })

  it('подъём после удаления раздела касается и записей', () => {
    const plan = planPageRemoval(entries, 'o-studii')
    expect(plan.ok && plan.moves.map(({ to }) => to)).toEqual([
      'uslugi',
      'uslugi/ceny',
      'uslugi/remont',
    ])
  })

  it('адрес записи занят для страницы, и отказ называет запись', () => {
    const plan = planPageMove([...entries, page('remont', 'Ремонт')], 'remont', {
      parent: 'o-studii/uslugi',
      segment: 'remont',
    })
    expect(plan).toMatchObject({ ok: false, reason: 'taken' })
    expect(!plan.ok && plan.message).toContain('занят записью «Ремонт»')
  })

  it('предел глубины считается и по записям', () => {
    const deep = [page('a'), page('a/b'), page('u', 'Услуги'), record('u/x', 'Ремонт')]
    expect(planPageMove(deep, 'u', { parent: 'a/b', segment: 'u' }).ok).toBe(true)
    const deeper = [...deep, page('a/b/c')]
    const plan = planPageMove(deeper, 'u', { parent: 'a/b/c', segment: 'u' })
    expect(plan).toMatchObject({ ok: false, reason: 'invalid' })
    expect(!plan.ok && plan.message).toContain('Запись «Ремонт»')
  })

  it('запись не раздел и сама как страница не переносится', () => {
    const target = { parent: 'o-studii/uslugi/remont', segment: 'x' }
    expect(planPageMove(entries, 'o-studii/uslugi/ceny', target)).toMatchObject({
      ok: false,
      field: 'parent',
    })
    const own = { parent: null, segment: 'x' }
    expect(planPageMove(entries, 'o-studii/uslugi/remont', own)).toMatchObject({
      reason: 'missing',
    })
    expect(planPageRemoval(entries, 'o-studii/uslugi/remont')).toMatchObject({ reason: 'missing' })
  })
})

describe('новые адреса записей', () => {
  const remont = { id: 'id-o-studii/uslugi/remont', title: 'Ремонт' }

  it('смена своей части и раздела; записи без адреса — без строки «было → станет»', () => {
    expect(
      planRecordMoves(entries, [
        { ...remont, from: 'o-studii/uslugi/remont', to: 'o-studii/remont' },
        { id: 'new', title: 'Новая', from: null, to: 'o-studii/novaya' },
        { id: 'same', title: 'Та же', from: 'x/y', to: 'x/y' },
      ]),
    ).toEqual({
      ok: true,
      moves: [
        {
          from: 'o-studii/uslugi/remont',
          to: 'o-studii/remont',
          title: 'Ремонт',
          record: remont.id,
        },
      ],
    })
  })

  it('занятый адрес — отказ, и для записи без прежнего адреса', () => {
    const to = 'o-studii/uslugi/ceny'
    for (const from of ['o-studii/uslugi/remont', null]) {
      const plan = planRecordMoves(entries, [{ ...remont, from, to }])
      expect(plan).toMatchObject({ ok: false, reason: 'taken', address: to })
      expect(!plan.ok && plan.message).toContain('страницей «Цены»')
    }
    expect(planRecordMoves(entries, [{ ...remont, from: null, to: 'a/b/c/d/e' }])).toMatchObject({
      reason: 'invalid',
    })
  })
})

it('главная, 404 и страница на последнем уровне разделом записей не бывают', () => {
  expect(recordSectionIssue('index')).toContain('Главная')
  expect(recordSectionIssue('404')).toContain('404')
  expect(recordSectionIssue('a/b/c')).toBeUndefined()
  expect(recordSectionIssue('a/b/c/d')).toContain('не поместятся')
})
