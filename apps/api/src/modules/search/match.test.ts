import type { SearchEntry, SearchIndex } from '@averra/schema'
import { describe, expect, it } from 'vitest'
import { findEntries, highlight, parseQuery, prepareIndex, snippetOf } from './match'

const entry = (title: string, fields: Partial<SearchEntry> = {}): SearchEntry => ({
  title,
  href: '/x/',
  place: 'Страница',
  in: 'pages',
  summary: '',
  lines: [],
  ...fields,
})
const indexOf = (...entries: SearchEntry[]): SearchIndex => ({
  siteName: 'Студия',
  homeLabel: 'Главная',
  sections: [],
  entries,
})
const find = (query: string, ...entries: SearchEntry[]) =>
  findEntries(prepareIndex(indexOf(...entries)), parseQuery(query))
const titles = (query: string, ...entries: SearchEntry[]) =>
  find(query, ...entries).map((found) => found.entry.title)
const marked = (text: string, query: string) =>
  highlight(text, parseQuery(query))
    .map((piece) => (piece.mark ? `[${piece.text}]` : piece.text))
    .join('')

describe('запрос', () => {
  it('пробелы схлопываются, длина и число слов ограничены', () => {
    expect(parseQuery('  ремонт \n ванной ').text).toBe('ремонт ванной')
    expect(parseQuery('я'.repeat(500)).text).toHaveLength(100)
    expect(parseQuery('а1 а2 а3 а4 а5 а6 а7 а8 а9 а10').words).toHaveLength(8)
  })

  it('пустой и из одних знаков — без слов и без находок', () => {
    for (const query of ['', '   ', '?!…', '<>']) {
      expect(parseQuery(query).words).toEqual([])
      expect(titles(query, entry('Ремонт'))).toEqual([])
    }
  })
})

describe('поиск', () => {
  it('любая форма слова, регистр и ё не важны', () => {
    const page = entry('Ремонт ванной комнаты')
    for (const query of ['ванная', 'ВАННУЮ', 'ремонты', 'комната']) {
      expect(titles(query, page)).toHaveLength(1)
    }
    expect(titles('елка', entry('Ёлка'))).toHaveLength(1)
    expect(titles('ёлка', entry('Елка'))).toHaveLength(1)
  })

  it('начало слова находит слово, если в основе три буквы и больше', () => {
    expect(titles('сантех', entry('Сантехника'))).toHaveLength(1)
    expect(titles('са', entry('Сантехника'))).toEqual([])
  })

  it.each([
    ['потолок', 'Натяжные потолки'],
    ['потолки', 'Высокий потолок'],
    ['окна', 'Установка окон'],
    ['окон', 'Окна'],
    ['плитка', 'Укладка плиток'],
    ['стрижек', 'Стрижки'],
    ['скидки', 'Без скидок'],
    ['кухня', 'Дизайн кухонь'],
    ['спальня', 'Ремонт спален'],
    ['песен', 'Новые песни'],
    ['стройка', 'Надзор на пяти стройках и сто строек позади'],
  ])('беглая гласная: %s находит «%s»', (query, title) => {
    expect(titles(query, entry(title))).toEqual([title])
  })

  it('короткая основа не цепляет чужие слова', () => {
    for (const [query, title] of [
      ['ванная', 'Защита от вандалов'],
      ['кот', 'Кит'],
      ['лес', 'Лось'],
      ['двор', 'Двери'],
      ['замер', 'Замша'],
    ]) {
      expect(titles(query ?? '', entry(title ?? ''))).toEqual([])
    }
  })

  it('латиница и цифры — по началу слова', () => {
    expect(titles('kn', entry('Кнауф', { lines: ['Смеси Knauf'] }))).toHaveLength(1)
    expect(titles('180', entry('Цены', { summary: 'От 180 000 ₽' }))).toHaveLength(1)
    expect(titles('auf', entry('Смеси Knauf'))).toEqual([])
  })

  it('нужны все слова, но где угодно: в заголовке, типе, описании или тексте', () => {
    const page = entry('Ванная', { place: 'Услуги', summary: 'Плитка', lines: ['Гарантия'] })
    expect(titles('ванная плитка гарантия услуга', page)).toHaveLength(1)
    expect(titles('ванная кухня', page)).toEqual([])
  })

  it('предлог не обязателен, а запрос из одних предлогов ищет их', () => {
    const page = entry('Плитка на кухню')
    expect(titles('плитка для кухни', page)).toHaveLength(1)
    expect(titles('для', page)).toEqual([])
    expect(titles('на', page)).toHaveLength(1)
  })

  it('порядок: заголовок целиком, часть, описание, текст; при равенстве — как в указателе', () => {
    expect(
      titles(
        'ремонт кухни',
        entry('Текст', { lines: ['Ремонт кухни'] }),
        entry('Описание', { summary: 'Ремонт кухни' }),
        entry('Кухня', { lines: ['Ремонт'] }),
        entry('Ремонт кухни'),
        entry('Кухня и её ремонт'),
      ),
    ).toEqual(['Ремонт кухни', 'Кухня и её ремонт', 'Кухня', 'Описание', 'Текст'])
  })
})

describe('строка выдачи', () => {
  const snippet = (query: string, page: SearchEntry) => {
    const [found] = find(query, page)
    return found && snippetOf(found, parseQuery(query))
  }

  it('совпал заголовок или описание — описание, иначе — строка из текста', () => {
    const page = entry('Кухня', { summary: 'Под ключ', lines: ['Договор', 'Плитка и затирка'] })
    expect(snippet('кухня', page)).toBe('Под ключ')
    expect(snippet('ключ', page)).toBe('Под ключ')
    expect(snippet('затирка', page)).toBe('Плитка и затирка')
  })

  it('описания нет — первая строка текста', () => {
    expect(snippet('санузел', entry('Санузел', { lines: ['Услуга: ремонт.', 'Год: 2026.'] }))).toBe(
      'Услуга: ремонт.',
    )
    expect(snippet('санузел', entry('Санузел'))).toBe('')
  })

  it('строка со всеми словами лучше первой попавшейся', () => {
    const page = entry('О нас', { lines: ['Плитка', 'Плитка и затирка', 'Затирка'] })
    expect(snippet('плитка затирка', page)).toBe('Плитка и затирка')
  })

  it('слово нашлось только в названии типа — остаётся описание', () => {
    expect(snippet('услуги', entry('Кухня', { place: 'Услуги', summary: 'Под ключ' }))).toBe(
      'Под ключ',
    )
  })

  it('длинная строка — окно вокруг совпадения по границам слов', () => {
    const filler = 'слово '.repeat(60)
    const text = snippet('затирка', entry('О нас', { lines: [`${filler}затирка ${filler}`] })) ?? ''
    expect(text).toMatch(/^…слово .*затирка.* слово…$/)
    expect(text.length).toBeLessThanOrEqual(182)
    expect(snippet('затирка', entry('О', { lines: [`затирка ${filler}`] }))).toMatch(/^затирка.*…$/)
    expect(snippet('затирка', entry('О', { lines: [`${filler}затирка`] }))).toMatch(/^….*затирка$/)
  })

  it('одно слово длиннее окна не зацикливает и не теряется', () => {
    expect(snippet('затирка', entry('О', { lines: [`затирка${'а'.repeat(400)}`] }))).toMatch(
      /^затирка/,
    )
  })
})

describe('подсветка', () => {
  it('слово целиком, знаки вокруг — нет', () => {
    expect(marked('Ремонт ванной, кухни и Ёлки', 'ванная елка')).toBe(
      'Ремонт [ванной], кухни и [Ёлки]',
    )
    expect(marked('Сантехника', 'сантех')).toBe('[Сантехника]')
  })

  it('куски вместе дают исходный текст, разметка в нём остаётся текстом', () => {
    const text = '<b>ванная</b> & $& ванной'
    const pieces = highlight(text, parseQuery('ванная'))
    expect(pieces.map((piece) => piece.text).join('')).toBe(text)
    expect(pieces.filter((piece) => piece.mark).map((piece) => piece.text)).toEqual([
      'ванная',
      'ванной',
    ])
  })
})
