import {
  isInsidePage,
  isStandalonePageSlug,
  PAGE_DEPTH_MAX,
  type PageMove,
  pageAncestors,
  parentPageSlug,
} from '@averra/schema'
import { useState } from 'react'
import { pagePath } from '../pages-format'

// Дерево страниц для экранов: порядок строк, свёрнутые разделы и подписи страниц в списках выбора.
// Само дерево — в адресах, правила — в page-tree.ts из @averra/schema

type TreePage = { slug: string; title: string }

export type PageTreeRow<Page extends TreePage> = {
  page: Page
  /** Уровень с нуля */
  depth: number
  /** Есть вложенные страницы: раздел можно свернуть */
  hasNested: boolean
}

const NOTHING: ReadonlySet<string> = new Set()

/**
 * Строки дерева: раздел, сразу за ним его страницы. Соседи — в том порядке, в каком пришли. API
 * отдаёт страницы по алфавиту адресов, а в нём «ceny-2» встаёт между «ceny» и «ceny/kuhni», поэтому
 * одного списка мало. Страница, чьего раздела в списке нет, встаёт на верхний уровень, а не пропадает
 */
export function pageTreeRows<Page extends TreePage>(
  pages: readonly Page[],
  collapsed: ReadonlySet<string> = NOTHING,
): PageTreeRow<Page>[] {
  const known = new Set(pages.map((page) => page.slug))
  const nested = new Map<string | null, Page[]>()
  for (const page of pages) {
    const parent = parentPageSlug(page.slug)
    const key = parent !== null && known.has(parent) ? parent : null
    nested.set(key, [...(nested.get(key) ?? []), page])
  }
  const rows = (parent: string | null, depth: number): PageTreeRow<Page>[] =>
    (nested.get(parent) ?? []).flatMap((page) => {
      const hasNested = nested.has(page.slug)
      return [
        { page, depth, hasNested },
        ...(hasNested && !collapsed.has(page.slug) ? rows(page.slug, depth + 1) : []),
      ]
    })
  return rows(null, 0)
}

/** Заголовок вместе с разделами: «О студии › Вакансии». По нему вложенную страницу узнают в списке */
export function pageTreeTitle(page: TreePage, pages: readonly TreePage[]) {
  const titles = new Map(pages.map(({ slug, title }) => [slug, title]))
  return [...pageAncestors(page.slug).map((slug) => titles.get(slug) ?? slug), page.title].join(
    ' › ',
  )
}

export type PageOption = { value: string; label: string }

/** Страницы для списка выбора, деревом. Одинаковые подписи различает адрес */
export function pageOptions(pages: readonly TreePage[]): PageOption[] {
  const options = pageTreeRows(pages).map(({ page }) => ({
    value: page.slug,
    label: pageTreeTitle(page, pages),
  }))
  return options.map((option) =>
    options.some((other) => other !== option && other.label === option.label)
      ? { ...option, label: `${option.label} — ${pagePath(option.value)}` }
      : option,
  )
}

/** Значение «Без раздела» в поле «Раздел»: у страницы верхнего уровня раздела нет */
export const NO_SECTION: PageOption = { value: '', label: 'Без раздела' }

/** Можно ли положить страницу внутрь: главная и 404 не разделы, глубже четырёх частей адреса нет */
export const canHoldPages = (slug: string) =>
  !isStandalonePageSlug(slug) && pageAncestors(slug).length + 1 < PAGE_DEPTH_MAX

/**
 * Варианты поля «Раздел». moving — страница, которую переносят: в неё саму и в её вложенные
 * положить её нельзя, поэтому их в списке нет
 */
export function sectionOptions(pages: readonly TreePage[], moving?: string): PageOption[] {
  return [
    NO_SECTION,
    ...pageOptions(pages).filter(
      ({ value }) =>
        canHoldPages(value) &&
        (moving === undefined || (value !== moving && !isInsidePage(value, moving))),
    ),
  ]
}

/** Адрес после переноса: сменился — новый, иначе прежний */
export const movedSlug = (slug: string, moves: readonly PageMove[]) =>
  moves.find((move) => move.from === slug)?.to ?? slug

export type PageTreeState = {
  collapsed: ReadonlySet<string>
  toggle: (slug: string) => void
  /**
   * Страницы сменили адреса: свёрнутые разделы остаются свёрнутыми под новыми, а разделы над
   * первой из них раскрываются — перенесённую страницу видно
   */
  follow: (moves: readonly PageMove[]) => void
}

/** Какие разделы свёрнуты. Состоянием владеет экран: после переноса ему раскрывать нужный раздел */
export function usePageTree(): PageTreeState {
  const [collapsed, setCollapsed] = useState(NOTHING)
  return {
    collapsed,
    toggle: (slug) =>
      setCollapsed((current) => {
        const next = new Set(current)
        if (!next.delete(slug)) next.add(slug)
        return next
      }),
    follow: (moves) =>
      setCollapsed((current) => {
        const next = new Set([...current].map((slug) => movedSlug(slug, moves)))
        for (const section of pageAncestors(moves[0]?.to ?? '')) next.delete(section)
        return next
      }),
  }
}
