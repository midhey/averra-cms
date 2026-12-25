import type {
  LearnAccess,
  LearnCourseContent,
  LearnLessonAccess,
  LearnLessonContent,
  LearnPlacementBank,
  LearnReferenceContent,
  LearnRevisionContent,
  LearnUnitContent,
  LearnUnitRevisionContent,
} from '@averra/schema'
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
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'
import { sites } from './sites'
import { users } from './users'

// Learn: курсы, юниты, уроки, справочник, тест уровня и их история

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
