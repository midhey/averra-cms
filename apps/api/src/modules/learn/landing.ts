import {
  type LearnLanding,
  type LearnMenuLinks,
  landingCourseSlugs,
  learnReferencePath,
  visibleBlocks,
} from '@averra/schema'
import { and, eq, isNotNull, or, sql } from 'drizzle-orm'
import type { Db } from '../../db/client'
import { learnCourses, learnSalesSettings } from '../../db/schema'
import type { Tx } from '../../mail/outbox'
import type { LearnForSite } from '../shared/learn-for-site'
import { publishedRecords, recordContents } from '../shared/site-records'
import { sitesRepo } from '../sites/repo'
import { learnRepo } from './repo'
import { learnStudentsRepo } from './students-repo'

async function learnAppForSite(db: Db | Tx, siteId: string, appUrl: string | undefined) {
  // Кабинет обслуживает только сайт установки, в том числе на старой базе с несколькими сайтами.
  return appUrl && (await sitesRepo(db).installationSite())?.id === siteId ? appUrl : undefined
}

async function learnMenuForSite(
  db: Db | Tx,
  siteId: string,
  appUrl: string | undefined,
): Promise<LearnMenuLinks | null> {
  const url = await learnAppForSite(db, siteId, appUrl)
  return url
    ? {
        home: new URL('./', url).href,
        courses: new URL('courses', url).href,
        reference: new URL(learnReferencePath, url).href,
      }
    : null
}

export async function learnLanding(
  db: Db | Tx,
  siteId: string,
  appUrl: string | undefined,
  slugs?: string[],
): Promise<LearnLanding | null> {
  if (slugs?.length === 0) return null
  const url = await learnAppForSite(db, siteId, appUrl)
  return url ? { appUrl: url, courses: await learnRepo(db).publishedOutlines(siteId, slugs) } : null
}

/** Ссылка в JSON курса: меняется только она, остальные поля и версия черновика — как были */
const movedCourse = <T extends { tutorFormPath?: string | undefined } | null>(
  content: T,
  href: (link: string) => string,
): T | undefined => {
  if (typeof content?.tutorFormPath !== 'string') return undefined
  const tutorFormPath = href(content.tutorFormPath)
  return tutorFormPath === content.tutorFormPath ? undefined : { ...content, tutorFormPath }
}

async function moveLearnLinks(tx: Tx, siteId: string, href: (link: string) => string) {
  const [sales] = await tx
    .select({ offerPath: learnSalesSettings.offerPath })
    .from(learnSalesSettings)
    .where(eq(learnSalesSettings.siteId, siteId))
  const offerPath = sales?.offerPath && href(sales.offerPath)
  if (offerPath && offerPath !== sales.offerPath) {
    await tx
      .update(learnSalesSettings)
      .set({ offerPath })
      .where(eq(learnSalesSettings.siteId, siteId))
  }
  const courses = await tx
    .select({
      id: learnCourses.id,
      draft: learnCourses.draft,
      published: learnCourses.published,
    })
    .from(learnCourses)
    .where(
      and(
        eq(learnCourses.siteId, siteId),
        or(
          isNotNull(sql`${learnCourses.draft}->'tutorFormPath'`),
          isNotNull(sql`${learnCourses.published}->'tutorFormPath'`),
        ),
      ),
    )
    .for('update')
  for (const course of courses) {
    const draft = movedCourse(course.draft, href)
    const published = movedCourse(course.published, href)
    if (!draft && !published) continue
    await tx
      .update(learnCourses)
      .set({ ...(draft && { draft }), ...(published && { published }) })
      .where(eq(learnCourses.id, course.id))
  }
}

/** Learn для сайта: сборка (app.ts) передаёт это модулям сайта, шапки и предпросмотра */
export const learnForSite = (db: Db, appUrl: string | undefined): LearnForSite => ({
  menu: (reader, siteId) => learnMenuForSite(reader, siteId, appUrl),
  landing: (reader, siteId, slugs) => learnLanding(reader, siteId, appUrl, slugs),
  studentCount: (siteId) => learnStudentsRepo(db).count(siteId),
  moveLinks: moveLearnLinks,
})

/**
 * Стоит ли курс в видимом блоке лендинга («Программа курса», «Тест уровня») опубликованной
 * страницы или шаблона записи, чьи страницы на сайте. Такие блоки запекают оглавление курса в статику, поэтому публикация курса пересобирает
 * сайт — но только когда курс на сайте виден: иначе сборка была бы впустую
 */
export async function courseOnPublishedPage(db: Db, siteId: string, slug: string) {
  const pages = (await sitesRepo(db).publishedPages(siteId)).map((page) =>
    visibleBlocks(page.content.blocks),
  )
  const { templates } = recordContents(await publishedRecords(db, siteId, pages))
  return landingCourseSlugs([
    ...pages.flat(),
    ...templates.flatMap((content) => content.blocks),
  ]).includes(slug)
}
