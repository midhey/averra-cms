import type { KnownField, RecordContent, RecordField } from '@averra/schema'
import { sql } from 'drizzle-orm'
import {
  type AnyPgColumn,
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'
import { pages, sites } from './sites'

// Записи: типы («Услуги», «Портфолио», свои), сами записи и их прежние адреса. Шаблон страницы
// записи — обычная строка pages с record_type_id: у него те же черновик, публикация и история

export const recordTypes = pgTable(
  'record_types',
  {
    id: uuid().primaryKey().defaultRandom(),
    siteId: uuid()
      .notNull()
      .references(() => sites.id, { onDelete: 'cascade' }),
    // Не меняется: по ключу тип находят блоки и поля-связи
    key: text().notNull(),
    title: text().notNull(),
    // Слово для «Добавить…»: «услугу»
    accusative: text().notNull(),
    // Страница раздела: с её адреса начинаются адреса записей. NULL — раздела и адресов нет.
    // Страницу с записями внутри удалить не даёт API, без записей привязка просто снимается
    sectionPageId: uuid().references((): AnyPgColumn => pages.id, { onDelete: 'set null' }),
    ownPages: boolean().notNull().default(true),
    // Поля типа (схема RecordFields, читает shared/stored-records.ts)
    fields: jsonb().$type<RecordField[]>().notNull().default([]),
    // Все поля, которые у типа были, пока у него есть записи, — ключ, вид и название: значения
    // удалённых лежат в записях, и ключ нельзя вернуть полю другого вида (knownFields)
    knownFields: jsonb().$type<KnownField[]>().notNull().default([]),
    position: integer().notNull().default(0),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('record_types_site_key_unique').on(table.siteId, table.key),
    // Одна страница — раздел одного типа: иначе непонятно, чьи записи у неё внутри
    uniqueIndex('record_types_section_page_unique').on(table.sectionPageId),
    check('record_types_fields_array', sql`jsonb_typeof(${table.fields}) = 'array'`),
  ],
)

export const records = pgTable(
  'records',
  {
    id: uuid().primaryKey().defaultRandom(),
    siteId: uuid()
      .notNull()
      .references(() => sites.id, { onDelete: 'cascade' }),
    typeId: uuid()
      .notNull()
      .references(() => recordTypes.id, { onDelete: 'cascade' }),
    // Своя часть адреса; полный — вместе с адресом страницы раздела
    slug: text().notNull(),
    title: text().notNull(),
    // Значения полей и SEO. Здесь же лежат значения полей, которые у типа удалили
    draft: jsonb().$type<RecordContent>().notNull(),
    published: jsonb().$type<RecordContent>(),
    publishedTitle: text(),
    publishedAt: timestamp({ withTimezone: true }),
    // Порядок в списке админки и на сайте. Пропуски и повторы не мешают: второй ключ — время
    position: integer().notNull().default(0),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('records_type_slug_unique').on(table.typeId, table.slug),
    index('records_site_id_idx').on(table.siteId),
    check(
      'records_published_with_title',
      sql`(${table.published} IS NULL) = (${table.publishedTitle} IS NULL)`,
    ),
  ],
)

/**
 * Прежние полные адреса записей, как page_moves у страниц. Строка ведёт на саму запись: сменится
 * адрес раздела — ответ всё равно нынешний адрес. Бывает здесь и нынешний адрес записи, ушедшей с
 * сайта (rememberRecordAddresses в sites/move.ts)
 */
export const recordMoves = pgTable(
  'record_moves',
  {
    siteId: uuid()
      .notNull()
      .references(() => sites.id, { onDelete: 'cascade' }),
    from: text().notNull(),
    recordId: uuid()
      .notNull()
      .references(() => records.id, { onDelete: 'cascade' }),
    movedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.siteId, table.from] }),
    index('record_moves_record_id_idx').on(table.recordId),
  ],
)
