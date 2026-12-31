import type {
  LearnAttempt,
  LearnCourseDetails,
  LearnSrsCard,
  LearnStudentState,
} from '@averra/schema'
import { sql } from 'drizzle-orm'
import {
  boolean,
  check,
  doublePrecision,
  index,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core'
import { learnLessons } from './learn-courses'
import { siteUsers } from './site-accounts'
import { sites } from './sites'

// Learn: ученики и их учёба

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
    passedAt: text(),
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
