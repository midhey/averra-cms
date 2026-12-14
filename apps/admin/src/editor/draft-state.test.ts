import { describe, expect, it } from 'vitest'
import { draftState, keepEditedDuringSave, type ServerPage, stableJson } from './draft-state'

const draft = {
  blocks: [{ id: 'hero', type: 'hero', props: { title: 'Ремонт', variant: 'left' } }],
}

const page = (overrides: Partial<ServerPage> = {}): ServerPage => ({
  title: 'Главная',
  draft,
  publishedTitle: 'Главная',
  published: draft,
  publishedAt: '2026-10-12T10:30:00.000Z',
  ...overrides,
})

describe('stableJson', () => {
  it('другой порядок ключей — та же строка', () => {
    expect(stableJson({ b: 1, a: { d: [1, { y: 2, x: 1 }], c: null } })).toBe(
      stableJson({ a: { c: null, d: [1, { x: 1, y: 2 }] }, b: 1 }),
    )
  })

  it('порядок в массиве важен', () => {
    expect(stableJson([1, 2])).not.toBe(stableJson([2, 1]))
  })
})

describe('keepEditedDuringSave', () => {
  it('ничего не печатали во время запроса — форма берёт ответ API', () => {
    const sent = { url: 'https://site.ru/', name: 'Сайт' }
    expect(
      keepEditedDuringSave(sent, { ...sent }, { url: 'https://site.ru', name: 'Сайт' }),
    ).toEqual({ url: 'https://site.ru', name: 'Сайт' })
  })

  it('поле, набранное во время запроса, остаётся, остальные берут сохранённое', () => {
    const sent = { colors: { text: '#111111', accent: '#AAAAAA' }, radius: 'md', css: 'a' }
    const current = { colors: { text: '#111111', accent: '#AAAAAB' }, radius: 'md', css: 'ab' }
    const saved = { colors: { text: '#111111', accent: '#aaaaaa' }, radius: 'lg', css: 'a' }
    expect(keepEditedDuringSave(sent, current, saved)).toEqual({
      colors: { text: '#111111', accent: '#AAAAAB' },
      radius: 'lg',
      css: 'ab',
    })
  })

  it('правка в списке оставляет список целиком, новое поле — тоже', () => {
    const sent: Record<string, unknown> = { items: ['a', 'b'], title: 'x' }
    const current: Record<string, unknown> = { items: ['a', 'bc'], title: 'x', note: 'новое' }
    const saved: Record<string, unknown> = { items: ['A', 'B'], title: 'X' }
    expect(keepEditedDuringSave(sent, current, saved)).toEqual({
      items: ['a', 'bc'],
      title: 'X',
      note: 'новое',
    })
  })

  it('поле, убранное во время запроса, не возвращается', () => {
    const sent: Record<string, unknown> = { logo: 'id', title: 'x' }
    const current: Record<string, unknown> = { title: 'x' }
    expect(keepEditedDuringSave(sent, current, { logo: 'id', title: 'x' })).toEqual({ title: 'x' })
  })
})

describe('draftState', () => {
  it('несохранённые правки — главнее всего', () => {
    expect(draftState(true, page())).toEqual({
      label: 'Есть несохранённые правки',
      tone: 'warning',
    })
  })

  it('страницу не публиковали', () => {
    expect(
      draftState(false, page({ publishedAt: null, published: null, publishedTitle: null })),
    ).toEqual({ label: 'Черновик сохранён · не опубликован', tone: 'warning' })
  })

  it('на сайте то же, что в черновике, — «Опубликовано», даже с другим порядком ключей', () => {
    const reordered = {
      blocks: [{ props: { variant: 'left', title: 'Ремонт' }, type: 'hero', id: 'hero' }],
    }
    expect(draftState(false, page({ published: reordered }))).toEqual({
      label: 'Опубликовано',
      tone: 'success',
    })
  })

  it('черновик новее сайта', () => {
    const changed = { blocks: [{ ...draft.blocks[0], props: { title: 'Другой' } }] }
    expect(draftState(false, page({ draft: changed })).label).toBe(
      'Сохранено · правки не опубликованы',
    )
  })

  it('изменён только заголовок страницы — тоже не опубликовано', () => {
    expect(draftState(false, page({ title: 'Новое название' })).label).toBe(
      'Сохранено · правки не опубликованы',
    )
  })
})
