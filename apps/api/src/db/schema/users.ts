import { sql } from 'drizzle-orm'
import {
  boolean,
  check,
  index,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'
import { sites } from './sites'

// Люди админки и их доступ: пользователи, сессии, роли на сайте, приглашения, токены API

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
