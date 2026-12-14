import { isDeepStrictEqual } from 'node:util'
import {
  englishBookSlugs,
  type LearnCourse,
  type LearnLesson,
  type LearnPlacementBank,
  type LearnReferenceArticle,
  type LearnUnit,
} from '@averra/schema'
import { and, eq, sql } from 'drizzle-orm'
import type { Db } from '../../db/client'
import { learnCourses, learnLessons, learnPlacement, learnUnits, sites } from '../../db/schema'
import { recordLearnRevision, recordLearnUnitRevision } from './authoring-repo'
import { courseCoverIssue } from './course-cover'
import { importReferenceArticles } from './reference-repo'
import { courseIs } from './repo'

export type LearnImportCourse = LearnCourse & {
  placement?: LearnPlacementBank
  articles?: readonly LearnReferenceArticle[]
}
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]
type CourseRow = typeof learnCourses.$inferSelect
type UnitRow = typeof learnUnits.$inferSelect
type LessonRow = typeof learnLessons.$inferSelect

async function saveCourse(tx: Tx, siteId: string, position: number, course: LearnImportCourse) {
  const { slug, content } = course
  const [prior] = await tx
    .select()
    .from(learnCourses)
    .where(and(eq(learnCourses.siteId, siteId), eq(learnCourses.slug, slug)))
    .for('update')
  const issue = await courseCoverIssue(tx, siteId, content.coverMediaId)
  if (issue) throw new Error(`Курс «${slug}»: ${issue.message}`)
  // Старые выгрузки не содержат обложку. Оставляем выбор владельца в каждой версии курса.
  const draft =
    content.coverMediaId === undefined && prior?.draft.coverMediaId !== undefined
      ? { ...content, coverMediaId: prior.draft.coverMediaId }
      : content
  const published =
    content.coverMediaId === undefined && prior?.published?.coverMediaId !== undefined
      ? { ...content, coverMediaId: prior.published.coverMediaId }
      : content
  const changed =
    !prior || prior.position !== position || !isDeepStrictEqual(prior.published, published)
  if (prior && !changed && isDeepStrictEqual(prior.draft, draft)) return prior.id

  const version = (prior?.version ?? 0) + Number(changed)
  const snapshot = { position, draft, published, version }
  const [saved] = await tx
    .insert(learnCourses)
    .values({ siteId, slug, ...snapshot })
    .onConflictDoUpdate({ target: [learnCourses.siteId, learnCourses.slug], set: snapshot })
    .returning({ id: learnCourses.id })
  if (!saved) throw new Error('База не вернула сохранённый курс')
  if (changed)
    await recordLearnRevision(tx, saved.id, null, version, {
      type: 'course',
      position,
      content: published,
      placement: course.placement,
    })
  return saved.id
}

async function saveUnit(
  tx: Tx,
  courseId: CourseRow['id'],
  position: number,
  unit: LearnUnit,
  prior?: UnitRow,
) {
  const { content, access, id: key } = unit
  const changed =
    !prior ||
    prior.version === 0 ||
    prior.position !== position ||
    prior.access !== access ||
    !isDeepStrictEqual(prior.published, content)
  if (
    prior &&
    !changed &&
    prior.draftPosition === null &&
    prior.draftAccess === null &&
    isDeepStrictEqual(prior.draft, content)
  )
    return prior.id

  const version = (prior?.version ?? 0) + Number(changed)
  const snapshot = {
    position,
    access,
    draft: content,
    published: content,
    draftPosition: null,
    draftAccess: null,
    version,
  }
  const [saved] = await tx
    .insert(learnUnits)
    .values({ courseId, key, ...snapshot })
    .onConflictDoUpdate({ target: [learnUnits.courseId, learnUnits.key], set: snapshot })
    .returning({ id: learnUnits.id })
  if (!saved) throw new Error('База не вернула сохранённый юнит')
  if (changed)
    await recordLearnUnitRevision(tx, saved.id, version, {
      type: 'unit',
      position,
      access,
      content,
    })
  return saved.id
}

async function saveLesson(
  tx: Tx,
  courseId: string,
  unit: { id: string; key: string },
  position: number,
  lesson: LearnLesson,
  prior?: LessonRow,
) {
  const { content, id: key } = lesson
  const access = lesson.access ?? null
  const changed =
    !prior ||
    prior.unitId !== unit.id ||
    prior.position !== position ||
    prior.access !== access ||
    !isDeepStrictEqual(prior.published, content)
  if (
    prior &&
    !changed &&
    prior.draftPosition === null &&
    prior.draftAccess === null &&
    isDeepStrictEqual(prior.draft, content)
  )
    return

  const version = (prior?.version ?? 0) + Number(changed)
  const snapshot = {
    unitId: unit.id,
    position,
    draft: content,
    published: content,
    access,
    draftPosition: null,
    draftAccess: null,
    version,
  }
  const [saved] = await tx
    .insert(learnLessons)
    .values({ courseId, key, ...snapshot })
    // Импорт заменяет черновик: ревизия растёт, и открытый редактор не затрёт его своим
    .onConflictDoUpdate({
      target: [learnLessons.courseId, learnLessons.key],
      set: { ...snapshot, draftRevision: sql`${learnLessons.draftRevision} + 1` },
    })
    .returning({ id: learnLessons.id })
  if (!saved) throw new Error('База не вернула сохранённый урок')
  if (changed)
    await recordLearnRevision(tx, courseId, saved.id, version, {
      type: 'lesson',
      position,
      unitId: unit.key,
      access,
      content,
    })
}

async function savePlacement(tx: Tx, courseId: string, questions: LearnPlacementBank) {
  const [prior] = await tx
    .select()
    .from(learnPlacement)
    .where(eq(learnPlacement.courseId, courseId))
  if (isDeepStrictEqual(prior?.draft, questions) && isDeepStrictEqual(prior?.published, questions))
    return
  const snapshot = { draft: questions, published: questions }
  await tx
    .insert(learnPlacement)
    .values({ courseId, ...snapshot })
    .onConflictDoUpdate({ target: learnPlacement.courseId, set: snapshot })
}

async function lockImportSite(tx: Tx, siteId: string) {
  // Импорты в один сайт должны получить последовательные версии и целые снимки.
  const [site] = await tx
    .select({ id: sites.id })
    .from(sites)
    .where(eq(sites.id, siteId))
    .for('update')
  if (!site) throw new Error('Сайт для импорта не найден')
}

export async function importLearnReference(
  db: Db,
  siteId: string,
  articles: readonly LearnReferenceArticle[],
) {
  return db.transaction(async (tx) => {
    await lockImportSite(tx, siteId)
    const [course] = await tx
      .select({ id: learnCourses.id })
      .from(learnCourses)
      .where(courseIs(siteId, englishBookSlugs.main))
      .for('update')
    if (!course)
      throw new Error('На сайте нет курса «english». Сначала создайте или импортируйте курс.')
    await importReferenceArticles(tx, siteId, course.id, articles)
    return articles.length
  })
}

export async function importLearnCourses(
  db: Db,
  siteId: string,
  courses: readonly LearnImportCourse[],
) {
  return db.transaction(async (tx) => {
    await lockImportSite(tx, siteId)

    const stats = []
    for (const [position, course] of courses.entries()) {
      const courseId = await saveCourse(tx, siteId, position, course)
      const units = await tx.select().from(learnUnits).where(eq(learnUnits.courseId, courseId))
      const lessons = await tx
        .select()
        .from(learnLessons)
        .where(eq(learnLessons.courseId, courseId))
      const unitsByKey = new Map(units.map((unit) => [unit.key, unit]))
      const lessonsByKey = new Map(lessons.map((lesson) => [lesson.key, lesson]))

      let lessonCount = 0
      let exerciseCount = 0
      for (const [unitPosition, unit] of course.units.entries()) {
        const oldUnit = unitsByKey.get(unit.id)
        if (oldUnit?.archivedAt) continue
        const id = await saveUnit(tx, courseId, unitPosition, unit, oldUnit)
        for (const [lessonPosition, lesson] of unit.lessons.entries()) {
          const oldLesson = lessonsByKey.get(lesson.id)
          if (oldLesson?.archivedAt) continue
          await saveLesson(tx, courseId, { id, key: unit.id }, lessonPosition, lesson, oldLesson)
          lessonCount++
          exerciseCount += lesson.content.blocks.filter((block) => block.type === 'exercise').length
        }
      }
      if (course.placement) await savePlacement(tx, courseId, course.placement)
      if (course.articles) await importReferenceArticles(tx, siteId, courseId, course.articles)
      stats.push({
        slug: course.slug,
        units: course.units.length,
        lessons: lessonCount,
        exercises: exerciseCount,
        questions: course.placement?.length ?? 0,
        articles: course.articles?.length ?? 0,
      })
    }
    return stats
  })
}
