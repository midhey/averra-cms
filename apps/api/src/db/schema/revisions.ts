import type { PageContent } from '@averra/schema'
import { sql } from 'drizzle-orm'
import {
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'
import { pages, sites } from './sites'
import { apiTokens, users } from './users'

// История публикаций: страницы и общие настройки сайта

/**
 * Публикации общих настроек сайта: отдельная нумерация и последние 50 снимков у каждой сущности.
 * Публикация пишет снимок и чистит старые версии в своей транзакции
 */
export const siteRevisions = pgTable(
  'site_revisions',
  {
    id: uuid().primaryKey().defaultRandom(),
    siteId: uuid()
      .notNull()
      .references(() => sites.id, { onDelete: 'cascade' }),
    entity: text().$type<'header' | 'footer' | 'theme' | 'script'>().notNull(),
    version: integer().notNull(),
    content: jsonb().$type<Record<string, unknown>>().notNull(),
    publishedBy: uuid().references(() => users.id, { onDelete: 'set null' }),
    publishedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('site_revisions_entity_version_unique').on(
      table.siteId,
      table.entity,
      table.version,
    ),
    check('site_revisions_version_positive', sql`${table.version} > 0`),
    check(
      'site_revisions_entity_valid',
      sql`${table.entity} IN ('header', 'footer', 'theme', 'script')`,
    ),
  ],
)

/**
 * Снимок страницы при каждой публикации: что ушло на сайт, кто и когда. Пишет его публикация
 * в той же транзакции (sitesRepo.publish), а возврат версии в черновик историю не меняет
 */
export const pageRevisions = pgTable(
  'page_revisions',
  {
    id: uuid().primaryKey().defaultRandom(),
    siteId: uuid()
      .notNull()
      .references(() => sites.id, { onDelete: 'cascade' }),
    // История живёт, пока жива страница: новая страница с тем же адресом начинает с версии 1
    pageId: uuid()
      .notNull()
      .references(() => pages.id, { onDelete: 'cascade' }),
    // Номер публикации у страницы. Время двух быстрых публикаций может совпасть, номер — нет
    version: integer().notNull(),
    title: text().notNull(),
    content: jsonb().$type<PageContent>().notNull(),
    // Автор — ссылкой, имя берётся при чтении. Пусто у публикаций до истории и у демо-сайта
    publishedBy: uuid().references(() => users.id, { onDelete: 'set null' }),
    publishedByToken: uuid().references(() => apiTokens.id, { onDelete: 'set null' }),
    publishedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('page_revisions_page_version_unique').on(table.pageId, table.version),
    index('page_revisions_site_id_idx').on(table.siteId),
    check(
      'page_revisions_one_author',
      sql`${table.publishedBy} IS NULL OR ${table.publishedByToken} IS NULL`,
    ),
    check('page_revisions_version_positive', sql`${table.version} > 0`),
  ],
)
