import {
  type LearnLanding,
  type LearnMenuLinks,
  landingCourseSlugs,
  learnReferencePath,
  visibleBlocks,
} from '@averra/schema'
import type { Db } from '../../db/client'
import type { LearnForSite } from '../shared/learn-for-site'
import { sitesRepo } from '../sites/repo'
import { learnRepo } from './repo'
import { learnStudentsRepo } from './students-repo'

async function learnAppForSite(db: Db, siteId: string, appUrl: string | undefined) {
  // Кабинет обслуживает только сайт установки, в том числе на старой базе с несколькими сайтами.
  return appUrl && (await sitesRepo(db).installationSite())?.id === siteId ? appUrl : undefined
}

async function learnMenuForSite(
  db: Db,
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
  db: Db,
  siteId: string,
  appUrl: string | undefined,
  slugs?: string[],
): Promise<LearnLanding | null> {
  if (slugs?.length === 0) return null
  const url = await learnAppForSite(db, siteId, appUrl)
  return url ? { appUrl: url, courses: await learnRepo(db).publishedOutlines(siteId, slugs) } : null
}

/** Learn для сайта: сборка (app.ts) передаёт это модулям сайта, шапки и предпросмотра */
export const learnForSite = (db: Db, appUrl: string | undefined): LearnForSite => ({
  menu: (siteId) => learnMenuForSite(db, siteId, appUrl),
  landing: (siteId, slugs) => learnLanding(db, siteId, appUrl, slugs),
  studentCount: (siteId) => learnStudentsRepo(db).count(siteId),
})

/**
 * Стоит ли курс в видимом блоке лендинга («Программа курса», «Тест уровня») опубликованной
 * страницы. Такие блоки запекают оглавление курса в статику, поэтому публикация курса пересобирает
 * сайт — но только когда курс на сайте виден: иначе сборка была бы впустую
 */
export async function courseOnPublishedPage(db: Db, siteId: string, slug: string) {
  const pages = await sitesRepo(db).publishedPages(siteId)
  return landingCourseSlugs(pages.flatMap((page) => visibleBlocks(page.content.blocks))).includes(
    slug,
  )
}
