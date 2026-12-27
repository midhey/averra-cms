import type { SearchEntry, SearchIndex } from '@averra/schema'
import { russianStem, withoutFleetingVowel } from './stemmer'

// Поиск по указателю в памяти: чистые функции без базы и HTML. Указатель готовится один раз на
// версию сайта (prepareIndex), дальше каждый запрос проходит по словарю, а не по всем текстам

export const QUERY_MAX = 100
const QUERY_WORDS_MAX = 8
/** Начало слова, которое набрали сами: короче подошло бы к половине словаря */
const TEXT_PREFIX_MIN = 3
/** У основы порог выше: от «ванная» остаётся «ван», а «вандал» искать не просили */
const STEM_PREFIX_MIN = 4
/** Строка длиннее не показывается целиком: вырезается окно вокруг совпадения */
const SNIPPET_MAX = 180

/** Предлоги и союзы: «плитка для кухни» находит и «плитка на кухню» */
const OPTIONAL: ReadonlySet<string> = new Set(
  'а без в во для до же за и из или как к ко ли на над не ни но о об от по под при про с со у что'.split(
    ' ',
  ),
)

type Word = {
  text: string
  stem: string | undefined
  /**
   * Основа без беглой гласной: «потолок» и «потолки», «окна» и «окон». И само слово без неё: у
   * «спален» Snowball срезает «ен», как у глагола, и со «спальней» основа не сошлась бы
   */
  keys: string[]
}

const wordPattern = () => /[\p{L}\p{N}][\p{L}\p{N}\p{M}]*/gu
const normalize = (word: string) => word.normalize('NFC').toLowerCase().replaceAll('ё', 'е')

/** Русское слово сравнивается по основе; латиница, числа и смесь («3d») — по началу слова */
const wordOf = (raw: string): Word => {
  const text = normalize(raw)
  const stem = /^[а-я]+$/.test(text) ? russianStem(text) : undefined
  const keys = stem ? [stem, text].map(withoutFleetingVowel) : []
  return { text, stem, keys }
}

const wordsIn = (text: string) => text.match(wordPattern()) ?? []

/** Подходит ли слово сайта к слову запроса */
function matches(query: Word, word: Word) {
  if (query.stem === undefined) return word.text.startsWith(query.text)
  return (
    query.keys.some((key) => word.keys.includes(key)) ||
    (query.text.length >= TEXT_PREFIX_MIN && word.text.startsWith(query.text)) ||
    (query.stem.length >= STEM_PREFIX_MIN && word.text.startsWith(query.stem))
  )
}

export type Query = {
  /** Что показать в поле и заголовке */
  text: string
  words: Word[]
}

export function parseQuery(raw: string): Query {
  // По символам, а не по половинкам суррогатных пар
  const text = [...raw.replace(/\s+/g, ' ').trim()].slice(0, QUERY_MAX).join('').trim()
  const found = [...new Set(wordsIn(text).map(normalize))].slice(0, QUERY_WORDS_MAX)
  const needed = found.filter((word) => !OPTIONAL.has(word))
  return { text, words: (needed.length > 0 ? needed : found).map(wordOf) }
}

type PreparedEntry = { entry: SearchEntry; title: Word[]; summary: Word[] }
export type PreparedIndex = {
  index: SearchIndex
  entries: PreparedEntry[]
  /** Слово сайта → номера страниц, где оно есть */
  vocabulary: { word: Word; entries: number[] }[]
}

export function prepareIndex(index: SearchIndex): PreparedIndex {
  // Слова повторяются тысячи раз: основа каждого считается однажды
  const known = new Map<string, { word: Word; entries: number[] }>()
  const learn = (text: string, at: number) =>
    wordsIn(text).map((raw) => {
      const key = normalize(raw)
      let item = known.get(key)
      if (!item) {
        item = { word: wordOf(raw), entries: [] }
        known.set(key, item)
      }
      if (item.entries.at(-1) !== at) item.entries.push(at)
      return item.word
    })
  const entries = index.entries.map((entry, at) => {
    for (const text of [entry.place, ...entry.lines]) learn(text, at)
    return { entry, title: learn(entry.title, at), summary: learn(entry.summary, at) }
  })
  return { index, entries, vocabulary: [...known.values()] }
}

export type Found = {
  entry: SearchEntry
  /** 0 — все слова в заголовке, 1 — часть, 2 — в описании, 3 — только в тексте */
  rank: 0 | 1 | 2 | 3
}

function rankOf({ title, summary }: PreparedEntry, words: readonly Word[]): Found['rank'] {
  const inTitle = words.filter((query) => title.some((word) => matches(query, word))).length
  if (inTitle === words.length) return 0
  if (inTitle > 0) return 1
  return words.some((query) => summary.some((word) => matches(query, word))) ? 2 : 3
}

/** Страницы, где есть все слова запроса: сначала совпавшие в заголовке, дальше — в порядке указателя */
export function findEntries(prepared: PreparedIndex, { words }: Query): Found[] {
  if (words.length === 0) return []
  let rest: Set<number> | undefined
  for (const query of words) {
    const found = new Set<number>()
    for (const { word, entries } of prepared.vocabulary) {
      if (matches(query, word)) for (const at of entries) if (!rest || rest.has(at)) found.add(at)
    }
    if (found.size === 0) return []
    rest = found
  }
  return [...(rest ?? [])]
    .sort((a, b) => a - b)
    .flatMap((at) => {
      const item = prepared.entries[at]
      return item ? [{ entry: item.entry, rank: rankOf(item, words) }] : []
    })
    .sort((a, b) => a.rank - b.rank)
}

/** Кусок строки выдачи: разметку вокруг него ставит страница, она же экранирует текст */
export type Piece = { text: string; mark: boolean }

/** Места подходящих слов в строке */
const matchesIn = (text: string, words: readonly Word[]) =>
  [...text.matchAll(wordPattern())].flatMap((found) => {
    const word = wordOf(found[0])
    return words.some((query) => matches(query, word))
      ? [{ start: found.index, end: found.index + found[0].length }]
      : []
  })

/** Строка по кускам: совпавшие слова — целиком */
export function highlight(text: string, { words }: Query): Piece[] {
  const pieces: Piece[] = []
  let at = 0
  for (const { start, end } of matchesIn(text, words)) {
    if (start > at) pieces.push({ text: text.slice(at, start), mark: false })
    pieces.push({ text: text.slice(start, end), mark: true })
    at = end
  }
  if (at < text.length) pieces.push({ text: text.slice(at), mark: false })
  return pieces
}

/** Окно вокруг первого совпадения по границам слов */
function windowAround(line: string, words: readonly Word[]) {
  if (line.length <= SNIPPET_MAX) return line
  const start = matchesIn(line, words)[0]?.start ?? 0
  // Совпадение — в первой трети: после него видно, о чём речь
  let from = Math.max(0, Math.min(start - SNIPPET_MAX / 3, line.length - SNIPPET_MAX))
  if (from > 0) {
    const space = line.indexOf(' ', from)
    from = space === -1 || space >= start ? start : space + 1
  }
  let to = Math.min(line.length, from + SNIPPET_MAX)
  if (to < line.length) {
    const space = line.lastIndexOf(' ', to)
    if (space > start) to = space
  }
  const text = line.slice(from, to).replace(/[\s,;:–—-]+$/u, '')
  return `${from > 0 ? '…' : ''}${text}${to < line.length ? '…' : ''}`
}

/**
 * Что написать под заголовком: описание, а если слова нашлись только в тексте — строка оттуда.
 * Описания нет — первая строка текста: у работы это «Услуга: ремонт ванной»
 */
export function snippetOf({ entry, rank }: Found, { words }: Query): string {
  const summary = entry.summary || windowAround(entry.lines[0] ?? '', words)
  if (rank < 3) return summary
  const counted = (line: string) => {
    const found = wordsIn(line).map(wordOf)
    return words.filter((query) => found.some((word) => matches(query, word))).length
  }
  // Лучше строка со всеми словами; нет такой — первая, где есть хоть одно
  let first: string | undefined
  for (const line of entry.lines) {
    const count = counted(line)
    if (count === words.length) return windowAround(line, words)
    if (count > 0) first ??= line
  }
  return first === undefined ? summary : windowAround(first, words)
}
