import { sql } from 'drizzle-orm'
import {
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core'
import { leads } from './leads'
import { sites } from './sites'
import { users } from './users'

// Почта: очередь писем, настройки SMTP, тексты шаблонов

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
