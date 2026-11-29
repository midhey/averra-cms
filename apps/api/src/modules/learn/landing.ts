import type { LearnLanding } from '@averra/schema'
import type { Db } from '../../db/client'
import { sitesRepo } from '../sites/repo'
import { learnRepo } from './repo'

export async function learnLanding(
  db: Db,
  siteId: string,
  appUrl: string | undefined,
  slugs?: string[],
): Promise<LearnLanding | null> {
  if (!appUrl || slugs?.length === 0) return null
  // Один домен кабинета обслуживает курсы сайта установки. Ссылки с остальных сайтов
  // из старых установок могли бы открыть одноимённый курс с чужим содержимым.
  if ((await sitesRepo(db).installationSite())?.id !== siteId) return null
  return { appUrl, courses: await learnRepo(db).publishedOutlines(siteId, slugs) }
}
