import {
  listedRecords,
  mainHeadingBlock,
  type PageContent,
  type RecordIndex,
  type RecordListProps,
  recordIndex,
  recordListSizeIssue,
  recordPages,
  type SiteRecord,
  type SiteRecords,
  visibleBlocks,
} from '@averra/schema'

/** Страница сайта: обычная из снимка или страница записи, собранная из шаблона её типа */
export type SitePage = {
  /** У обычной страницы есть свой id, у страницы записи — record.id */
  id?: string
  slug: string
  title: string
  content: PageContent
  /** Блоки, которых на сайте нет: ссылка меню на них не выводится */
  hiddenBlockIds: string[]
  /** Версия страницы для форм (?v=); у записи — версия шаблона */
  publishedAt: string | null
  /**
   * Когда менялась страница, для sitemap.xml: у записи — она сама или шаблон, что позже. null — не
   * сказать: в списке записей могло поменяться что угодно, а снятая запись даты не оставляет
   */
  modifiedAt?: string | null
  record?: SiteRecord
  /** Рамка под содержимое API (кабинет, поиск): в списках страниц её нет */
  frame?: boolean
}

type StoredPage = Omit<SitePage, 'content' | 'hiddenBlockIds'> & {
  content: unknown
  hiddenBlockIds?: string[]
}

export type SitePages = ReturnType<typeof sitePages>

/**
 * Все страницы сайта из снимка. Считаются один раз на сборку вместе с указателем записей: страница,
 * которая заново перебирала бы 500 записей, сделала бы сборку квадратичной.
 *
 * isAvailable — выводится ли блок: блока программы курса без опубликованного курса на сайте нет.
 * ownH1 — свои блоки с h1 (customH1Types): от них зависит, у какого блока главный заголовок
 */
export function sitePages(
  stored: readonly StoredPage[],
  data: SiteRecords | null | undefined,
  isAvailable: (block: PageContent['blocks'][number]) => boolean,
  ownH1?: ReadonlySet<string>,
) {
  // Скрытые блоки API в снимок не отдаёт, только их id (siteSnapshot); недоступные убираем здесь
  const settled = (content: PageContent, hidden: readonly string[] = []) => ({
    content: { ...content, blocks: visibleBlocks(content.blocks).filter(isAvailable) },
    hiddenBlockIds: [
      ...hidden,
      ...content.blocks
        .filter((block) => block.hidden === true || !isAvailable(block))
        .map((block) => block.id),
    ],
  })
  const pages: SitePage[] = stored.map((page) =>
    dated({
      ...page,
      ...settled(page.content as PageContent, page.hiddenBlockIds),
    }),
  )
  const records: RecordIndex = recordIndex(
    data && {
      ...data,
      types: data.types.map((type) => ({
        ...type,
        template: type.template && {
          ...type.template,
          ...settled(type.template.content, type.template.hiddenBlockIds),
        },
      })),
    },
  )
  const bySlug = new Map(pages.map((page) => [page.slug, page]))
  // Адреса страниц и записей API не даёт занять дважды. Если это всё же случилось, остаётся обычная
  // страница: два файла по одному пути собрать нельзя
  const own: SitePage[] = recordPages(records)
    .filter((page) => !bySlug.has(page.slug))
    .map(dated)
  for (const page of own) bySlug.set(page.slug, page)
  const allPages = [...pages, ...own]
  // Списки могли вырасти уже после публикации страницы. Проверяем до сборки HTML и поиска.
  for (const page of allPages) {
    const issue = recordListSizeIssue(page.content.blocks, records, page.record)
    if (issue) throw new Error(`Страница /${page.slug}/. ${issue.message}`)
  }
  return {
    /** Обычные страницы: разделы крошек, документы, страницы-окна */
    pages,
    /** Обычные и страницы записей: маршруты, sitemap.xml, карточки */
    allPages,
    bySlug,
    records,
    /** Куда может вести ссылка меню */
    links: allPages.map((page) => {
      const empty = new Set(emptyLists(page, records, ownH1))
      const ids = page.content.blocks.map((block) => block.id)
      return {
        slug: page.slug,
        blockIds: ids.filter((id) => !empty.has(id)),
        hiddenBlockIds: [...page.hiddenBlockIds, ...empty],
      }
    }),
    /**
     * По странице на каждый набор блоков: обычные и первая запись каждого типа — блоки у записей
     * типа общие. Для вопросов ко всему сайту: есть ли на нём форма
     */
    samples: [
      ...pages,
      ...new Map(own.toReversed().map((page) => [page.record?.type, page])).values(),
    ],
  }
}

const dated = <P extends SitePage>(page: P): P =>
  page.content.blocks.some((block) => block.type === 'record-list')
    ? { ...page, modifiedAt: null }
    : page

/**
 * Списки, в которых сейчас нет ни одной записи: на странице их нет вместе с якорем, и пункт меню вёл
 * бы в никуда. Список с главным заголовком страницы остаётся и пустым (RecordList)
 */
const emptyLists = (
  { content, record }: SitePage,
  records: RecordIndex,
  ownH1: ReadonlySet<string> | undefined,
) => {
  const main = mainHeadingBlock(content.blocks, ownH1)
  return content.blocks.flatMap((block) => {
    if (block.type !== 'record-list' || block === main) return []
    const listed = listedRecords(block.props as RecordListProps, records, record)
    return listed && listed.records.length > 0 ? [] : [block.id]
  })
}
