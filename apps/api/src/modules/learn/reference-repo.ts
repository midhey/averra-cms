import {
  draftVersion,
  type LearnReferenceArticle,
  type LearnReferenceContent,
} from '@averra/schema'
import { and, asc, eq, inArray, isNotNull, or, type SQL, sql } from 'drizzle-orm'
import type { Db } from '../../db/client'
import { learnReferenceArticles as articles, learnCourses, learnPlacement } from '../../db/schema'
import { courseIs } from './repo'

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]

const ownsArticle = and(
  eq(articles.courseId, learnCourses.id),
  eq(articles.siteId, learnCourses.siteId),
)
const isPublic = and(isNotNull(articles.published), isNotNull(learnCourses.published))
const publishedSummary = {
  key: articles.key,
  title: sql<string>`${articles.published}->>'title'`,
  level: sql<string>`${articles.published}->>'level'`,
  description: sql<string>`${articles.published}->>'description'`,
  example: sql<string | null>`${articles.published}->'sections'->0->'examples'->0->>0`,
  // «3 раздела · 6 заданий» на карточке оглавления
  sections: sql<number>`coalesce(jsonb_array_length(${articles.published}->'sections'), 0)`.mapWith(
    Number,
  ),
  tasks: sql<number>`coalesce(jsonb_array_length(${articles.published}->'quiz'), 0)`.mapWith(
    Number,
  ),
  courseSlug: learnCourses.slug,
  courseTitle: sql<string>`${learnCourses.published}->>'title'`,
  publishedAt: articles.publishedAt,
}

function changedAt(changed: SQL) {
  return sql`case when ${changed} then now() else ${articles.updatedAt} end`
}

function publishedSnapshot(content: SQL | typeof articles.draft) {
  const changed = sql`${articles.published} is distinct from ${content}`
  return {
    published: content,
    version: sql`${articles.version} + case when ${changed} then 1 else 0 end`,
    publishedAt: sql`case when ${changed} then now() else ${articles.publishedAt} end`,
  }
}

export async function importReferenceArticles(
  tx: Tx,
  siteId: string,
  courseId: string,
  source: readonly LearnReferenceArticle[],
) {
  if (source.length === 0) return
  const rows = await tx
    .insert(articles)
    .values(
      source.map(({ slug: key, ...content }) => ({
        siteId,
        courseId,
        key,
        draft: content,
        published: content,
        version: 1,
        publishedAt: sql`now()`,
        updatedAt: sql`now()`,
      })),
    )
    .onConflictDoUpdate({
      target: [articles.siteId, articles.key],
      set: {
        draft: sql`excluded.draft`,
        ...publishedSnapshot(sql`excluded.published`),
        updatedAt: changedAt(sql`
          ${articles.draft} is distinct from excluded.draft or
          ${articles.published} is distinct from excluded.published
        `),
      },
      setWhere: eq(articles.courseId, courseId),
    })
    .returning({ key: articles.key })
  // Попытка занять ключ другого курса откатывает весь импорт.
  if (rows.length !== source.length) {
    const saved = new Set(rows.map(({ key }) => key))
    const taken = source.filter(({ slug }) => !saved.has(slug)).map(({ slug }) => slug)
    throw new Error(`Ключи статей уже заняты другим курсом: ${taken.join(', ')}`)
  }
}

export function learnReferenceRepo(db: Db) {
  const courseIdOf = (siteId: string, slug: string) =>
    db.select({ id: learnCourses.id }).from(learnCourses).where(courseIs(siteId, slug))
  const inCourse = (siteId: string, slug: string, key: string) =>
    and(
      eq(articles.siteId, siteId),
      eq(articles.key, key),
      eq(articles.courseId, courseIdOf(siteId, slug)),
    )

  return {
    async listPublished(
      siteId: string,
      {
        courseSlug,
        relatedKeys = [],
      }: {
        courseSlug?: string
        relatedKeys?: string[]
      } = {},
    ) {
      // Номер связанной карточки берётся из её курса, включая ссылки между курсами.
      const relatedCourses = relatedKeys.length
        ? db
            .select({ id: articles.courseId })
            .from(articles)
            .where(
              and(
                eq(articles.siteId, siteId),
                isNotNull(articles.published),
                inArray(articles.key, relatedKeys),
              ),
            )
        : undefined
      return db
        .select(publishedSummary)
        .from(articles)
        .innerJoin(learnCourses, ownsArticle)
        .where(
          and(
            eq(articles.siteId, siteId),
            isPublic,
            courseSlug
              ? or(
                  eq(learnCourses.slug, courseSlug),
                  relatedCourses && inArray(learnCourses.id, relatedCourses),
                )
              : undefined,
          ),
        )
        .orderBy(asc(learnCourses.position), asc(learnCourses.slug), asc(articles.key))
    },

    async publishedArticle(siteId: string, key: string) {
      const [row] = await db
        .select({
          key: articles.key,
          content: articles.published,
          courseSlug: learnCourses.slug,
          courseTitle: publishedSummary.courseTitle,
          hasPlacement: isNotNull(learnPlacement.published).mapWith(Boolean),
          publishedAt: articles.publishedAt,
        })
        .from(articles)
        .innerJoin(learnCourses, ownsArticle)
        .leftJoin(learnPlacement, eq(learnPlacement.courseId, learnCourses.id))
        .where(and(eq(articles.siteId, siteId), eq(articles.key, key), isPublic))
      return row?.content ? { ...row, content: row.content } : undefined
    },

    async publishedKey(siteId: string, key: string) {
      const [row] = await db
        .select({ key: articles.key })
        .from(articles)
        .innerJoin(learnCourses, ownsArticle)
        .where(and(eq(articles.siteId, siteId), eq(articles.key, key), isPublic))
      return row?.key
    },

    async adminList(siteId: string, slug: string) {
      const rows = await db
        .select({
          key: articles.key,
          title: sql<string>`${articles.draft}->>'title'`,
          level: sql<string>`${articles.draft}->>'level'`,
          published: isNotNull(articles.published).mapWith(Boolean),
          changed: sql<boolean>`${articles.draft} is distinct from ${articles.published}`.mapWith(
            Boolean,
          ),
          coursePublished: isNotNull(learnCourses.published).mapWith(Boolean),
          updatedAt: articles.updatedAt,
          publishedAt: articles.publishedAt,
        })
        .from(learnCourses)
        .leftJoin(articles, ownsArticle)
        .where(courseIs(siteId, slug))
        .orderBy(
          asc(sql`${articles.draft}->>'level'`),
          asc(sql`${articles.draft}->>'title'`),
          asc(articles.key),
        )
      if (rows.length === 0) return undefined
      return rows.flatMap(({ key, updatedAt, publishedAt, ...row }) =>
        key ? [{ ...row, key, updatedAt: updatedAt ?? publishedAt }] : [],
      )
    },

    /** Статья для редактора и MCP: черновик, опубликованное и версия черновика */
    async adminArticle(siteId: string, slug: string, key: string) {
      const [row] = await db
        .select({ key: articles.key, draft: articles.draft, published: articles.published })
        .from(articles)
        .where(inCourse(siteId, slug, key))
      return row && { ...row, version: draftVersion(row.draft) }
    },

    async createDraft(siteId: string, slug: string, key: string, draft: LearnReferenceContent) {
      const [course] = await courseIdOf(siteId, slug)
      if (!course) return 'missing'
      const [row] = await db
        .insert(articles)
        .values({ siteId, courseId: course.id, key, draft, updatedAt: sql`now()` })
        .onConflictDoNothing({ target: [articles.siteId, articles.key] })
        .returning({ key: articles.key })
      return row ? 'created' : 'taken'
    },

    /**
     * version — версия черновика, от которой шли правки: другая — 'changed', ничего не записано.
     * Строка статьи заблокирована между сверкой и записью
     */
    saveDraft(
      siteId: string,
      slug: string,
      key: string,
      draft: LearnReferenceContent,
      version?: string,
    ) {
      return db.transaction(async (tx) => {
        const [current] = await tx
          .select({ draft: articles.draft })
          .from(articles)
          .where(inCourse(siteId, slug, key))
          .for('update')
        if (!current) return undefined
        if (version !== undefined && draftVersion(current.draft) !== version) {
          return 'changed' as const
        }
        const [row] = await tx
          .update(articles)
          .set({ draft, updatedAt: sql`now()` })
          .where(inCourse(siteId, slug, key))
          .returning({ key: articles.key, draft: articles.draft })
        return row && { key: row.key, version: draftVersion(row.draft) }
      })
    },

    /**
     * Публикация или снятие с сайта. version — версия черновика, который видел человек: другая при
     * публикации — 'changed', на сайт ничего не уходит. Без неё публикуется черновик из базы
     */
    setPublished(siteId: string, slug: string, key: string, publish: boolean, version?: string) {
      return db.transaction(async (tx) => {
        const [current] = await tx
          .select({ draft: articles.draft })
          .from(articles)
          .where(inCourse(siteId, slug, key))
          .for('update')
        if (!current) return undefined
        if (publish && version !== undefined && draftVersion(current.draft) !== version) {
          return 'changed' as const
        }
        const [row] = await tx
          .update(articles)
          .set({
            ...(publish
              ? publishedSnapshot(articles.draft)
              : { published: null, publishedAt: null }),
            updatedAt: changedAt(
              publish
                ? sql`${articles.published} is distinct from ${articles.draft}`
                : sql`${articles.published} is not null`,
            ),
          })
          .where(inCourse(siteId, slug, key))
          .returning({ key: articles.key })
        return row
      })
    },
  }
}
