import type { LegacyTheme, PageContent } from '@averra/schema'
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
import { recordTypes } from './records'

// Сайт, его страницы и ссылки предпросмотра

export const sites = pgTable(
  'sites',
  {
    id: uuid().primaryKey().defaultRandom(),
    name: text().notNull(),
    // Опубликованная тема в прежнем формате (6 цветов, системные шрифты): её строго читает версия
    // до редактора тем, и после отката она соберёт сайт в тех же цветах. Пишется вместе с
    // themePublished. Новый код читает её, только если themePublished нет (сайт до шага 3.21)
    theme: jsonb().$type<LegacyTheme>().notNull(),
    // Тема сайта (схема Theme, читает readTheme): опубликованная — на сайте, черновик — на экране
    // «Тема». NULL у опубликованной — тема из theme; у черновика — такой же, как опубликованная
    themePublished: jsonb().$type<Record<string, unknown>>(),
    themeDraft: jsonb().$type<Record<string, unknown>>(),
    // Шапка сайта и меню (схема Header, читает readHeader): опубликованная — на сайте, черновик —
    // на экране «Шапка и подвал». NULL у опубликованной — шапки на сайте нет (сайты до шага 3.25
    // не меняются сами); у черновика — такой же, как опубликованная
    headerPublished: jsonb().$type<Record<string, unknown>>(),
    headerDraft: jsonb().$type<Record<string, unknown>>(),
    // Подвал сайта (схема Footer, читает readFooter): опубликованный и черновик, как у шапки.
    // NULL у опубликованного — на сайте прежняя полоса с политикой и «Настройками cookie»
    footerPublished: jsonb().$type<Record<string, unknown>>(),
    footerDraft: jsonb().$type<Record<string, unknown>>(),
    // Скрипт сайта (схема SiteScript, читает readSiteScript): свой JS владельца на каждой странице и
    // домены для CSP. Опубликованный — на сайте, черновик — на экране «Скрипт сайта». NULL у
    // опубликованного — скрипта нет; у черновика — такой же, как опубликованный
    scriptPublished: jsonb().$type<Record<string, unknown>>(),
    scriptDraft: jsonb().$type<Record<string, unknown>>(),
    // Устарело: адреса уведомлений о заявках живут в notification_recipients (модуль уведомлений,
    // миграция 0016 перенесла их туда). Колонку пишет модуль, пока прежняя версия API может
    // читать её при откате; удаляется вторым шагом
    leadRecipients: jsonb().$type<string[]>().notNull().default([]),
    // Сколько дней хранить заявки: в них персональные данные (152-ФЗ)
    leadRetentionDays: integer().notNull().default(180),
    // Слать ли посетителю подтверждение, что заявка получена (фиксированный текст). Новый сайт
    // создаётся с false (sites/repo.ts createSite); умолчание колонки осталось прежним, чтобы
    // не менять схему ради одной вставки
    leadConfirmation: boolean().notNull().default(true),
    // SEO и настройки сайта (раздел «SEO»): схема SiteSettings, читает readSiteSettings.
    // Пусто — значения по умолчанию, сайт открыт поисковикам (новый сайт установки — скрыт)
    settings: jsonb().$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check('sites_lead_retention_valid', sql`${table.leadRetentionDays} BETWEEN 7 AND 1825`),
    check('sites_lead_recipients_array', sql`jsonb_typeof(${table.leadRecipients}) = 'array'`),
    check('sites_settings_object', sql`jsonb_typeof(${table.settings}) = 'object'`),
    check(
      'sites_theme_published_object',
      sql`${table.themePublished} IS NULL OR jsonb_typeof(${table.themePublished}) = 'object'`,
    ),
    check(
      'sites_theme_draft_object',
      sql`${table.themeDraft} IS NULL OR jsonb_typeof(${table.themeDraft}) = 'object'`,
    ),
    check(
      'sites_header_published_object',
      sql`${table.headerPublished} IS NULL OR jsonb_typeof(${table.headerPublished}) = 'object'`,
    ),
    check(
      'sites_header_draft_object',
      sql`${table.headerDraft} IS NULL OR jsonb_typeof(${table.headerDraft}) = 'object'`,
    ),
    check(
      'sites_footer_published_object',
      sql`${table.footerPublished} IS NULL OR jsonb_typeof(${table.footerPublished}) = 'object'`,
    ),
    check(
      'sites_footer_draft_object',
      sql`${table.footerDraft} IS NULL OR jsonb_typeof(${table.footerDraft}) = 'object'`,
    ),
    check(
      'sites_script_published_object',
      sql`${table.scriptPublished} IS NULL OR jsonb_typeof(${table.scriptPublished}) = 'object'`,
    ),
    check(
      'sites_script_draft_object',
      sql`${table.scriptDraft} IS NULL OR jsonb_typeof(${table.scriptDraft}) = 'object'`,
    ),
  ],
)

/**
 * Прежние адреса страниц: посетитель и поисковик со старым адресом попадают на нынешний (301).
 * Строка ведёт на страницу, а не на адрес, — цепочек нет. Пишется, если страница была на сайте.
 * Удалили страницу — уходят и её прежние адреса
 */
export const pageMoves = pgTable(
  'page_moves',
  {
    siteId: uuid()
      .notNull()
      .references(() => sites.id, { onDelete: 'cascade' }),
    from: text().notNull(),
    pageId: uuid()
      .notNull()
      .references(() => pages.id, { onDelete: 'cascade' }),
    movedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.siteId, table.from] }),
    index('page_moves_page_id_idx').on(table.pageId),
  ],
)

export const previewLinks = pgTable(
  'preview_links',
  {
    id: uuid().primaryKey().defaultRandom(),
    siteId: uuid()
      .notNull()
      .references(() => sites.id, { onDelete: 'cascade' }),
    name: text().notNull(),
    tokenHash: text().notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    revokedAt: timestamp({ withTimezone: true }),
  },
  (table) => [index('preview_links_site_id_idx').on(table.siteId)],
)

export const pages = pgTable(
  'pages',
  {
    id: uuid().primaryKey().defaultRandom(),
    siteId: uuid()
      .notNull()
      .references(() => sites.id, { onDelete: 'cascade' }),
    slug: text().notNull(),
    title: text().notNull(),
    // Черновик правят в админке, а на сайт попадает только опубликованная копия
    draft: jsonb().$type<PageContent>().notNull(),
    published: jsonb().$type<PageContent>(),
    // Заголовок тоже версионируется: правка во вкладке не должна попасть на сайт до публикации
    publishedTitle: text(),
    publishedAt: timestamp({ withTimezone: true }),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    // Строка — шаблон страницы записи этого типа, а не страница сайта: адрес -<ключ типа>. Выборки
    // страниц шаблоны исключают (ordinaryPage в shared/pages.ts)
    recordTypeId: uuid().references((): AnyPgColumn => recordTypes.id, { onDelete: 'cascade' }),
  },
  (table) => [
    uniqueIndex('pages_site_slug_unique').on(table.siteId, table.slug),
    uniqueIndex('pages_record_type_unique').on(table.recordTypeId),
    // Опубликованная версия — это содержимое и заголовок вместе: без заголовка снимок
    // сайта не может отдать страницу, поэтому половинчатую публикацию не пускает база
    check(
      'pages_published_with_title',
      sql`(${table.published} IS NULL) = (${table.publishedTitle} IS NULL)`,
    ),
  ],
)
