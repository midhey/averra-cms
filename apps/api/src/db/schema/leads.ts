import type { FormFieldType, LeadAttribution, LeadSource, LeadStatus } from '@averra/schema'
import { sql } from 'drizzle-orm'
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core'
import { records } from './records'
import { siteUsers } from './site-accounts'
import { pages, sites } from './sites'

// Заявки с форм сайта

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
    // Заявка со страницы записи: сама запись. Тогда page_id пуст — шаблон у всех записей один, и
    // адрес страницы читают от записи
    recordId: uuid().references(() => records.id, { onDelete: 'set null' }),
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
    // Отправил гость: такую заявку кабинет находит и по почте из формы. Пустой account_id об этом не
    // говорит — он пустеет и с удалением аккаунта. false — и у заявок, принятых до этой колонки, и у
    // тех, по чьему запросу не понять, вошёл ли человек (SESSION_FIELD)
    guest: boolean().notNull().default(false),
  },
  (table) => [
    index('leads_account_id_idx').on(table.accountId),
    index('leads_record_id_idx').on(table.recordId),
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
