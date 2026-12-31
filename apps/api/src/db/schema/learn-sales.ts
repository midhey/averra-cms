import type { LearnGrantAccess, LearnPaymentStatus, LearnReceiptMode } from '@averra/schema'
import { sql } from 'drizzle-orm'
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core'
import { learnCourses, learnLessons, learnUnits } from './learn-courses'
import { learnStudents } from './learn-students'
import { sites } from './sites'
import { users } from './users'

// Learn: доступы, товары, оплаты и приглашения учеников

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
    // Обещанный материал может уйти из модуля без изменения самого товара.
    checkoutUnit: text(),
    checkoutLesson: text(),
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
