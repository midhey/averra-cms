import { type LearnLanding, type LearnMenuLinks, learnReferencePath } from '@averra/schema'
import type { Db } from '../../db/client'
import { sitesRepo } from '../sites/repo'
import { learnRepo } from './repo'

async function learnAppForSite(db: Db, siteId: string, appUrl: string | undefined) {
  // Кабинет обслуживает только сайт установки, в том числе на старой базе с несколькими сайтами.
  return appUrl && (await sitesRepo(db).installationSite())?.id === siteId ? appUrl : undefined
}

export async function learnMenuForSite(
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
