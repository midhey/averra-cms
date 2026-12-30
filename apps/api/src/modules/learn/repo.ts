import {
  draftVersion,
  type LearnAccess,
  type LearnCourseOutline,
  type LearnLessonAccess,
  type LearnUnitOutline,
  learnLessonAccess,
} from '@averra/schema'
import {
  and,
  asc,
  count,
  desc,
  eq,
  exists,
  getTableColumns,
  gt,
  inArray,
  isNotNull,
  isNull,
  or,
  sql,
} from 'drizzle-orm'
import type { AnyPgColumn } from 'drizzle-orm/pg-core'
import type { Db } from '../../db/client'
import {
  learnAccess,
  learnCourses,
  learnLessons,
  learnPlacement,
  learnReferenceArticles,
  learnRevisions,
  learnUnitRevisions,
  learnUnits,
  users,
} from '../../db/schema'
import type { Tx } from '../../mail/outbox'
import { moduleGrantTables, publishedUnitModule } from './student-access'

export const courseIs = (siteId: string, slug: string) =>
  and(eq(learnCourses.siteId, siteId), eq(learnCourses.slug, slug))
const publishedCourseIs = (siteId: string, slug: string) =>
  and(courseIs(siteId, slug), isNotNull(learnCourses.published))

const unitOfCourse = eq(learnUnits.courseId, learnCourses.id)
const lessonOfUnit = eq(learnLessons.unitId, learnUnits.id)
const placementOfCourse = eq(learnPlacement.courseId, learnCourses.id)
const hasPlacement = isNotNull(learnPlacement.published).mapWith(Boolean)
export const effectiveLessonAccess = sql<LearnAccess>`coalesce(${learnLessons.access}, ${learnUnits.access})`
// Вычисляемые колонки урока — служебные: в ответ админке урок уходит без них, как раньше
const {
  publishedTitle: _publishedTitle,
  publishedTopic: _publishedTopic,
  hasVocabulary: _hasVocabulary,
  grammarRef: _grammarRef,
  ...lessonColumns
} = getTableColumns(learnLessons)
const publishedLessonOrder = [
  asc(learnCourses.position),
  asc(learnCourses.slug),
  asc(learnUnits.position),
  asc(learnUnits.key),
  asc(learnLessons.position),
  asc(learnLessons.key),
]
/**
 * Первая строка курса или юнита в порядке оглавления. JSON курса и юнита отдаём только в ней:
 * повторять его в строке каждого урока значило гнать от базы в разы больше, чем нужно
 */
const lessonOrder = sql.join(publishedLessonOrder, sql`, `)
const firstRowOf = (partition: AnyPgColumn) =>
  sql`row_number() over (partition by ${partition} order by ${lessonOrder}) = 1`

/** Порядок юнитов в черновике курса */
export const draftUnitOrder = [
  asc(sql`coalesce(${learnUnits.draftPosition}, ${learnUnits.position})`),
  asc(learnUnits.key),
]

export function draftLessonAccess({
  access,
  draftAccess,
}: {
  access: LearnAccess | null
  draftAccess: LearnLessonAccess | null
}) {
  return draftAccess === 'inherit' ? null : (draftAccess ?? access)
}

/**
 * Версия черновика юнита (draft-version.ts): содержание и доступ из черновика — их вместе пишет
 * сохранение юнита. Сверка — под замком курса (authoring-repo.ts)
 */
export const unitDraftVersion = (unit: {
  draft: unknown
  access: LearnAccess
  draftAccess: LearnAccess | null
}) => draftVersion([unit.draft, unit.draftAccess ?? unit.access])

/**
 * Версия публикуемого состояния урока: содержимое (ревизия черновика), доступ и место в юните —
 * всё, что применит «Опубликовать правки». Ревизия редактора остаётся отдельной: доступ и порядок
 * меняют из оглавления, и сохранение текста из-за них отказывать не должно
 */
export const lessonPublishVersion = (lesson: {
  draftRevision: number
  access: LearnAccess | null
  draftAccess: LearnLessonAccess | null
  position: number
  draftPosition: number | null
}) =>
  draftVersion([
    lesson.draftRevision,
    draftLessonAccess(lesson),
    lesson.draftPosition ?? lesson.position,
  ])

/** Версия черновика банка теста уровня: строки банка ещё нет — версия «пусто» */
export const placementDraftVersion = (draft: unknown) => draftVersion(draft ?? null)

/**
 * Версия черновика настроек курса: отпечаток content. Колонка `version` курса — номер публикации,
 * поэтому в оглавлении версия черновика идёт полем draftVersion
 */
export const courseDraftVersion = (course: { draft: unknown }) => draftVersion(course.draft)

const unitRevisionSummary = {
  id: learnUnitRevisions.id,
  version: learnUnitRevisions.version,
  title: learnUnitRevisions.title,
  publishedAt: learnUnitRevisions.publishedAt,
  author: users.name,
}

export function learnRepo(db: Db | Tx) {
  function hasGrant(studentId: string | undefined, now: Date) {
    if (!studentId) return sql<boolean>`false`
    const direct = exists(
      db
        .select({ id: learnAccess.id })
        .from(learnAccess)
        .where(
          and(
            eq(learnAccess.studentId, studentId),
            eq(learnAccess.courseId, learnCourses.id),
            or(isNull(learnAccess.expiresAt), gt(learnAccess.expiresAt, now)),
            or(
              and(isNull(learnAccess.unitId), isNull(learnAccess.lessonId)),
              eq(learnAccess.unitId, learnUnits.id),
              eq(learnAccess.lessonId, learnLessons.id),
            ),
          ),
        ),
    )
    const modules = moduleGrantTables.map((table) =>
      exists(
        db
          .select({ id: table.id })
          .from(table)
          .where(
            and(
              eq(table.studentId, studentId),
              eq(table.courseId, learnCourses.id),
              eq(table.moduleId, publishedUnitModule),
              or(isNull(table.expiresAt), gt(table.expiresAt, now)),
            ),
          ),
      ),
    )
    return sql<boolean>`(${or(direct, ...modules)})`
  }
  async function publishedOutlines(
    siteId: string,
    slugs?: string[],
    studentId?: string,
    now = new Date(),
  ): Promise<LearnCourseOutline[]> {
    if (slugs?.length === 0) return []
    const references = db
      .select({ courseId: learnReferenceArticles.courseId, total: count().as('article_count') })
      .from(learnReferenceArticles)
      .where(
        and(eq(learnReferenceArticles.siteId, siteId), isNotNull(learnReferenceArticles.published)),
      )
      .groupBy(learnReferenceArticles.courseId)
      .as('published_references')
    // Оглавление и статусы берём одним запросом, чтобы импорт не менял их посреди чтения.
    // Содержимое урока остаётся в базе даже для открытых уроков: здесь нужны только подписи.
    const rows = await db
      .select({
        slug: learnCourses.slug,
        published: sql<typeof learnCourses.$inferSelect.published>`
          case when ${firstRowOf(learnCourses.id)} then ${learnCourses.published} end
        `.mapWith(learnCourses.published),
        hasPlacement,
        placementQuestionCount: learnPlacement.publishedCount,
        referenceArticleCount: references.total,
        unitId: learnUnits.key,
        unit: sql<typeof learnUnits.$inferSelect.published>`
          case when ${firstRowOf(learnUnits.id)} then ${learnUnits.published} end
        `.mapWith(learnUnits.published),
        unitAccess: learnUnits.access,
        lessonId: learnLessons.key,
        title: learnLessons.publishedTitle,
        topic: learnLessons.publishedTopic,
        hasVocabulary: learnLessons.hasVocabulary,
        access: effectiveLessonAccess,
        granted: hasGrant(studentId, now),
      })
      .from(learnCourses)
      .leftJoin(learnPlacement, placementOfCourse)
      .leftJoin(references, eq(references.courseId, learnCourses.id))
      .leftJoin(learnUnits, and(unitOfCourse, isNotNull(learnUnits.published)))
      .leftJoin(learnLessons, and(lessonOfUnit, isNotNull(learnLessons.published)))
      .where(
        and(
          eq(learnCourses.siteId, siteId),
          isNotNull(learnCourses.published),
          slugs && inArray(learnCourses.slug, slugs),
        ),
      )
      .orderBy(...publishedLessonOrder)
    const courses = new Map<
      string,
      { outline: LearnCourseOutline; units: Map<string, LearnUnitOutline> }
    >()
    for (const row of rows) {
      let course = courses.get(row.slug)
      if (!course) {
        if (!row.published) continue
        course = {
          outline: {
            slug: row.slug,
            ...row.published,
            hasPlacement: row.hasPlacement,
            ...(row.placementQuestionCount && {
              placementQuestionCount: row.placementQuestionCount,
            }),
            hasVocabulary: false,
            ...(row.referenceArticleCount && {
              hasReference: true,
              referenceArticleCount: row.referenceArticleCount,
            }),
            units: [],
          },
          units: new Map(),
        }
        courses.set(row.slug, course)
      }
      if (!row.unitId || !row.unitAccess) continue
      let unit = course.units.get(row.unitId)
      if (!unit) {
        if (!row.unit) continue
        unit = { id: row.unitId, ...row.unit, access: row.unitAccess, lessons: [] }
        course.units.set(row.unitId, unit)
        course.outline.units.push(unit)
      }
      if (row.lessonId) {
        if (row.hasVocabulary) course.outline.hasVocabulary = true
        unit.lessons.push({
          id: row.lessonId,
          title: row.title ?? '',
          topic: row.topic ?? undefined,
          access: row.access,
          ...(row.access === 'locked' && row.granted ? { granted: true as const } : {}),
        })
      }
    }
    return [...courses.values()].map(({ outline }) => outline)
  }

  return {
    publishedOutlines: (siteId: string, slugs?: string[]) => publishedOutlines(siteId, slugs),

    async publishedCourse(siteId: string, slug: string, studentId?: string, now = new Date()) {
      const [course] = await publishedOutlines(siteId, [slug], studentId, now)
      return course
    },

    async publishedLesson(
      siteId: string,
      slug: string,
      id: string,
      studentId?: string,
      now = new Date(),
    ) {
      const [row] = await db
        .select({
          access: effectiveLessonAccess,
          published: sql<typeof learnLessons.$inferSelect.published>`
            case when ${effectiveLessonAccess} = 'free' or ${hasGrant(studentId, now)} then ${learnLessons.published} end
          `.mapWith(learnLessons.published),
        })
        .from(learnCourses)
        .innerJoin(learnUnits, and(unitOfCourse, isNotNull(learnUnits.published)))
        .innerJoin(learnLessons, lessonOfUnit)
        .where(
          and(
            publishedCourseIs(siteId, slug),
            eq(learnLessons.key, id),
            isNotNull(learnLessons.published),
          ),
        )
      return row
    },

    async publishedPlacement(siteId: string, slug: string) {
      const [row] = await db
        .select({ questions: learnPlacement.published })
        .from(learnCourses)
        .innerJoin(learnPlacement, placementOfCourse)
        .where(publishedCourseIs(siteId, slug))
      return row?.questions
    },

    async hasPublishedVocabulary(siteId: string) {
      // Пункт «Словарь» в шапке справочника — по правилу кабинета: есть опубликованный урок со
      // словарём в опубликованном курсе. Одна строка вместо оглавления всех курсов
      const [row] = await db
        .select({ id: learnLessons.id })
        .from(learnCourses)
        .innerJoin(learnUnits, and(unitOfCourse, isNotNull(learnUnits.published)))
        .innerJoin(learnLessons, and(lessonOfUnit, isNotNull(learnLessons.published)))
        .where(
          and(
            eq(learnCourses.siteId, siteId),
            isNotNull(learnCourses.published),
            eq(learnLessons.hasVocabulary, true),
          ),
        )
        .limit(1)
      return Boolean(row)
    },

    async firstPublishedLessonForReference(siteId: string, key: string) {
      // Публичное оглавление уже показывает названия опубликованных юнитов и адреса уроков.
      // Доступ к содержимому закрытого урока проверяет кабинет при переходе по ссылке.
      const [lesson] = await db
        .select({
          courseSlug: learnCourses.slug,
          lessonId: learnLessons.key,
          unitTitle: sql<string>`${learnUnits.published}->>'title'`,
        })
        .from(learnCourses)
        .innerJoin(learnUnits, and(unitOfCourse, isNotNull(learnUnits.published)))
        .innerJoin(learnLessons, lessonOfUnit)
        .where(
          and(
            eq(learnCourses.siteId, siteId),
            isNotNull(learnCourses.published),
            eq(learnLessons.grammarRef, key),
          ),
        )
        .orderBy(...publishedLessonOrder)
        .limit(1)
      return lesson
    },

    adminCourses(siteId: string) {
      return db
        .select()
        .from(learnCourses)
        .where(eq(learnCourses.siteId, siteId))
        .orderBy(asc(learnCourses.position), asc(learnCourses.slug))
    },

    async adminCourse(siteId: string, slug: string) {
      // Пустой черновик убирает тест при публикации, а до неё опубликованный банк ещё действует.
      const draftBank = sql`nullif(${learnPlacement.draft}, '[]'::jsonb)`
      const [row] = await db
        .select({
          course: learnCourses,
          placementDraft: learnPlacement.draft,
          hasPlacement:
            sql<boolean>`coalesce(${draftBank}, ${learnPlacement.published}) is not null`.mapWith(
              Boolean,
            ),
          // В опубликованном банке пустой список хранится как NULL.
          placementHasChanges:
            sql<boolean>`${draftBank} is distinct from ${learnPlacement.published}`.mapWith(
              Boolean,
            ),
        })
        .from(learnCourses)
        .leftJoin(learnPlacement, placementOfCourse)
        .where(courseIs(siteId, slug))
      if (!row) return undefined
      const { course, placementDraft, hasPlacement, placementHasChanges } = row
      const units = await db
        .select()
        .from(learnUnits)
        .where(and(eq(learnUnits.courseId, course.id), isNull(learnUnits.archivedAt)))
        .orderBy(...draftUnitOrder)
      const rows = await db
        .select({
          unitId: learnLessons.unitId,
          id: learnLessons.key,
          position: learnLessons.position,
          title: sql<string>`${learnLessons.draft}->>'title'`,
          access: learnLessons.access,
          draftAccess: learnLessons.draftAccess,
          draftPosition: learnLessons.draftPosition,
          draftRevision: learnLessons.draftRevision,
          hasChanges:
            sql<boolean>`(${learnLessons.draft} IS DISTINCT FROM ${learnLessons.published})`.mapWith(
              Boolean,
            ),
          published: isNotNull(learnLessons.published).mapWith(Boolean),
        })
        .from(learnLessons)
        .where(and(eq(learnLessons.courseId, course.id), isNull(learnLessons.archivedAt)))
        .orderBy(
          asc(sql`coalesce(${learnLessons.draftPosition}, ${learnLessons.position})`),
          asc(learnLessons.key),
        )
      const lessons = Map.groupBy(rows, (lesson) => lesson.unitId)
      return {
        ...course,
        // Версии черновиков настроек и банка: их присылают сохранение настроек, возврат из истории
        // и «Опубликовать правки» (draft-version.ts)
        draftVersion: courseDraftVersion(course),
        placementVersion: placementDraftVersion(placementDraft),
        hasPlacement,
        placementHasChanges,
        units: units.map((unit) => ({
          ...unit,
          version: unitDraftVersion(unit),
          lessons: (lessons.get(unit.id) ?? []).map((lesson) => ({
            ...lesson,
            // «Опубликовать правки» присылает её обратно: что видел человек
            version: lessonPublishVersion(lesson),
            effectiveAccess: learnLessonAccess(unit.access, lesson.access),
            effectiveDraftAccess: learnLessonAccess(
              unit.draftAccess ?? unit.access,
              draftLessonAccess(lesson),
            ),
          })),
        })),
      }
    },

    async adminLesson(siteId: string, slug: string, id: string) {
      const [row] = await db
        .select({
          lesson: lessonColumns,
          unitKey: learnUnits.key,
          effectiveAccess: effectiveLessonAccess,
        })
        .from(learnCourses)
        .innerJoin(learnUnits, unitOfCourse)
        .innerJoin(learnLessons, lessonOfUnit)
        .where(
          and(
            courseIs(siteId, slug),
            eq(learnLessons.key, id),
            isNull(learnLessons.archivedAt),
            isNull(learnUnits.archivedAt),
          ),
        )
      return row
    },

    async adminPlacement(siteId: string, slug: string) {
      const [row] = await db
        .select({ draft: learnPlacement.draft, published: learnPlacement.published })
        .from(learnCourses)
        .leftJoin(learnPlacement, placementOfCourse)
        .where(courseIs(siteId, slug))
      return row
    },

    async revisions(siteId: string, slug: string, lessonKey?: string) {
      return db
        .select({
          id: learnRevisions.id,
          version: learnRevisions.version,
          title: learnRevisions.title,
          publishedAt: learnRevisions.publishedAt,
          author: users.name,
        })
        .from(learnRevisions)
        .innerJoin(learnCourses, eq(learnCourses.id, learnRevisions.courseId))
        .leftJoin(learnLessons, eq(learnLessons.id, learnRevisions.lessonId))
        .leftJoin(users, eq(users.id, learnRevisions.publishedBy))
        .where(
          and(
            courseIs(siteId, slug),
            lessonKey === undefined
              ? isNull(learnRevisions.lessonId)
              : eq(learnLessons.key, lessonKey),
          ),
        )
        .orderBy(desc(learnRevisions.version))
        .limit(100)
    },

    async revision(siteId: string, slug: string, revisionId: string) {
      const [row] = await db
        .select({
          id: learnRevisions.id,
          lessonKey: learnLessons.key,
          version: learnRevisions.version,
          title: learnRevisions.title,
          content: learnRevisions.content,
          publishedAt: learnRevisions.publishedAt,
          author: users.name,
        })
        .from(learnRevisions)
        .innerJoin(learnCourses, eq(learnCourses.id, learnRevisions.courseId))
        .leftJoin(learnLessons, eq(learnLessons.id, learnRevisions.lessonId))
        .leftJoin(users, eq(users.id, learnRevisions.publishedBy))
        .where(and(courseIs(siteId, slug), eq(learnRevisions.id, revisionId)))
      return row
    },

    unitRevisions(siteId: string, slug: string, key: string) {
      return db
        .select(unitRevisionSummary)
        .from(learnUnitRevisions)
        .innerJoin(learnUnits, eq(learnUnits.id, learnUnitRevisions.unitId))
        .innerJoin(learnCourses, unitOfCourse)
        .leftJoin(users, eq(users.id, learnUnitRevisions.publishedBy))
        .where(and(courseIs(siteId, slug), eq(learnUnits.key, key)))
        .orderBy(desc(learnUnitRevisions.version))
        .limit(100)
    },

    async unitRevision(siteId: string, slug: string, key: string, revisionId: string) {
      const [row] = await db
        .select({ ...unitRevisionSummary, content: learnUnitRevisions.content })
        .from(learnUnitRevisions)
        .innerJoin(learnUnits, eq(learnUnits.id, learnUnitRevisions.unitId))
        .innerJoin(learnCourses, unitOfCourse)
        .leftJoin(users, eq(users.id, learnUnitRevisions.publishedBy))
        .where(
          and(
            courseIs(siteId, slug),
            eq(learnUnits.key, key),
            eq(learnUnitRevisions.id, revisionId),
          ),
        )
      return row
    },
  }
}
