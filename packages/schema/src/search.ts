import { z } from 'zod'
import { isInternalPath } from './url'

// Поиск по сайту: что рендерер кладёт в релиз и что API читает на /search. Договор двух приложений —
// в одном месте: разойдись они в имени файла или в метке, поиск молча открылся бы пустым

/** Адрес страницы поиска на сайте. Отдаёт её API (modules/search), а не статика */
export const SEARCH_SLUG = 'search'

/** Рамка страницы поиска в релизе: шапка, подвал и тема сайта без содержимого */
export const SEARCH_FRAME_PATH = '_averra/search'

/** Указатель поиска в релизе */
export const SEARCH_INDEX_FILE = '_averra/search.json'

/** Место содержимого в рамке: его пишет рендерер и заменяет API */
export const SEARCH_SLOT = '<div data-averra-search=""></div>'

/** Ключ обычных страниц в фильтре «Где искать»; у записей ключ — их тип */
export const SEARCH_PAGES_KEY = 'pages'

/** Сколько знаков текста страницы попадает в указатель: он целиком лежит в памяти API */
export const SEARCH_TEXT_MAX = 20_000

const SitePath = z.string().refine(isInternalPath, 'Нужен путь на этом сайте')

/** Страница сайта в указателе поиска */
export const SearchEntry = z.object({
  title: z.string(),
  href: SitePath,
  /** Что это: название типа записей или «Страница» */
  place: z.string(),
  /** Ключ для фильтра: тип записей или pages */
  in: z.string().min(1),
  /** Пара строк под заголовком */
  summary: z.string(),
  photo: z
    .object({
      /** Исходный формат: его откроет любой браузер */
      url: z.string(),
      webp: z.string().optional(),
      width: z.number().int().positive(),
      height: z.number().int().positive(),
    })
    .optional(),
  /** Видимый текст страницы по строкам */
  lines: z.array(z.string()),
})
export type SearchEntry = z.infer<typeof SearchEntry>

/**
 * Указатель поиска. Объекты не строгие: после отката API прочитает и указатель более новой версии,
 * незнакомые поля в нём просто пропадут
 */
export const SearchIndex = z.object({
  siteName: z.string(),
  /** Подпись главной в хлебных крошках */
  homeLabel: z.string(),
  /** Разделы для пустой выдачи: пункты меню, ведущие на страницы сайта */
  sections: z.array(z.object({ label: z.string(), href: SitePath })),
  /** Порядок важен: страницы записей по типам (в порядке меню сайта), потом обычные */
  entries: z.array(SearchEntry),
})
export type SearchIndex = z.infer<typeof SearchIndex>
