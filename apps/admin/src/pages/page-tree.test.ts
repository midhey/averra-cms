import { describe, expect, it } from 'vitest'
import {
  canHoldPages,
  movedSlug,
  NO_SECTION,
  pageOptions,
  pageTreeRows,
  pageTreeTitle,
  sectionOptions,
} from './page-tree'

const page = (slug: string, title = slug) => ({ slug, title })

// В таком порядке страницы отдаёт API: главная, дальше по алфавиту адресов. «o-studii-2» встаёт
// между разделом и его страницами — таблица должна это исправить
const pages = [
  page('index', 'Главная'),
  page('kontakty', 'Контакты'),
  page('o-studii', 'О студии'),
  page('o-studii-2', 'О студии, черновик'),
  page('o-studii/vakansii', 'Вакансии'),
  page('o-studii/vakansii/plitka', 'Мастер по плитке'),
]

const outline = (rows: ReturnType<typeof pageTreeRows>) =>
  rows.map(({ page: { slug }, depth }) => `${'  '.repeat(depth)}${slug}`)

describe('дерево страниц', () => {
  it('вложенные идут сразу за разделом, уровень — по вложенности', () => {
    expect(outline(pageTreeRows(pages))).toEqual([
      'index',
      'kontakty',
      'o-studii',
      '  o-studii/vakansii',
      '    o-studii/vakansii/plitka',
      'o-studii-2',
    ])
    expect(pageTreeRows(pages).map(({ hasNested }) => hasNested)).toEqual([
      false,
      false,
      true,
      true,
      false,
      false,
    ])
  })

  it('свёрнутый раздел прячет всё внутри, но сам остаётся', () => {
    expect(outline(pageTreeRows(pages, new Set(['o-studii'])))).toEqual([
      'index',
      'kontakty',
      'o-studii',
      'o-studii-2',
    ])
  })

  it('страница без своего раздела в списке не пропадает', () => {
    expect(outline(pageTreeRows([page('uslugi/kuhni')]))).toEqual(['uslugi/kuhni'])
  })
})

describe('страницы в списках выбора', () => {
  it('вложенная подписана вместе с разделами', () => {
    expect(pageTreeTitle(page('o-studii/vakansii', 'Вакансии'), pages)).toBe('О студии › Вакансии')
    expect(pageOptions(pages).map(({ label }) => label)).toEqual([
      'Главная',
      'Контакты',
      'О студии',
      'О студии › Вакансии',
      'О студии › Вакансии › Мастер по плитке',
      'О студии, черновик',
    ])
  })

  it('одинаковые заголовки различает адрес', () => {
    expect(pageOptions([page('ceny', 'Цены'), page('ceny-2', 'Цены')])).toEqual([
      { value: 'ceny', label: 'Цены — /ceny' },
      { value: 'ceny-2', label: 'Цены — /ceny-2' },
    ])
  })

  it('раздел: без главной и 404, без самой страницы и её вложенных', () => {
    const values = (moving?: string) =>
      sectionOptions([...pages, page('404', 'Не найдено')], moving).map(({ value }) => value)
    expect(values()).toEqual([
      NO_SECTION.value,
      'kontakty',
      'o-studii',
      'o-studii/vakansii',
      'o-studii/vakansii/plitka',
      'o-studii-2',
    ])
    expect(values('o-studii')).toEqual([NO_SECTION.value, 'kontakty', 'o-studii-2'])
  })

  it('глубже четырёх частей адреса положить нельзя', () => {
    expect(canHoldPages('a/b/c')).toBe(true)
    expect(canHoldPages('a/b/c/d')).toBe(false)
    expect(canHoldPages('index')).toBe(false)
  })
})

it('адрес после переноса: сменился — новый, иначе прежний', () => {
  const moves = [{ from: 'vakansii', to: 'o-studii/vakansii', title: 'Вакансии' }]
  expect(movedSlug('vakansii', moves)).toBe('o-studii/vakansii')
  expect(movedSlug('kontakty', moves)).toBe('kontakty')
})
