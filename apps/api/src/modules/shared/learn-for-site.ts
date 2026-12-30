import type { LearnLanding, LearnMenuLinks } from '@averra/schema'
import type { Db } from '../../db/client'
import type { Tx } from '../../mail/outbox'

/**
 * Что Learn даёт сайту: ссылки кабинета для меню, оглавления курсов для блоков страниц и число
 * учеников для обзора. Модули сайта Learn не импортируют — эти функции им передаёт сборка (app.ts),
 * а собирает их learnForSite в modules/learn. null — Learn выключен или сайт не его
 */
export type LearnForSite = {
  /** db — чем читать: снимок сайта читает всё одной транзакцией */
  menu: (db: Db | Tx, siteId: string) => Promise<LearnMenuLinks | null>
  /** Без slugs — все опубликованные курсы */
  landing: (db: Db | Tx, siteId: string, slugs?: string[]) => Promise<LearnLanding | null>
  studentCount: (siteId: string) => Promise<number>
  /**
   * Страницы сайта перенесли: ссылки обучения на них (оферта, форма репетитора в курсах) — на новые
   * адреса. Зовётся в транзакции переноса; href меняет одну ссылку (siteLinkMover)
   */
  moveLinks: (tx: Tx, siteId: string, href: (link: string) => string) => Promise<void>
}
