import { bigint, boolean, index, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import { sites } from './sites'

// Аккаунты посетителей сайта: общий вход кабинета и аддонов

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
    // Регистрация в приложении сайта может закончиться раньше, чем жизнь самого аккаунта.
    registrationId: uuid(),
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
