import { type CustomBlockMap, fallbackFormat, Page, variantFor, visibleText } from '@averra/blocks'
import {
  breadcrumbHomeLabel,
  canonicalPath,
  descriptionOf,
  type Header,
  type LearnLanding,
  listedRecords,
  MAIN_PAGE_SLUG,
  type MediaMap,
  opensWindow,
  photoField,
  type RecordCard,
  type RecordField,
  type RecordFieldsProps,
  type RecordIndex,
  type RecordListProps,
  recordCard,
  recordFieldViews,
  resolveSiteLink,
  SEARCH_PAGES_KEY,
  SEARCH_TEXT_MAX,
  type SearchEntry,
  type SearchIndex,
  type ShownRecordFields,
  type SiteRecord,
  shortTextField,
  shownRecordFields,
} from '@averra/schema'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { documentTitle, isListedPage, type SeoSite } from './seo'
import type { SitePage, SitePages } from './site-pages'

// Указатель поиска по сайту (_averra/search.json): по нему ищет API. Собирается из того же
// снимка и тех же блоков, что страницы, поэтому поиск и сайт — всегда одной версии

/** Фото в выдаче — 148 px: файла на 300 хватает и чётким экранам */
const PHOTO_WIDTH = 300

type SearchIndexInput = {
  site: SeoSite & { header: Header | null }
  pages: Pick<SitePages, 'allPages' | 'links' | 'records'>
  media: MediaMap
  customBlocks: CustomBlockMap
  learn: LearnLanding | null
}

export function searchIndex(input: SearchIndexInput): SearchIndex {
  const { site, pages } = input
  const shown = shownRecordFields(
    pages.allPages.map(({ content, record }) => ({ blocks: content.blocks, record })),
    pages.records,
  )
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
  // У главной нет крошек, и её название посетитель видит только в заголовке вкладки
  const title = page.slug === MAIN_PAGE_SLUG ? documentTitle(input.site, page) : page.title
  return {
    title,
    href: canonicalPath(page.slug),
    place: 'Страница',
    in: SEARCH_PAGES_KEY,
    summary,
    lines: settledLines(text.lines, [title, summary]),
  }
}

function recordEntry(
  input: SearchIndexInput,
  page: SitePage,
  record: SiteRecord,
  shown: ReadonlyMap<string, ShownRecordFields>,
): SearchEntry {
  const { records } = input.pages
  const fields = records.types.get(record.type)?.fields ?? []
  const shownHere = shown.get(record.id)
  const inCard = (name: string) => shownHere?.card.has(name) === true
  const onPage = (name: string) => shownHere?.page.has(name) === true
  const without = (isShown: (name: string) => boolean) =>
    recordCard(
      record,
      records,
      fields.map(({ name }) => name).filter((name) => !isShown(name)),
    )
  // Цену, которой на сайте не видно, поиск не раскрывает: карточка — без таких полей
  const card = visibleCard(
    without((name) => inCard(name) || onPage(name)),
    { site: input.site, page, fields },
    (name) => inCard(name) || onPage(name),
  )
  // Остальное из карточки: поля, которые есть и на странице, придут оттуда с подписью
  const { meta } = without((name) => inCard(name) && !onPage(name))
  const text = pageText(input, page)
  const labelled = labelledTexts(page, record, records)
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
      [
        ...labelled.map(({ title, text: value }) =>
          sentence([title, value].filter(Boolean).join(': ')),
        ),
        meta,
        // На странице записи этих текстов может и не быть, только в карточке
        ...[card.text, card.highlight].filter(isCut).map(oneLine),
        ...text.lines,
      ].filter(Boolean),
      // Подпись и значение по отдельности уже есть в строке поля, краткий текст и цена — в описании.
      // Обрезанный там текст остаётся строкой: иначе слова из его конца не нашлись бы
      [
        page.title,
        summary,
        ...[card.text, card.highlight].filter((value) => !isCut(value)),
        ...labelled.flatMap(({ title, text: value }) => [title, value]),
      ],
    ),
  }
}

/**
 * Краткий текст и фото recordCard отдаёт всегда. Если на сайте их не видно, остаётся то, что и так
 * стоит в SEO страницы: своё описание и картинка или взятые из этих же полей (recordSeo)
 */
function visibleCard(
  card: RecordCard,
  { site, page, fields }: { site: SeoSite; page: SitePage; fields: readonly RecordField[] },
  isShown: (name: string) => boolean,
): Pick<RecordCard, 'text' | 'highlight' | 'photo'> {
  const { seo } = page.content
  const isHidden = (field: RecordField | undefined) => field && !isShown(field.name)
  const { photo } = card
  // Без адреса сайта картинки для соцсетей на странице нет (socialImageOf)
  const inSeo = site.url !== null && seo?.image?.mediaId === photo?.mediaId
  return {
    highlight: card.highlight,
    text: isHidden(shortTextField(fields)) ? (seo?.description?.trim() ?? '') : card.text,
    photo: isHidden(photoField(fields)) && !inSeo ? undefined : photo,
  }
}

/** Не поместился ли текст в описание целиком */
const isCut = (text: string) => descriptionOf(text) !== oneLine(text)

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim()

/** «от 180 000 ₽» → «От 180 000 ₽.»: краткий текст и цена стоят в выдаче одной строкой */
const sentence = (text: string) =>
  `${text.charAt(0).toUpperCase()}${text.slice(1)}${/[.!?…]$/.test(text) ? '' : '.'}`

/** Видимый текст страницы — из готового HTML её блоков */
const pageText = (
  { pages, media, customBlocks, learn }: SearchIndexInput,
  { content, record }: SitePage,
) =>
  visibleText(
    renderToStaticMarkup(
      // Почему свой блок не вывелся, сборка уже написала, когда собирала саму страницу
      createElement(Page, { content, media, customBlocks, learn, records: pages.records, record }),
    ),
  )

/**
 * Поля и связи страницы записи строками «Подпись: значение.»: в HTML подпись стоит отдельно от
 * значения, и строка выдачи «Ремонт ванной комнаты» не сказала бы, что это услуга. Подписи — те, что
 * видит посетитель: название поля в типе бывает и для себя. Длинный текст, списки и группы берутся
 * из HTML страницы
 */
function labelledTexts(page: SitePage, record: SiteRecord, index: RecordIndex) {
  return page.content.blocks.flatMap((block): { title: string; text: string }[] => {
    if (block.type === 'record-fields') {
      return recordFieldViews(block.props as RecordFieldsProps, record, index).flatMap(
        ({ title, value }) => {
          if (value.kind === 'text') return [{ title, text: value.text }]
          return value.kind === 'records' ? [{ title, text: titlesOf(value.items) }] : []
        },
      )
    }
    if (block.type !== 'record-list') return []
    const props = block.props as RecordListProps
    const list = listedRecords(props, index, record)
    // Сами карточки в текст страницы не входят, а то, что работа сделана по этой услуге, — о ней
    if (!list?.relation || list.records.length === 0) return []
    return [{ title: props.title?.trim() ?? '', text: titlesOf(list.records) }]
  })
}

const titlesOf = (items: readonly { title: string }[]) => items.map(({ title }) => title).join(', ')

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
