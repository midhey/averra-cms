import {
  collectMediaRefs,
  type KnownField,
  knownFields,
  knownRecordValues,
  type RecordContent,
  type RecordField,
  RecordFieldDef,
  readKnownFields,
} from '@averra/schema'
import { and, asc, eq, isNotNull, or, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import type { Db } from '../../db/client'
import { pages, records, recordTypes } from '../../db/schema'
import type { Tx } from '../../mail/outbox'

// Чтение типов и записей для всего API: снимок сайта, предпросмотр, ответы сайта, заявки, шапка,
// медиатека. Отдельно от modules/records, который их меняет: он зависит от модуля страниц (общие
// адреса), и чтение оттуда замкнуло бы круг

const section = alias(pages, 'section')
const template = alias(pages, 'template')

/**
 * Поля типа из базы. Поле, которого эта версия не понимает (записала более новая, а установку
 * откатили), пропускается одно: остальные работают
 */
export const readRecordFields = (stored: unknown): RecordField[] =>
  (Array.isArray(stored) ? stored : []).flatMap((field) => {
    const parsed = RecordFieldDef.safeParse(field)
    return parsed.success ? [parsed.data] : []
  })

/** Тип записей вместе с тем, от чего зависят страницы его записей */
export type StoredRecordType = {
  id: string
  key: string
  title: string
  accusative: string
  ownPages: boolean
  fields: RecordField[]
  /** Поля, значения которых могут лежать в записях, вместе с удалёнными */
  knownFields: KnownField[]
  updatedAt: Date
  section: { id: string; slug: string; title: string; publishedTitle: string | null } | null
  template: { id: string; slug: string; published: boolean; updatedAt: Date }
}

/** Типы сайта в порядке меню */
export async function recordTypesOf(db: Db | Tx, siteId: string): Promise<StoredRecordType[]> {
  const rows = await db
    .select({
      type: recordTypes,
      section: {
        id: section.id,
        slug: section.slug,
        title: section.title,
        publishedTitle: section.publishedTitle,
      },
      template: {
        id: template.id,
        slug: template.slug,
        published: isNotNull(template.published).mapWith(Boolean),
        updatedAt: template.updatedAt,
      },
    })
    .from(recordTypes)
    // Шаблон создаётся вместе с типом и живёт, пока он есть
    .innerJoin(template, eq(template.recordTypeId, recordTypes.id))
    .leftJoin(section, eq(section.id, recordTypes.sectionPageId))
    .where(eq(recordTypes.siteId, siteId))
    .orderBy(asc(recordTypes.position), asc(recordTypes.createdAt), asc(recordTypes.id))
  return rows.map(({ type, section, template }) => ({
    id: type.id,
    key: type.key,
    title: type.title,
    accusative: type.accusative,
    ownPages: type.ownPages,
    fields: readRecordFields(type.fields),
    knownFields: knownFields(readKnownFields(type.knownFields), readRecordFields(type.fields)),
    updatedAt: type.updatedAt,
    section,
    template,
  }))
}

/** Выходят ли страницы записей этого типа на сайт: нужны раздел и шаблон, и они опубликованы */
export const pagesLive = (type: Pick<StoredRecordType, 'ownPages' | 'section' | 'template'>) =>
  type.ownPages && type.section?.publishedTitle != null && type.template.published

/**
 * Порядок списка для строк, прочитанных под блокировкой: блокируют их по id, чтобы две перестановки
 * не ждали друг друга
 */
export function byPosition(
  a: { id: string; position: number; createdAt: Date },
  b: { id: string; position: number; createdAt: Date },
) {
  return (
    a.position - b.position ||
    a.createdAt.getTime() - b.createdAt.getTime() ||
    (a.id < b.id ? -1 : 1)
  )
}

/**
 * Записи с картинками в черновике или на сайте — для медиатеки: только в полях, которые у типа есть.
 * Картинку в значении удалённого поля человек убрать не может, поэтому удалить её она не мешает
 */
export async function recordsWithMedia(db: Db | Tx, siteId: string) {
  const has = (column: typeof records.draft | typeof records.published) =>
    sql`${column}::text like '%"mediaId"%'`
  const rows = await db
    .select({
      id: records.id,
      title: records.title,
      draft: records.draft,
      published: records.published,
      typeKey: recordTypes.key,
      typeTitle: recordTypes.title,
      fields: recordTypes.fields,
    })
    .from(records)
    .innerJoin(recordTypes, eq(recordTypes.id, records.typeId))
    .where(and(eq(records.siteId, siteId), or(has(records.draft), has(records.published))))
    .orderBy(asc(recordTypes.position), asc(records.position), asc(records.id))
  return rows.map(({ fields: stored, draft, published, ...row }) => {
    const fields = readRecordFields(stored)
    const mediaOf = (content: RecordContent | null) =>
      new Set(
        content
          ? collectMediaRefs({
              values: knownRecordValues(fields, content.values),
              seo: content.seo,
            }).map((ref) => ref.mediaId.toLowerCase())
          : [],
      )
    return { ...row, draft: mediaOf(draft), published: mediaOf(published) }
  })
}
