import {
  type PageContent,
  type RecordIndex,
  recordIndex,
  recordPages,
  type SiteRecord,
  type SiteRecords,
  visibleBlocks,
} from '@averra/schema'

/** Страница сайта: обычная из снимка или страница записи, собранная из шаблона её типа */
export type SitePage = {
  slug: string
  title: string
  content: PageContent
  /** Блоки, которых на сайте нет: ссылка меню на них не выводится */
  hiddenBlockIds: string[]
  /** Версия страницы для форм (?v=); у записи — версия шаблона */
  publishedAt: string | null
  /** Когда менялась страница записи: запись или её шаблон, что позже — для sitemap.xml */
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
 * isAvailable — выводится ли блок: блока программы курса без опубликованного курса на сайте нет
 */
export function sitePages(
  stored: readonly StoredPage[],
  data: SiteRecords | null | undefined,
  isAvailable: (block: PageContent['blocks'][number]) => boolean,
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
  const pages: SitePage[] = stored.map((page) => ({
    ...page,
    ...settled(page.content as PageContent, page.hiddenBlockIds),
  }))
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
  const own: SitePage[] = recordPages(records).filter((page) => !bySlug.has(page.slug))
  for (const page of own) bySlug.set(page.slug, page)
  const allPages = [...pages, ...own]
  return {
    /** Обычные страницы: разделы крошек, документы, страницы-окна */
    pages,
    /** Обычные и страницы записей: маршруты, sitemap.xml, карточки */
    allPages,
    bySlug,
    records,
    /** Куда может вести ссылка меню */
    links: allPages.map(({ slug, content, hiddenBlockIds }) => ({
      slug,
      blockIds: content.blocks.map((block) => block.id),
      hiddenBlockIds,
    })),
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
