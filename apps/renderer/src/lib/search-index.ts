import { type CustomBlockMap, fallbackFormat, Page, variantFor, visibleText } from '@averra/blocks'
import {
  breadcrumbHomeLabel,
  canonicalPath,
  descriptionOf,
  type Header,
  highlightField,
  type LearnLanding,
  type MediaMap,
  opensWindow,
  type PageBlock,
  type RecordIndex,
  recordCard,
  recordFieldViews,
  resolveSiteLink,
  SEARCH_PAGES_KEY,
  SEARCH_TEXT_MAX,
  type SearchEntry,
  type SearchIndex,
  type SiteRecord,
  visibleBlocks,
} from '@averra/schema'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { isListedPage, type SeoSite } from './seo'
import type { SitePage, SitePages } from './site-pages'

// Указатель поиска по сайту (_averra/search.json): по нему ищет API. Собирается из того же
// снимка и тех же блоков, что страницы, поэтому поиск и сайт — всегда одной версии

/** Фото в выдаче — 148 px: файла на 300 хватает и чётким экранам */
const PHOTO_WIDTH = 300

type SearchIndexInput = {
  site: SeoSite & { header: Header | null }
  pages: Pick<SitePages, 'allPages' | 'samples' | 'links' | 'records'>
  media: MediaMap
  customBlocks: CustomBlockMap
  learn: LearnLanding | null
}

export function searchIndex(input: SearchIndexInput): SearchIndex {
  const { site, pages } = input
  const shown = shownFields(pages)
  // Обычной страницы /search здесь нет: по её адресу открывается сам поиск (isListedPage)
  const listed = pages.allPages.filter((page) => isListedPage(site, page))
  return {
    siteName: site.name,
    homeLabel: site.settings.searchMarkup.homeLabel.trim() || breadcrumbHomeLabel,
    sections: menuSections(site.header, pages.links),
    entries: [
      ...typesInMenuOrder(site.header, pages.records).flatMap((type) =>
        listed.flatMap((page) =>
          page.record?.type === type ? [recordEntry(input, page, page.record, shown)] : [],
        ),
      ),
      ...listed.filter((page) => !page.record).map((page) => pageEntry(input, page)),
    ],
  }
}

/** Типы записей в порядке, в каком их разделы стоят в меню; чьих разделов там нет — следом */
function typesInMenuOrder(header: Header | null, { types }: RecordIndex) {
  const menu = (header?.menu ?? []).map((item) => item.page)
  const place = (section: string | undefined) => {
    const at = section === undefined ? -1 : menu.indexOf(section)
    return at === -1 ? menu.length : at
  }
  return [...types.values()]
    .toSorted((a, b) => place(a.section?.slug) - place(b.section?.slug))
    .map(({ key }) => key)
}

/** Разделы для пустой выдачи. Пункт, который открывает окно, — действие, а не раздел */
function menuSections(header: Header | null, links: SitePages['links']) {
  return (header?.menu ?? []).flatMap((item) => {
    if (item.page === undefined || opensWindow(item)) return []
    const { href } = resolveSiteLink(item, links)
    return href ? [{ label: item.label, href }] : []
  })
}

function pageEntry(input: SearchIndexInput, page: SitePage): SearchEntry {
  const text = pageText(input, page)
  const summary = page.content.seo?.description?.trim() || descriptionOf(text.paragraph)
  return {
    title: page.title,
    href: canonicalPath(page.slug),
    place: 'Страница',
    in: SEARCH_PAGES_KEY,
    summary,
    lines: settledLines(text.lines, [page.title, summary]),
  }
}

function recordEntry(
  input: SearchIndexInput,
  page: SitePage,
  record: SiteRecord,
  shown: ReadonlyMap<string, ReadonlySet<string>>,
): SearchEntry {
  const { records } = input.pages
  const shownHere = shown.get(record.type)
  // Цену, скрытую на всём сайте, поиск не раскрывает: карточка — без полей, которых не видно
  const hidden = (records.types.get(record.type)?.fields ?? [])
    .map(({ name }) => name)
    .filter((name) => !shownHere?.has(name))
  const card = recordCard(record, records, hidden)
  const text = pageText(input, page)
  const fields = fieldTexts(record, records, shownHere)
  // Первого абзаца, как у страниц, здесь не берём: у записи это бывает голое значение поля («2026»)
  const summary =
    [card.text, card.highlight].map(descriptionOf).filter(Boolean).map(sentence).join(' ') ||
    (page.content.seo?.description?.trim() ?? '')
  const photo = card.photo && photoOf(input.media[card.photo.mediaId])
  return {
    title: page.title,
    href: canonicalPath(page.slug),
    place: records.types.get(record.type)?.title ?? record.type,
    // Ключ типа может совпасть с ключом страниц. С дефиса ключ типа не начинается — не спутать
    in: record.type === SEARCH_PAGES_KEY ? `-${record.type}` : record.type,
    summary,
    ...(photo && { photo }),
    lines: settledLines(
      [...fields.map(({ title, text: value }) => sentence(`${title}: ${value}`)), ...text.lines],
      // Подпись и значение по отдельности уже есть в строке поля, краткий текст и цена — в описании.
      // Обрезанный там текст остаётся строкой: иначе слова из его конца не нашлись бы
      [
        page.title,
        summary,
        ...[card.text, card.highlight].filter((value) => !isCut(value)),
        ...fields.flatMap(({ title, text: value }) => [title, value]),
      ],
    ),
  }
}

/** Не поместился ли текст в описание целиком */
const isCut = (text: string) => descriptionOf(text) !== text.replace(/\s+/g, ' ').trim()

/** «от 180 000 ₽» → «От 180 000 ₽.»: краткий текст и цена стоят в выдаче одной строкой */
const sentence = (text: string) =>
  `${text.charAt(0).toUpperCase()}${text.slice(1)}${/[.!?…]$/.test(text) ? '' : '.'}`

/** Видимый текст страницы — из готового HTML её блоков */
function pageText({ pages, media, customBlocks, learn }: SearchIndexInput, page: SitePage) {
  // Раздел «Услуги» иначе находился бы на любой запрос о своих услугах — рядом с ними самими
  const blocks = page.content.blocks.filter((block) => !listsOwnPages(block, page, pages.records))
  return visibleText(
    renderToStaticMarkup(
      // Почему свой блок не вывелся, сборка уже написала, когда собирала саму страницу
      createElement(Page, {
        content: { ...page.content, blocks },
        media,
        customBlocks,
        learn,
        records: pages.records,
        record: page.record,
      }),
    ),
  )
}

/** Тип записей, которые выводит блок «Список записей» на этой странице */
function listedType(block: PageBlock, page: SitePage, index: RecordIndex) {
  if (block.type !== 'record-list') return undefined
  const { source, recordType, relation } = block.props as {
    source: string
    recordType?: string
    relation?: string
  }
  if (source === 'type') return index.types.get(recordType ?? '')
  const field = index.types
    .get(page.record?.type ?? '')
    ?.fields.find((candidate) => candidate.name === relation)
  return field?.type === 'relation' ? index.types.get(field.recordType) : undefined
}

const listsOwnPages = (block: PageBlock, page: SitePage, index: RecordIndex) =>
  Boolean(listedType(block, page, index)?.template)

/**
 * Какие поля типа сайт и так показывает: на странице записи или в карточках. Остальные в указатель
 * не идут — он открыт всем, а поле могли завести для себя
 */
function shownFields({ samples, records }: Pick<SitePages, 'samples' | 'records'>) {
  const shown = new Map<string, Set<string>>()
  const add = (type: string, names: readonly string[]) =>
    shown.set(type, new Set([...(shown.get(type) ?? []), ...names]))
  for (const page of samples) {
    for (const block of visibleBlocks(page.content.blocks)) {
      if (block.type === 'record-hero' && page.record) {
        const highlight = highlightField(records.types.get(page.record.type)?.fields ?? [])
        if (highlight) add(page.record.type, [highlight.name])
      }
      if (block.type === 'record-fields' && page.record) {
        const { items } = block.props as { items: { field: string }[] }
        add(
          page.record.type,
          items.map(({ field }) => field),
        )
      }
      if (block.type !== 'record-list') continue
      const { relation, hiddenFields } = block.props as {
        relation?: string
        hiddenFields: readonly string[]
      }
      if (page.record && relation) add(page.record.type, [relation])
      const type = listedType(block, page, records)
      if (!type) continue
      add(
        type.key,
        type.fields
          .filter((field) => field.inCard && !hiddenFields.includes(field.name))
          .map((field) => field.name),
      )
    }
  }
  return shown
}

/**
 * Поля записи строками «Подпись: значение.»: в HTML подпись стоит отдельно от значения, и строка
 * выдачи «Ремонт ванной комнаты» не сказала бы, что это услуга. Длинный текст, списки и группы
 * берутся из HTML страницы
 */
function fieldTexts(record: SiteRecord, index: RecordIndex, shown?: ReadonlySet<string>) {
  const fields = index.types.get(record.type)?.fields.filter(({ name }) => shown?.has(name)) ?? []
  const items = fields.map(({ name }) => ({ field: name }))
  return recordFieldViews({ items }, record, index).flatMap(({ title, value }) => {
    const text =
      value.kind === 'text'
        ? value.text
        : value.kind === 'records'
          ? value.items.map((item) => item.title).join(', ')
          : ''
    return text ? [{ title, text }] : []
  })
}

/** Без повторов и того, что уже есть в заголовке и описании; не длиннее предела */
function settledLines(lines: readonly string[], known: readonly string[]) {
  const seen = new Set(known)
  const kept: string[] = []
  let left = SEARCH_TEXT_MAX
  for (const line of lines) {
    if (left <= 0) break
    if (seen.has(line)) continue
    seen.add(line)
    kept.push(line.slice(0, left))
    left -= line.length
  }
  return kept
}

function photoOf(file: MediaMap[string] | undefined): SearchEntry['photo'] {
  const variant = file && variantFor(file, fallbackFormat(file), PHOTO_WIDTH)
  if (!variant) return undefined
  const webp = variantFor(file, 'webp', PHOTO_WIDTH)?.url
  return {
    url: variant.url,
    ...(webp && webp !== variant.url && { webp }),
    width: variant.width,
    height: variant.height,
  }
}
