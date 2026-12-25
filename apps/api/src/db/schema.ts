import type {
  FormFieldType,
  LeadAttribution,
  LeadSource,
  LeadStatus,
  LearnAccess,
  LearnAttempt,
  LearnAudioVoice,
  LearnCourseContent,
  LearnCourseDetails,
  LearnGrantAccess,
  LearnLessonAccess,
  LearnLessonContent,
  LearnPaymentStatus,
  LearnPlacementBank,
  LearnReceiptMode,
  LearnReferenceContent,
  LearnRevisionContent,
  LearnSrsCard,
  LearnStudentState,
  LearnUnitContent,
  LearnUnitRevisionContent,
  LegacyTheme,
  MediaFormat,
  MediaMimeType,
  PageContent,
  SiteBuildStatus,
} from '@averra/schema'
import { sql } from 'drizzle-orm'
import {
  bigint,
  boolean,
  check,
  doublePrecision,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'

// В коде поля в camelCase, в базе колонки в snake_case:
// casing задан в drizzle.config.ts и client.ts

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
  },
  (table) => [
    uniqueIndex('pages_site_slug_unique').on(table.siteId, table.slug),
    // Опубликованная версия — это содержимое и заголовок вместе: без заголовка снимок
    // сайта не может отдать страницу, поэтому половинчатую публикацию не пускает база
    check(
      'pages_published_with_title',
      sql`(${table.published} IS NULL) = (${table.publishedTitle} IS NULL)`,
    ),
  ],
)

// Пользователи админки. Таблицы users, sessions, accounts и verifications ведёт Better Auth:
// набор полей — его (см. auth/auth.ts), имена во множественном числе — наши (usePlural)

export const users = pgTable(
  'users',
  {
    id: uuid().primaryKey().defaultRandom(),
    name: text().notNull(),
    email: text().notNull().unique(),
    emailVerified: boolean().notNull().default(false),
    image: text(),
    // owner — вся админка; member — только сайты, куда его добавили (site_members)
    role: text({ enum: ['owner', 'member'] })
      .notNull()
      .default('member'),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    // Доступ отключён (участники в админке): вход не пускает (auth/auth.ts), сессий и строк
    // site_members у него нет. Better Auth этого поля не знает и не трогает
    disabledAt: timestamp({ withTimezone: true }),
    // Роль на сайте до отключения: вернуть доступ администратор сайта может только бывшему
    // редактору (members/routes.ts). Без CHECK: значения проверяет Zod, а откату колонка не мешает
    disabledRole: text({ enum: ['owner', 'editor', 'client'] }),
  },
  (table) => [check('users_role_valid', sql`${table.role} IN ('owner', 'member')`)],
)

export const sessions = pgTable(
  'sessions',
  {
    id: uuid().primaryKey().defaultRandom(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    token: text().notNull().unique(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    ipAddress: text(),
    userAgent: text(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
  },
  (table) => [index('sessions_user_id_idx').on(table.userId)],
)

export const accounts = pgTable(
  'accounts',
  {
    id: uuid().primaryKey().defaultRandom(),
    accountId: text().notNull(),
    providerId: text().notNull(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    accessToken: text(),
    refreshToken: text(),
    idToken: text(),
    accessTokenExpiresAt: timestamp({ withTimezone: true }),
    refreshTokenExpiresAt: timestamp({ withTimezone: true }),
    scope: text(),
    // Хеш пароля (у provider_id = 'credential'); сам пароль нигде не хранится
    password: text(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('accounts_user_id_idx').on(table.userId)],
)

export const verifications = pgTable(
  'verifications',
  {
    id: uuid().primaryKey().defaultRandom(),
    identifier: text().notNull(),
    value: text().notNull(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('verifications_identifier_idx').on(table.identifier)],
)

/** Доступ участника (users.role = member) к сайту. Владельцу записи не нужны: ему открыто всё */
export const siteMembers = pgTable(
  'site_members',
  {
    siteId: uuid()
      .notNull()
      .references(() => sites.id, { onDelete: 'cascade' }),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    // editor — редактор: страницы и картинки; client — администратор сайта (прежнее имя роли —
    // «Клиент», ключ не меняли ради отката): контент, SEO, заявки, шапка и подвал, редакторы
    role: text({ enum: ['editor', 'client'] }).notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.siteId, table.userId] }),
    index('site_members_user_id_idx').on(table.userId),
    check('site_members_role_valid', sql`${table.role} IN ('editor', 'client')`),
  ],
)

/**
 * Приглашения участников на сайт. Ссылка из письма несёт токен, а здесь только его SHA-256:
 * строка находится по id из токена, хеш сверяется за постоянное время (как у api_tokens).
 * Приглашение одноразовое: принятое, отозванное или истёкшее больше не работает
 */
export const userInvitations = pgTable(
  'user_invitations',
  {
    id: uuid().primaryKey().defaultRandom(),
    siteId: uuid()
      .notNull()
      .references(() => sites.id, { onDelete: 'cascade' }),
    // Кого пригласили: почта в нижнем регистре, как в users
    email: text().notNull(),
    role: text({ enum: ['editor', 'client'] }).notNull(),
    tokenHash: text().notNull(),
    // Кто пригласил. Удалили пользователя — приглашение остаётся, просто без автора
    invitedBy: uuid().references(() => users.id, { onDelete: 'set null' }),
    // Кто принял: новый пользователь или тот, кто уже был
    acceptedBy: uuid().references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    acceptedAt: timestamp({ withTimezone: true }),
    revokedAt: timestamp({ withTimezone: true }),
  },
  (table) => [
    index('user_invitations_site_id_idx').on(table.siteId),
    // У адреса на сайте одно открытое приглашение: новое отзывает прежнее (invitations/service.ts)
    uniqueIndex('user_invitations_open_unique')
      .on(table.siteId, table.email)
      .where(sql`${table.acceptedAt} IS NULL AND ${table.revokedAt} IS NULL`),
    check('user_invitations_role_valid', sql`${table.role} IN ('editor', 'client')`),
    check('user_invitations_email_lower', sql`${table.email} = lower(${table.email})`),
    check('user_invitations_expires_valid', sql`${table.expiresAt} > ${table.createdAt}`),
    // Принятое не отзывают, отозванное не принимают
    check(
      'user_invitations_one_outcome',
      sql`${table.acceptedAt} IS NULL OR ${table.revokedAt} IS NULL`,
    ),
  ],
)

/**
 * Токены API для MCP и других программ: права редактора на одном сайте.
 * Хранится только SHA-256 токена — сам токен показывается один раз при создании
 */
export const apiTokens = pgTable(
  'api_tokens',
  {
    id: uuid().primaryKey().defaultRandom(),
    siteId: uuid()
      .notNull()
      .references(() => sites.id, { onDelete: 'cascade' }),
    name: text().notNull(),
    tokenHash: text().notNull(),
    // Права токена сверх черновиков страниц (TokenRights в @averra/schema). Значение задаёт
    // выпуск (по умолчанию «только черновики»), DEFAULT — для вставок прежней версии API.
    // Черновики своих блоков: публикует определение всё равно только человек
    blocksDraft: boolean().notNull().default(false),
    // Старые токены и вставки прежней версии после отката нового права не получают
    designDraft: boolean().notNull().default(false),
    // Публикация страниц и «Собрать заново». Токены до этой колонки умели это всегда — миграция
    // 0023 оставила им право
    canPublish: boolean().notNull().default(false),
    // Удаление страниц и картинок медиатеки — так же
    canDelete: boolean().notNull().default(false),
    // У коннектора нет базовых прав токена редактора.
    learnAudio: boolean().notNull().default(false),
    // Кто выпустил. Удалили пользователя — токен остаётся, просто без автора
    createdBy: uuid().references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    lastUsedAt: timestamp({ withTimezone: true }),
    revokedAt: timestamp({ withTimezone: true }),
  },
  (table) => [index('api_tokens_site_id_idx').on(table.siteId)],
)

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

export const learnCourses = pgTable(
  'learn_courses',
  {
    id: uuid().primaryKey().defaultRandom(),
    siteId: uuid()
      .notNull()
      .references(() => sites.id, { onDelete: 'cascade' }),
    slug: text().notNull(),
    position: integer().notNull(),
    draft: jsonb().$type<LearnCourseContent>().notNull(),
    published: jsonb().$type<LearnCourseContent>(),
    version: integer().notNull().default(0),
  },
  (table) => [
    uniqueIndex('learn_courses_site_slug_unique').on(table.siteId, table.slug),
    unique('learn_courses_site_id_unique').on(table.siteId, table.id),
    // Обложка входит в снимок курса. По индексу проверяем её перед выдачей гостю.
    index('learn_courses_site_cover_idx')
      .on(table.siteId, sql`(${table.published}->>'coverMediaId')`)
      .where(sql`${table.published} IS NOT NULL`),
  ],
)

export const learnUnits = pgTable(
  'learn_units',
  {
    id: uuid().primaryKey().defaultRandom(),
    courseId: uuid()
      .notNull()
      .references(() => learnCourses.id, { onDelete: 'cascade' }),
    key: text().notNull(),
    position: integer().notNull(),
    access: text().$type<LearnAccess>().notNull().default('locked'),
    draftPosition: integer(),
    draftAccess: text().$type<LearnAccess>(),
    draft: jsonb().$type<LearnUnitContent>().notNull(),
    published: jsonb().$type<LearnUnitContent>(),
    version: integer().notNull().default(0),
    archivedAt: timestamp({ withTimezone: true }),
  },
  (table) => [
    uniqueIndex('learn_units_course_key_unique').on(table.courseId, table.key),
    unique('learn_units_course_id_unique').on(table.courseId, table.id),
    check('learn_units_access_valid', sql`${table.access} IN ('free', 'locked')`),
  ],
)

export const learnLessons = pgTable(
  'learn_lessons',
  {
    id: uuid().primaryKey().defaultRandom(),
    courseId: uuid().notNull(),
    unitId: uuid().notNull(),
    key: text().notNull(),
    position: integer().notNull(),
    // Пустое значение наследует доступ юнита, в том числе после изменения его доступа.
    access: text().$type<LearnAccess>(),
    draftPosition: integer(),
    draftAccess: text().$type<LearnLessonAccess>(),
    draft: jsonb().$type<LearnLessonContent>().notNull(),
    published: jsonb().$type<LearnLessonContent>(),
    version: integer().notNull().default(0),
    // Ревизия черновика: растёт при каждой записи draft. Редактор присылает ту, что видел, —
    // так вторая вкладка или токен MCP не затрут чужие правки молча
    draftRevision: integer().notNull().default(0),
    archivedAt: timestamp({ withTimezone: true }),
    // Подписи для оглавления и ключ справочника считает сама база при каждой записи published.
    // Иначе каждое чтение оглавления распаковывало JSON всех уроков (~20 КБ каждый) по три раза
    // на строку, а статья справочника — JSON всех уроков сайта. Путь записи и импорта прежний
    publishedTitle: text().generatedAlwaysAs(sql`published->>'title'`),
    publishedTopic: text().generatedAlwaysAs(sql`published->>'topic'`),
    hasVocabulary: boolean().generatedAlwaysAs(
      sql`coalesce(published->'blocks' @> '[{"type":"vocabulary"}]'::jsonb, false)`,
    ),
    grammarRef: text().generatedAlwaysAs(sql`published->>'grammarRef'`),
  },
  (table) => [
    foreignKey({
      name: 'learn_lessons_course_unit_fk',
      columns: [table.courseId, table.unitId],
      foreignColumns: [learnUnits.courseId, learnUnits.id],
    }).onDelete('cascade'),
    uniqueIndex('learn_lessons_course_key_unique').on(table.courseId, table.key),
    unique('learn_lessons_course_id_unique').on(table.courseId, table.id),
    index('learn_lessons_unit_id_idx').on(table.unitId),
    index('learn_lessons_grammar_ref_idx').on(table.grammarRef),
    check('learn_lessons_access_valid', sql`${table.access} IN ('free', 'locked')`),
  ],
)

export const learnRevisions = pgTable(
  'learn_revisions',
  {
    id: uuid().primaryKey().defaultRandom(),
    courseId: uuid()
      .notNull()
      .references(() => learnCourses.id, { onDelete: 'cascade' }),
    lessonId: uuid(),
    version: integer().notNull(),
    title: text().notNull(),
    content: jsonb().$type<LearnRevisionContent>().notNull(),
    publishedBy: uuid().references(() => users.id, { onDelete: 'set null' }),
    publishedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      name: 'learn_revisions_course_lesson_fk',
      columns: [table.courseId, table.lessonId],
      foreignColumns: [learnLessons.courseId, learnLessons.id],
    }).onDelete('cascade'),
    uniqueIndex('learn_revisions_course_version_unique')
      .on(table.courseId, table.version)
      .where(sql`${table.lessonId} IS NULL`),
    uniqueIndex('learn_revisions_lesson_version_unique').on(
      table.courseId,
      table.lessonId,
      table.version,
    ),
    check('learn_revisions_version_positive', sql`${table.version} > 0`),
  ],
)

export const learnReferenceArticles = pgTable(
  'learn_reference_articles',
  {
    id: uuid().primaryKey().defaultRandom(),
    siteId: uuid().notNull(),
    courseId: uuid().notNull(),
    key: text().notNull(),
    draft: jsonb().$type<LearnReferenceContent>().notNull(),
    published: jsonb().$type<LearnReferenceContent>(),
    version: integer().notNull().default(0),
    publishedAt: timestamp({ withTimezone: true }),
    updatedAt: timestamp({ withTimezone: true }),
  },
  (table) => [
    foreignKey({
      name: 'learn_reference_articles_site_course_fk',
      columns: [table.siteId, table.courseId],
      foreignColumns: [learnCourses.siteId, learnCourses.id],
    }).onDelete('cascade'),
    // Адрес справочника не содержит ключ курса.
    uniqueIndex('learn_reference_articles_site_key_unique').on(table.siteId, table.key),
    index('learn_reference_articles_course_id_idx').on(table.courseId),
  ],
)

export const learnPlacement = pgTable('learn_placement', {
  courseId: uuid()
    .primaryKey()
    .references(() => learnCourses.id, { onDelete: 'cascade' }),
  draft: jsonb().$type<LearnPlacementBank>().notNull(),
  published: jsonb().$type<LearnPlacementBank>(),
  // Число вопросов для оглавления — без распаковки банка на каждой строке урока
  publishedCount: integer().generatedAlwaysAs(
    sql`case when jsonb_typeof(published) = 'array' then jsonb_array_length(published) end`,
  ),
})

export const learnAudio = pgTable(
  'learn_audio',
  {
    siteId: uuid()
      .notNull()
      .references(() => sites.id, { onDelete: 'cascade' }),
    key: text().notNull(),
    phraseHash: text().notNull(),
    voice: text().$type<LearnAudioVoice>().notNull(),
    language: text().notNull(),
    speed: doublePrecision().notNull(),
    text: text().notNull(),
    file: text().notNull(),
    mimeType: text().$type<'audio/ogg' | 'audio/mpeg'>().notNull(),
    durationMs: integer().notNull(),
    bytes: integer().notNull(),
    uploadedByToken: uuid().references(() => apiTokens.id, { onDelete: 'set null' }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    // С какого дня запись не нужна ни черновикам, ни урокам, ни истории; чистка удаляет через срок
    unusedSince: timestamp({ withTimezone: true }),
  },
  (table) => [
    primaryKey({ columns: [table.siteId, table.key] }),
    index('learn_audio_phrase_idx').on(table.siteId, table.phraseHash),
    index('learn_audio_voice_idx').on(table.siteId, table.voice, table.speed),
    check('learn_audio_size_positive', sql`${table.durationMs} > 0 AND ${table.bytes} > 0`),
  ],
)

export const learnAudioPairings = pgTable(
  'learn_audio_pairings',
  {
    siteId: uuid()
      .primaryKey()
      .references(() => sites.id, { onDelete: 'cascade' }),
    codeHash: text().notNull(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    createdBy: uuid().references(() => users.id, { onDelete: 'set null' }),
  },
  (table) => [uniqueIndex('learn_audio_pairings_code_idx').on(table.codeHash)],
)

export const learnUnitRevisions = pgTable(
  'learn_unit_revisions',
  {
    id: uuid().primaryKey().defaultRandom(),
    unitId: uuid()
      .notNull()
      .references(() => learnUnits.id, { onDelete: 'cascade' }),
    version: integer().notNull(),
    title: text().notNull(),
    content: jsonb().$type<LearnUnitRevisionContent>().notNull(),
    publishedBy: uuid().references(() => users.id, { onDelete: 'set null' }),
    publishedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('learn_unit_revisions_unit_version_unique').on(table.unitId, table.version),
    check('learn_unit_revisions_version_positive', sql`${table.version} > 0`),
  ],
)

// Люди сайта: посетители, у которых есть аккаунт. Основная таблица общего механизма входа
// (modules/accounts): почта, имя и сессии — только здесь. Аддоны держат своё в своих таблицах и
// ссылаются сюда (learn_students.user_id). Сотрудники админки — отдельно, в users
export const siteUsers = pgTable(
  'site_users',
  {
    id: uuid().primaryKey().defaultRandom(),
    siteId: uuid()
      .notNull()
      .references(() => sites.id, { onDelete: 'cascade' }),
    email: text().notNull().unique(),
    name: text().notNull(),
    emailVerified: boolean().notNull().default(false),
    image: text(),
    // Согласие при регистрации в кабинете сайта. Пусто — человек пришёл из аддона (Learn) и
    // кабинетом не пользуется: у аддона своё согласие в своей таблице
    consentAt: timestamp({ withTimezone: true }),
    consentText: text(),
    consentPolicyUrl: text(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('site_users_site_id_idx').on(table.siteId)],
)

export const siteSessions = pgTable(
  'site_sessions',
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: uuid()
      .notNull()
      .references(() => siteUsers.id, { onDelete: 'cascade' }),
    token: text().notNull().unique(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    ipAddress: text(),
    userAgent: text(),
  },
  (table) => [
    index('site_sessions_user_id_idx').on(table.userId),
    index('site_sessions_expires_at_idx').on(table.expiresAt),
  ],
)

// Better Auth проверяет все свои модели при запуске. При входе по коду эта таблица пуста.
export const siteAccounts = pgTable(
  'site_accounts',
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: uuid()
      .notNull()
      .references(() => siteUsers.id, { onDelete: 'cascade' }),
    accountId: text().notNull(),
    providerId: text().notNull(),
    accessToken: text(),
    refreshToken: text(),
    idToken: text(),
    accessTokenExpiresAt: timestamp({ withTimezone: true }),
    refreshTokenExpiresAt: timestamp({ withTimezone: true }),
    scope: text(),
    password: text(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('site_accounts_user_id_idx').on(table.userId)],
)

// Коды входа и подтверждения почты: идентификатор и значение — без самого адреса и кода
export const siteVerifications = pgTable(
  'site_verifications',
  {
    id: uuid().primaryKey().defaultRandom(),
    identifier: text().notNull().unique(),
    value: text().notNull(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('site_verifications_expires_at_idx').on(table.expiresAt)],
)

// Ключи входа (passkey): открытая половина ключа с устройства человека. Отпечаток и закрытый ключ
// устройство не отдаёт. Имена полей — плагина passkey из Better Auth
export const sitePasskeys = pgTable(
  'site_passkeys',
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: uuid()
      .notNull()
      .references(() => siteUsers.id, { onDelete: 'cascade' }),
    name: text(),
    credentialID: text('credential_id').notNull().unique(),
    publicKey: text().notNull(),
    counter: bigint({ mode: 'number' }).notNull(),
    deviceType: text().notNull(),
    backedUp: boolean().notNull(),
    transports: text(),
    aaguid: text(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('site_passkeys_user_id_idx').on(table.userId)],
)

// Ученик — запись Learn о человеке сайта: согласие, последний визит, к ней привязаны прогресс,
// доступы и оплаты. Почта и имя — в site_users
export const learnStudents = pgTable(
  'learn_students',
  {
    id: uuid().primaryKey().defaultRandom(),
    siteId: uuid()
      .notNull()
      .references(() => sites.id, { onDelete: 'cascade' }),
    // Пусто только у записей прежней версии API, если на неё откатывались: новая пишет всегда
    userId: uuid()
      .unique('learn_students_user_id_unique')
      .references(() => siteUsers.id, { onDelete: 'cascade' }),
    consentAt: timestamp({ withTimezone: true }).notNull(),
    consentText: text().notNull(),
    consentPolicyUrl: text().notNull(),
    lastSeenAt: timestamp({ withTimezone: true }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    // Прежнее место почты и имени (до site_users). Код в них не пишет, а читает только у записей без
    // user_id: по почте находит ученика прежней версии при входе (student-auth.ts). Колонки удалим
    // вторым шагом, когда откат на версию без site_users станет не нужен
    legacyEmail: text('email').unique(),
    legacyName: text('name'),
    legacyEmailVerified: boolean('email_verified').notNull().default(false),
    legacyImage: text('image'),
  },
  (table) => [index('learn_students_site_id_idx').on(table.siteId)],
)

// learn_sessions, learn_accounts и learn_verifications — прежний вход Learn. Миграция перенесла их в
// site_*, код таблиц не касается; удалим вместе с колонками legacy* у learn_students
export const learnSessions = pgTable(
  'learn_sessions',
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: uuid()
      .notNull()
      .references(() => learnStudents.id, { onDelete: 'cascade' }),
    token: text().notNull().unique(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    ipAddress: text(),
    userAgent: text(),
  },
  (table) => [
    index('learn_sessions_user_id_idx').on(table.userId),
    index('learn_sessions_expires_at_idx').on(table.expiresAt),
  ],
)

export const learnAccounts = pgTable(
  'learn_accounts',
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: uuid()
      .notNull()
      .references(() => learnStudents.id, { onDelete: 'cascade' }),
    accountId: text().notNull(),
    providerId: text().notNull(),
    accessToken: text(),
    refreshToken: text(),
    idToken: text(),
    accessTokenExpiresAt: timestamp({ withTimezone: true }),
    refreshTokenExpiresAt: timestamp({ withTimezone: true }),
    scope: text(),
    password: text(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('learn_accounts_user_id_idx').on(table.userId)],
)

export const learnVerifications = pgTable(
  'learn_verifications',
  {
    id: uuid().primaryKey().defaultRandom(),
    identifier: text().notNull().unique(),
    value: text().notNull(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('learn_verifications_expires_at_idx').on(table.expiresAt)],
)

export const learnProgress = pgTable(
  'learn_progress',
  {
    studentId: uuid()
      .notNull()
      .references(() => learnStudents.id, { onDelete: 'cascade' }),
    lessonId: uuid()
      .notNull()
      .references(() => learnLessons.id, { onDelete: 'cascade' }),
    score: doublePrecision().notNull(),
    completedAt: text().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.studentId, table.lessonId] }),
    index('learn_progress_lesson_id_idx').on(table.lessonId),
    check('learn_progress_score_valid', sql`${table.score} BETWEEN 0 AND 1`),
  ],
)

export const learnAttempts = pgTable(
  'learn_attempts',
  {
    studentId: uuid()
      .notNull()
      .references(() => learnStudents.id, { onDelete: 'cascade' }),
    id: uuid().notNull(),
    lessonId: uuid()
      .notNull()
      .references(() => learnLessons.id, { onDelete: 'cascade' }),
    exercise: text().notNull(),
    answer: jsonb().$type<LearnAttempt['answer']>().notNull(),
    correct: boolean().notNull(),
    answeredAt: timestamp({ withTimezone: true }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.studentId, table.id] }),
    index('learn_attempts_lesson_id_idx').on(table.lessonId),
    index('learn_attempts_answered_at_idx').on(table.answeredAt),
    // «Где сейчас ученик» в списке учеников: последний ответ без чтения журнала. NULLS FIRST — как у
    // «order by … desc»: с другим порядком пустых Postgres индекс для сортировки не возьмёт
    index('learn_attempts_student_last_idx').on(
      table.studentId,
      table.answeredAt.desc().nullsFirst(),
      table.id,
    ),
    // «Трудные упражнения» в «Обзоре»: был ли у ученика ответ на это упражнение раньше
    index('learn_attempts_first_idx').on(
      table.studentId,
      table.lessonId,
      table.exercise,
      table.answeredAt,
    ),
  ],
)

export const learnVocab = pgTable(
  'learn_vocab',
  {
    studentId: uuid()
      .notNull()
      .references(() => learnStudents.id, { onDelete: 'cascade' }),
    key: text().notNull(),
    keyHash: text().notNull(),
    // Пустая карточка сохраняет отметку об удалении для устройств, которые ещё офлайн.
    card: jsonb().$type<LearnSrsCard>(),
    updatedAt: timestamp({ withTimezone: true }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.studentId, table.keyHash] })],
)

export const learnStats = pgTable('learn_stats', {
  studentId: uuid()
    .primaryKey()
    .references(() => learnStudents.id, { onDelete: 'cascade' }),
  stats: jsonb()
    .$type<Omit<LearnStudentState, 'version' | 'courses' | 'vocab' | 'name'>>()
    .notNull(),
  courses: jsonb().$type<Record<string, LearnCourseDetails>>().notNull().default({}),
  dailyGoalUpdatedAt: timestamp({ withTimezone: true }),
  nameUpdatedAt: timestamp({ withTimezone: true }),
})

// Отметка о применённом пакете отсекает повтор, пока устройство может прислать его снова. Срок и
// число отметок ограничены (learnSyncReceipts в progress-repo.ts): пакет создаётся на каждый ответ,
// и без чистки таблица растёт, пока жив аккаунт.
export const learnSyncBatches = pgTable(
  'learn_sync_batches',
  {
    studentId: uuid()
      .notNull()
      .references(() => learnStudents.id, { onDelete: 'cascade' }),
    id: uuid().notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.studentId, table.id] })],
)

export const learnAccess = pgTable(
  'learn_access',
  {
    id: uuid().primaryKey().defaultRandom(),
    studentId: uuid()
      .notNull()
      .references(() => learnStudents.id, { onDelete: 'cascade' }),
    courseId: uuid()
      .notNull()
      .references(() => learnCourses.id, { onDelete: 'cascade' }),
    unitId: uuid(),
    lessonId: uuid(),
    source: text().notNull().default('manual'),
    grantedBy: uuid().references(() => users.id, { onDelete: 'set null' }),
    grantedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp({ withTimezone: true }),
  },
  (table) => [
    unique('learn_access_target_unique')
      .on(table.studentId, table.courseId, table.unitId, table.lessonId, table.source)
      .nullsNotDistinct(),
    foreignKey({
      name: 'learn_access_course_unit_fk',
      columns: [table.courseId, table.unitId],
      foreignColumns: [learnUnits.courseId, learnUnits.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'learn_access_course_lesson_fk',
      columns: [table.courseId, table.lessonId],
      foreignColumns: [learnLessons.courseId, learnLessons.id],
    }).onDelete('cascade'),
    check('learn_access_single_target', sql`num_nonnulls(${table.unitId}, ${table.lessonId}) <= 1`),
  ],
)

// Отдельная выдача на модуль сохраняет смысл старых строк выдачи при откате API.
export const learnModuleAccess = pgTable(
  'learn_module_access',
  {
    id: uuid().primaryKey().defaultRandom(),
    studentId: uuid()
      .notNull()
      .references(() => learnStudents.id, { onDelete: 'cascade' }),
    courseId: uuid()
      .notNull()
      .references(() => learnCourses.id, { onDelete: 'cascade' }),
    moduleId: text().notNull(),
    grantedBy: uuid().references(() => users.id, { onDelete: 'set null' }),
    grantedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp({ withTimezone: true }),
  },
  (table) => [
    unique('learn_module_access_target_unique').on(table.studentId, table.courseId, table.moduleId),
    index('learn_module_access_course_idx').on(table.courseId),
  ],
)

// Старый API использует уникальность student/course/module в ON CONFLICT при ручной выдаче.
export const learnPaidModuleAccess = pgTable(
  'learn_paid_module_access',
  {
    id: uuid().primaryKey().defaultRandom(),
    studentId: uuid()
      .notNull()
      .references(() => learnStudents.id, { onDelete: 'cascade' }),
    courseId: uuid()
      .notNull()
      .references(() => learnCourses.id, { onDelete: 'cascade' }),
    moduleId: text().notNull(),
    grantedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp({ withTimezone: true }),
  },
  (table) => [
    unique('learn_paid_module_access_target_unique').on(
      table.studentId,
      table.courseId,
      table.moduleId,
    ),
    index('learn_paid_module_access_course_idx').on(table.courseId),
  ],
)

export const learnSalesSettings = pgTable('learn_sales_settings', {
  siteId: uuid()
    .primaryKey()
    .references(() => sites.id, { onDelete: 'cascade' }),
  offerPath: text(),
  receiptMode: text().$type<LearnReceiptMode>().notNull().default('manual'),
})

export const learnProducts = pgTable(
  'learn_products',
  {
    id: uuid().primaryKey().defaultRandom(),
    siteId: uuid()
      .notNull()
      .references(() => sites.id, { onDelete: 'cascade' }),
    courseId: uuid().notNull(),
    moduleId: text(),
    unitId: uuid(),
    title: text().notNull(),
    priceKopecks: integer().notNull(),
    durationDays: integer(),
    visible: boolean().notNull().default(true),
    position: integer().notNull().default(0),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    archivedAt: timestamp({ withTimezone: true }),
  },
  (table) => [
    index('learn_products_site_course_idx').on(table.siteId, table.courseId),
    check(
      'learn_products_single_target',
      sql`num_nonnulls(${table.moduleId}, ${table.unitId}) <= 1`,
    ),
    check('learn_products_price_positive', sql`${table.priceKopecks} > 0`),
    check('learn_products_duration_positive', sql`${table.durationDays} > 0`),
  ],
)

export const learnPayments = pgTable(
  'learn_payments',
  {
    id: uuid().primaryKey().defaultRandom(),
    siteId: uuid()
      .notNull()
      .references(() => sites.id, { onDelete: 'cascade' }),
    // При удалении аккаунта остаётся история расчётов без связи с учеником.
    studentId: uuid().references(() => learnStudents.id, { onDelete: 'set null' }),
    productId: uuid()
      .notNull()
      .references(() => learnProducts.id, { onDelete: 'cascade' }),
    courseId: uuid().notNull(),
    moduleId: text(),
    unitId: uuid(),
    title: text().notNull(),
    priceKopecks: integer().notNull(),
    durationDays: integer(),
    currency: text().notNull(),
    status: text().$type<LearnPaymentStatus>().notNull().default('pending'),
    provider: text().notNull(),
    providerPaymentId: text(),
    returnUrl: text().notNull(),
    confirmationUrl: text(),
    test: boolean(),
    method: text(),
    cancellationReason: text(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    lastCheckedAt: timestamp({ withTimezone: true }),
    paidAt: timestamp({ withTimezone: true }),
    refundedAt: timestamp({ withTimezone: true }),
    refundId: uuid(),
    providerRefundId: text(),
    refundRequestedAt: timestamp({ withTimezone: true }),
    refundStatus: text().$type<'pending' | 'canceled'>(),
    // Когда владельцу ушло письмо, что возврат не завершён за сутки: письмо одно на возврат
    refundNoticeAt: timestamp({ withTimezone: true }),
    accessId: uuid(),
    accessExpiresBefore: timestamp({ withTimezone: true }),
    receiptRegisteredAt: timestamp({ withTimezone: true }),
    receiptUrl: text(),
    receiptMarkedBy: uuid().references(() => users.id, { onDelete: 'set null' }),
  },
  (table) => [
    unique('learn_payments_provider_id_unique').on(table.provider, table.providerPaymentId),
    index('learn_payments_site_created_idx').on(table.siteId, table.createdAt),
    index('learn_payments_student_product_idx').on(table.studentId, table.productId),
    index('learn_payments_access_idx').on(table.accessId),
  ],
)

/**
 * Подтверждённые провайдером возвраты платежа, в том числе частичные из кабинета ЮKassa. Уникальный
 * ID возврата у провайдера не даёт посчитать повтор уведомления дважды. Платёж переходит в
 * `refunded` (и доступ снимается), только когда сумма возвратов достигает цены. Возвраты до этой
 * таблицы в ней не записаны: у таких платежей `refunded` означает полный возврат
 */
export const learnPaymentRefunds = pgTable(
  'learn_payment_refunds',
  {
    id: uuid().primaryKey().defaultRandom(),
    siteId: uuid()
      .notNull()
      .references(() => sites.id, { onDelete: 'cascade' }),
    paymentId: uuid()
      .notNull()
      .references(() => learnPayments.id, { onDelete: 'cascade' }),
    provider: text().notNull(),
    providerRefundId: text().notNull(),
    amountKopecks: integer().notNull(),
    succeededAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('learn_payment_refunds_provider_id_unique').on(table.provider, table.providerRefundId),
    index('learn_payment_refunds_payment_idx').on(table.paymentId),
    check('learn_payment_refunds_amount_positive', sql`${table.amountKopecks} > 0`),
  ],
)

// Аккаунт с согласием создаётся при первом входе, поэтому приглашение хранится отдельно.
export const learnInvitations = pgTable(
  'learn_invitations',
  {
    id: uuid().primaryKey().defaultRandom(),
    siteId: uuid()
      .notNull()
      .references(() => sites.id, { onDelete: 'cascade' }),
    email: text().notNull(),
    name: text().notNull(),
    grant: jsonb().$type<LearnGrantAccess>(),
    grantedBy: uuid().references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [unique('learn_invitations_site_email_unique').on(table.siteId, table.email)],
)

/** Значение поля в заявке так, как его видела форма: ключ, подпись, тип и что ввёл посетитель */
export type StoredLeadField = {
  name: string
  label: string
  type: FormFieldType
  value: string | boolean
}

/**
 * Заявки с форм сайта. Пишет их открытый приём (modules/leads) в той же транзакции,
 * что и письма о них. Подписи полей хранятся вместе со значениями: форму потом переименуют,
 * а заявка должна читаться так, как её видел посетитель. IP посетителя не храним (152-ФЗ):
 * для лимитов он живёт только в памяти процесса. Удаляются через lead_retention_days сайта
 */
export const leads = pgTable(
  'leads',
  {
    id: uuid().primaryKey().defaultRandom(),
    siteId: uuid()
      .notNull()
      .references(() => sites.id, { onDelete: 'cascade' }),
    // Страницу удалили — заявка остаётся, адрес страницы и id блока — в своих колонках
    pageId: uuid().references(() => pages.id, { onDelete: 'set null' }),
    pageSlug: text().notNull(),
    blockId: text().notNull(),
    // Откуда заявка: блок «Форма» на странице (block) или форма подвала (footer, blockId — ~footer)
    source: text().$type<LeadSource>().notNull().default('block'),
    formTitle: text().notNull(),
    attribution: jsonb().$type<Partial<LeadAttribution>>().notNull().default({}),
    data: jsonb().$type<StoredLeadField[]>().notNull(),
    // Размер data в байтах (UTF-8 JSON) — для дневного предела объёма: сумма по колонке, а не
    // распаковка jsonb всех заявок сайта за сутки на каждой отправке формы
    dataBytes: integer().notNull().default(0),
    // Согласие на обработку персональных данных: какой текст и какая политика были на странице,
    // какая версия страницы была опубликована и когда посетитель согласился
    consentText: text().notNull(),
    consentPolicyUrl: text().notNull(),
    pageVersion: integer(),
    consentedAt: timestamp({ withTimezone: true }).notNull(),
    status: text().$type<LeadStatus>().notNull().default('new'),
    processedAt: timestamp({ withTimezone: true }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    // Ключ отправки: скрипт сайта ставит его форме один раз на показ. Тот же ключ с тем же
    // содержимым (двойной клик, повтор после обрыва связи) — та же заявка, вторая не сохраняется
    // (modules/leads/service.ts). Без скрипта ключа нет — NULL
    submissionKey: text(),
    // Кто отправил, если был в кабинете: заявка видна ему там. Аккаунт удалили — заявка остаётся
    accountId: uuid().references(() => siteUsers.id, { onDelete: 'set null' }),
  },
  (table) => [
    index('leads_account_id_idx').on(table.accountId),
    index('leads_site_created_idx').on(table.siteId, table.createdAt),
    index('leads_created_at_idx').on(table.createdAt),
    index('leads_submission_key_idx').on(table.submissionKey),
    check('leads_status_valid', sql`${table.status} IN ('new', 'processed')`),
    check('leads_source_valid', sql`${table.source} IN ('block', 'footer')`),
    // Обработанная знает, когда её обработали, а новая не притворяется обработанной
    check(
      'leads_processed_at_valid',
      sql`(${table.status} = 'processed') = (${table.processedAt} IS NOT NULL)`,
    ),
    check('leads_data_array', sql`jsonb_typeof(${table.data}) = 'array'`),
  ],
)

/** Вариант картинки: какой файл лежит в хранилище и что в нём. Имя файла строит сервер */
export type StoredVariant = {
  format: MediaFormat
  width: number
  height: number
  /** Вес файла в байтах */
  size: number
  /** Имя файла в папке картинки: 480.avif. Из него и id строится ключ в хранилище */
  file: string
}

/**
 * Медиатека сайта. Файлы лежат в хранилище (src/media/storage.ts) по ключу из site_id, id
 * и имени варианта — пользовательский ввод в путь не попадает. Имя загруженного файла
 * хранится только для показа в админке
 */
export const media = pgTable(
  'media',
  {
    id: uuid().primaryKey().defaultRandom(),
    siteId: uuid()
      .notNull()
      .references(() => sites.id, { onDelete: 'cascade' }),
    originalName: text().notNull(),
    // Тип по содержимому файла, а не по расширению: растр определил sharp, SVG — очистка
    // (src/media/svg.ts). SVG хранится одним очищенным файлом image.svg
    mimeType: text().$type<MediaMimeType>().notNull(),
    // Размеры уже после поворота по EXIF — такими картинку видит человек
    width: integer().notNull(),
    height: integer().notNull(),
    // Вес загруженного файла в байтах
    size: integer().notNull(),
    variants: jsonb().$type<StoredVariant[]>().notNull(),
    // Чистый оригинал в полном размере: из него потом можно нарезать новые варианты
    originalFile: text().notNull(),
    uploadedBy: uuid().references(() => users.id, { onDelete: 'set null' }),
    uploadedByToken: uuid().references(() => apiTokens.id, { onDelete: 'set null' }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('media_site_id_idx').on(table.siteId),
    check(
      'media_mime_type_valid',
      sql`${table.mimeType} IN ('image/jpeg', 'image/png', 'image/webp', 'image/avif', 'image/svg+xml')`,
    ),
    check(
      'media_size_positive',
      sql`${table.width} > 0 AND ${table.height} > 0 AND ${table.size} > 0`,
    ),
    check('media_one_author', sql`${table.uploadedBy} IS NULL OR ${table.uploadedByToken} IS NULL`),
  ],
)

/** Состояние письма в очереди: ждёт, отправляется, отправлено, окончательно не отправлено */
const mailStatuses = ['pending', 'sending', 'sent', 'failed'] as const
export type MailStatusValue = (typeof mailStatuses)[number]

/**
 * Очередь писем (паттерн outbox). Письмо пишется сюда в той же транзакции, что и действие
 * (enqueueMail в src/mail/outbox.ts), а отправляет его обработчик с повторами. Данные письма
 * (data) живут только до отправки: у отправленного их нет, а у письма с одноразовой ссылкой
 * их нет и после неудачи. Сами строки удаляются через MAIL_RETENTION_DAYS
 */
export const mailOutbox = pgTable(
  'mail_outbox',
  {
    id: uuid().primaryKey().defaultRandom(),
    // Письма о заявках относятся к сайту, письма системы (сброс пароля) — нет
    siteId: uuid().references(() => sites.id, { onDelete: 'cascade' }),
    // Заявка, о которой письмо. Удалили заявку (руками или по сроку хранения) — уходят и письма
    // о ней: в неотправленных лежит копия её полей, в подтверждении — почта посетителя (152-ФЗ)
    leadId: uuid().references(() => leads.id, { onDelete: 'cascade' }),
    // Id шаблона из src/mail/templates. Данные проверены его схемой при постановке в очередь
    template: text().notNull(),
    // Данные шаблона. null — стёрты: письмо отправлено или в нём была одноразовая ссылка
    data: jsonb().$type<unknown>(),
    custom: jsonb().$type<unknown>(),
    recipient: text().notNull(),
    // Ящик, куда ведёт адрес (mailboxKey: нижний регистр, без метки «+», gmail без точек) —
    // по нему лимит «подтверждение не чаще раза в сутки на адрес» не обходится vasya+1@…
    recipientKey: text(),
    status: text().$type<MailStatusValue>().notNull().default('pending'),
    // Сколько раз письмо брали в отправку
    attempts: integer().notNull().default(0),
    // Сколько раз письмо ушло на сервер целиком, а приём не подтверждён: получатель мог его получить
    unconfirmedSends: integer().notNull().default(0),
    nextAttemptAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    // Аренда обработчика: пока она не истекла, письмо в статусе sending никто другой не берёт
    lockedUntil: timestamp({ withTimezone: true }),
    // Кто взял письмо: итог отправки записывается только с тем же claim_id
    claimId: uuid(),
    // Текст последней ошибки, без секретов
    lastError: text(),
    lastAttemptAt: timestamp({ withTimezone: true }),
    // Message-ID, который вернул провайдер
    messageId: text(),
    sentAt: timestamp({ withTimezone: true }),
    // Срок одноразовой ссылки в письме: позже письмо бессмысленно и не отправляется
    expiresAt: timestamp({ withTimezone: true }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('mail_outbox_due_idx').on(table.status, table.nextAttemptAt),
    index('mail_outbox_sent_at_idx').on(table.sentAt),
    index('mail_outbox_site_id_idx').on(table.siteId),
    index('mail_outbox_lead_id_idx').on(table.leadId),
    index('mail_outbox_recipient_key_idx').on(table.siteId, table.recipientKey, table.createdAt),
    check(
      'mail_outbox_status_valid',
      sql`${table.status} IN ('pending', 'sending', 'sent', 'failed')`,
    ),
    check('mail_outbox_attempts_valid', sql`${table.attempts} >= 0`),
    // Отправленное письмо всегда знает, когда ушло, а неотправленное — не притворяется ушедшим
    check(
      'mail_outbox_sent_at_valid',
      sql`(${table.status} = 'sent') = (${table.sentAt} IS NOT NULL)`,
    ),
    // Ждущему и отправляющемуся письму данные нужны, у отправленного их уже нет: секреты
    // и персональные данные лежат в базе не дольше, чем нужно для отправки
    check(
      'mail_outbox_data_lifetime',
      sql`(${table.status} IN ('pending', 'sending') AND ${table.data} IS NOT NULL) OR (${table.status} = 'sent' AND ${table.data} IS NULL) OR ${table.status} = 'failed'`,
    ),
  ],
)

/**
 * Настройки SMTP, которые владелец задаёт в админке (страница «Почта»). Строка с
 * site_id = NULL — на всю установку, она одна (уникальность с NULLS NOT DISTINCT).
 * Потом сюда лягут строки сайтов: свой SMTP у сайта для писем о заявках. SMTP из
 * окружения (SMTP_HOST…) главнее этой таблицы. Пароль — только зашифрованным
 * (src/crypto), и наружу он не отдаётся никогда (src/mail/settings.ts)
 */
export const mailSettings = pgTable(
  'mail_settings',
  {
    id: uuid().primaryKey().defaultRandom(),
    // Чьи настройки: NULL — вся установка. Пока код читает и пишет только эту строку
    siteId: uuid().references(() => sites.id, { onDelete: 'cascade' }),
    host: text().notNull(),
    port: integer().notNull(),
    security: text({ enum: ['tls', 'starttls'] }).notNull(),
    username: text().notNull(),
    // AES-256-GCM: v1.<версия ключа>.<iv>.<тег>.<шифротекст>. Формат держит CHECK ниже
    passwordEncrypted: text().notNull(),
    fromAddress: text().notNull(),
    fromName: text().notNull(),
    // Когда для этих настроек прошла проверка подключения. NULL — сохранены без проверки
    verifiedAt: timestamp({ withTimezone: true }),
    // Кто поменял последним. Удалили пользователя — настройки остаются
    updatedBy: uuid().references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    // Одна строка на установку (site_id NULL) и, потом, не больше одной на сайт
    unique('mail_settings_site_unique').on(table.siteId).nullsNotDistinct(),
    // Только TLS сразу на 465 или обязательный STARTTLS на 587: других режимов нет
    check(
      'mail_settings_mode_valid',
      sql`(${table.port} = 465 AND ${table.security} = 'tls') OR (${table.port} = 587 AND ${table.security} = 'starttls')`,
    ),
    // Пароль только зашифрованным: открытый пароль база не примет даже по ошибке в коде.
    // [.] — точка как символ: обратный слеш в шаблонной строке JS потерялся бы
    check(
      'mail_settings_password_sealed',
      sql`${table.passwordEncrypted} ~ '^v1[.][0-9a-f]{16}[.][A-Za-z0-9_-]{16}[.][A-Za-z0-9_-]{22}[.][A-Za-z0-9_-]+$'`,
    ),
  ],
)

/**
 * Журнал сборок сайта на сервере: после публикации API собирает статику в новую папку
 * релиза и подменяет ею текущую (src/publish). Строка — одна сборка: ждёт, идёт, готова или упала.
 * У сайта одновременно не больше одной ждущей сборки: повторная публикация, пока сборка ждёт,
 * новой не заводит (её подхватит та же). Хранятся последние сборки сайта (buildsRepo.prune)
 */
export const siteBuilds = pgTable(
  'site_builds',
  {
    id: uuid().primaryKey().defaultRandom(),
    siteId: uuid()
      .notNull()
      .references(() => sites.id, { onDelete: 'cascade' }),
    status: text().$type<SiteBuildStatus>().notNull().default('queued'),
    // Имя папки релиза, которую сборка сделала текущей. Только у готовой
    release: text(),
    // Почему упала: хвост вывода сборщика, без секретов (сборщику они не передаются)
    error: text(),
    // Пиковая память процесса сборки в байтах: хватает ли VPS (цель — 1–2 ГБ)
    peakRssBytes: bigint({ mode: 'number' }),
    // Что рендерер не вывел при удачной сборке (свой блок, шапка, подвал, скрипт) и почему: сборка
    // идёт дальше, и без этой записи блок пропадал бы с сайта молча. null — всё выведено
    warnings: jsonb().$type<string[]>(),
    requestedAt: timestamp({ withTimezone: true }).notNull(),
    startedAt: timestamp({ withTimezone: true }),
    finishedAt: timestamp({ withTimezone: true }),
  },
  (table) => [
    index('site_builds_site_requested_idx').on(table.siteId, table.requestedAt),
    check(
      'site_builds_status_valid',
      sql`${table.status} IN ('queued', 'running', 'succeeded', 'failed')`,
    ),
    // Готовая знает свой релиз, упавшая — причину, и обе — когда закончили
    check(
      'site_builds_result_valid',
      sql`(${table.status} = 'succeeded') = (${table.release} IS NOT NULL)
        AND (${table.status} = 'failed') = (${table.error} IS NOT NULL)
        AND (${table.status} IN ('succeeded', 'failed')) = (${table.finishedAt} IS NOT NULL)`,
    ),
    // Одна ждущая сборка на сайт: повторный запрос ждущую не плодит (и при гонке тоже)
    uniqueIndex('site_builds_one_queued').on(table.siteId).where(sql`${table.status} = 'queued'`),
  ],
)

/**
 * Каналы уведомлений установки (src/notifications/channels): включён ли канал, его открытые
 * настройки (имя бота, адрес прокси без пароля) и секрет — только зашифрованным (SecretBox, формат
 * держит CHECK). Строки нет — канал по умолчанию: почта включена, Telegram не настроен. Список
 * каналов не держит CHECK: новый канал — адаптер в коде, без миграции
 */
export const notificationChannels = pgTable(
  'notification_channels',
  {
    id: uuid().primaryKey().defaultRandom(),
    kind: text().notNull().unique(),
    enabled: boolean().notNull().default(true),
    // Открытые настройки по схеме адаптера: их видит админка
    settings: jsonb().$type<Record<string, unknown>>().notNull().default({}),
    // Секрет канала (у Telegram — токен бота и прокси): v1.<версия ключа>.<iv>.<тег>.<шифротекст>
    secretEncrypted: text(),
    updatedBy: uuid().references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check('notification_channels_settings_object', sql`jsonb_typeof(${table.settings}) = 'object'`),
    // Секрет только зашифрованным: открытый токен база не примет даже по ошибке в коде
    check(
      'notification_channels_secret_sealed',
      sql`${table.secretEncrypted} IS NULL OR ${table.secretEncrypted} ~ '^v1[.][0-9a-f]{16}[.][A-Za-z0-9_-]{16}[.][A-Za-z0-9_-]{22}[.][A-Za-z0-9_-]+$'`,
    ),
  ],
)

/**
 * Получатели уведомлений: адрес в канале (почта или chat id Telegram) и на какие события он
 * подписан. Аудитория — по site_id: сайт — уведомления о его заявках (их меняют владелец и
 * администратор сайта), NULL — служебные события установки (только владелец). Адрес в канале у
 * аудитории один
 */
export const notificationRecipients = pgTable(
  'notification_recipients',
  {
    id: uuid().primaryKey().defaultRandom(),
    siteId: uuid().references(() => sites.id, { onDelete: 'cascade' }),
    channel: text().notNull(),
    address: text().notNull(),
    // Как показать получателя: название чата или имя в Telegram. У почты — нет
    label: text(),
    // Id событий из src/notifications/events.ts
    events: jsonb().$type<string[]>().notNull().default([]),
    createdBy: uuid().references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('notification_recipients_address_unique')
      .on(table.siteId, table.channel, table.address)
      .nullsNotDistinct(),
    check('notification_recipients_events_array', sql`jsonb_typeof(${table.events}) = 'array'`),
  ],
)

/**
 * Одноразовые коды привязки чата Telegram. В ссылке t.me/<бот>?start=<код> — сам код, здесь —
 * его SHA-256. Код живёт недолго, работает один раз и привязывает чат только к своей аудитории
 */
export const notificationLinkCodes = pgTable(
  'notification_link_codes',
  {
    id: uuid().primaryKey().defaultRandom(),
    codeHash: text().notNull().unique(),
    channel: text().notNull(),
    // Аудитория, как у notification_recipients: сайт — заявки, NULL — служебные
    siteId: uuid().references(() => sites.id, { onDelete: 'cascade' }),
    createdBy: uuid().references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    usedAt: timestamp({ withTimezone: true }),
    // Какой чат привязали этим кодом
    recipientId: uuid().references(() => notificationRecipients.id, { onDelete: 'set null' }),
  },
  (table) => [
    index('notification_link_codes_expires_idx').on(table.expiresAt),
    check('notification_link_codes_expires_valid', sql`${table.expiresAt} > ${table.createdAt}`),
  ],
)

/** Состояние сообщения в очереди уведомлений — как у писем */
export type NotificationStatusValue = 'pending' | 'sending' | 'sent' | 'failed'

/**
 * Очередь уведомлений каналов, кроме почты (у почты своя mail_outbox — туда её адаптер и ставит
 * письма). Сообщение пишется в той же транзакции, что и событие (заявка), а отправляет его
 * обработчик с повторами. Данные события (data) живут только до отправки или окончательной
 * неудачи, строки удаляются через MAIL_RETENTION_DAYS, уведомления о заявке — вместе с ней
 */
export const notificationOutbox = pgTable(
  'notification_outbox',
  {
    id: uuid().primaryKey().defaultRandom(),
    siteId: uuid().references(() => sites.id, { onDelete: 'cascade' }),
    leadId: uuid().references(() => leads.id, { onDelete: 'cascade' }),
    // Получатель из настроек. Отвязали — ждущие сообщения ему удаляются при отвязке
    recipientId: uuid().references(() => notificationRecipients.id, { onDelete: 'set null' }),
    channel: text().notNull(),
    // Куда: chat id. Копия адреса — сообщение о смене получателей уходит и отвязанному чату
    address: text().notNull(),
    event: text().notNull(),
    data: jsonb().$type<unknown>(),
    status: text().$type<NotificationStatusValue>().notNull().default('pending'),
    attempts: integer().notNull().default(0),
    nextAttemptAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    lockedUntil: timestamp({ withTimezone: true }),
    claimId: uuid(),
    // Текст последней ошибки, без секретов
    lastError: text(),
    lastAttemptAt: timestamp({ withTimezone: true }),
    // Id сообщения, который вернул канал
    messageId: text(),
    sentAt: timestamp({ withTimezone: true }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('notification_outbox_due_idx').on(table.status, table.nextAttemptAt),
    index('notification_outbox_lead_id_idx').on(table.leadId),
    index('notification_outbox_site_id_idx').on(table.siteId),
    index('notification_outbox_recipient_id_idx').on(table.recipientId),
    check(
      'notification_outbox_status_valid',
      sql`${table.status} IN ('pending', 'sending', 'sent', 'failed')`,
    ),
    check('notification_outbox_attempts_valid', sql`${table.attempts} >= 0`),
    check(
      'notification_outbox_sent_at_valid',
      sql`(${table.status} = 'sent') = (${table.sentAt} IS NOT NULL)`,
    ),
    // Данные нужны, пока сообщение ждёт; ушло или окончательно не ушло — их нет
    check(
      'notification_outbox_data_lifetime',
      sql`(${table.status} IN ('pending', 'sending')) = (${table.data} IS NOT NULL)`,
    ),
  ],
)

/**
 * Служебные проблемы, о которых уже уведомили (src/notifications/watch.ts): ключ проблемы
 * и когда она появилась. Уведомление уходит на переходе «нет → есть» и «есть → нет», а не на
 * каждом круге — и не повторяется после перезапуска API
 */
export const notificationWatch = pgTable('notification_watch', {
  key: text().primaryKey(),
  event: text().notNull(),
  // Данные события на момент появления: из них — сообщение «снова в порядке». Без персональных
  // данных: имя диска, название сайта, причина сбоя
  data: jsonb().$type<Record<string, unknown>>().notNull().default({}),
  raisedAt: timestamp({ withTimezone: true }).notNull(),
})

/**
 * Свои блоки сайта (раздел «Свои блоки» админки): определение — поля, шаблон Liquid и CSS — по
 * схеме CustomBlockDraft. Черновик правит владелец, на сайт и в редактор страниц попадает только
 * опубликованное. Ключ не меняется: по нему (custom:<ключ>) блоки страниц находят определение.
 * Обновление Averra эти строки не трогает — свои блоки живут в базе установки, а не в образе
 */
export const customBlocks = pgTable(
  'custom_blocks',
  {
    id: uuid().primaryKey().defaultRandom(),
    siteId: uuid()
      .notNull()
      .references(() => sites.id, { onDelete: 'cascade' }),
    key: text().notNull(),
    draft: jsonb().$type<Record<string, unknown>>().notNull(),
    // NULL — блок ещё не публиковали: на страницу его не поставить
    published: jsonb().$type<Record<string, unknown>>(),
    // Скрипт блока — отдельно от определения (draft, published): прежняя версия после отката читает
    // определение без него (оно строгое) и выводит блок без скрипта, а не теряет его. '' — нет
    scriptDraft: text().notNull().default(''),
    scriptPublished: text().notNull().default(''),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    publishedAt: timestamp({ withTimezone: true }),
  },
  (table) => [
    uniqueIndex('custom_blocks_site_key_unique').on(table.siteId, table.key),
    check('custom_blocks_draft_object', sql`jsonb_typeof(${table.draft}) = 'object'`),
    check(
      'custom_blocks_published_object',
      sql`${table.published} IS NULL OR jsonb_typeof(${table.published}) = 'object'`,
    ),
    check(
      'custom_blocks_published_at',
      sql`(${table.published} IS NULL) = (${table.publishedAt} IS NULL)`,
    ),
  ],
)

/**
 * История публикаций своего блока: что ушло на сайт, кто и когда. Пишет её публикация в той же
 * транзакции, возврат версии в черновик историю не меняет — как у страниц
 */
export const customBlockRevisions = pgTable(
  'custom_block_revisions',
  {
    id: uuid().primaryKey().defaultRandom(),
    siteId: uuid()
      .notNull()
      .references(() => sites.id, { onDelete: 'cascade' }),
    blockId: uuid()
      .notNull()
      .references(() => customBlocks.id, { onDelete: 'cascade' }),
    version: integer().notNull(),
    definition: jsonb().$type<Record<string, unknown>>().notNull(),
    publishedBy: uuid().references(() => users.id, { onDelete: 'set null' }),
    publishedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('custom_block_revisions_block_version_unique').on(table.blockId, table.version),
    index('custom_block_revisions_site_id_idx').on(table.siteId),
    check('custom_block_revisions_version_positive', sql`${table.version} > 0`),
  ],
)

/** Текст без данных письма: NULL site_id — служебные шаблоны всей установки */
export const mailTemplateTexts = pgTable(
  'mail_templates',
  {
    id: uuid().primaryKey().defaultRandom(),
    siteId: uuid().references(() => sites.id, { onDelete: 'cascade' }),
    template: text().notNull(),
    draft: jsonb().$type<import('@averra/schema').MailTemplateText>(),
    draftUpdatedAt: timestamp({ withTimezone: true }),
    draftUpdatedBy: text(),
    published: jsonb().$type<import('@averra/schema').MailTemplateText>(),
    publishedAt: timestamp({ withTimezone: true }),
    publishedBy: text(),
  },
  (table) => [
    unique('mail_templates_scope_template_unique')
      .on(table.siteId, table.template)
      .nullsNotDistinct(),
  ],
)
