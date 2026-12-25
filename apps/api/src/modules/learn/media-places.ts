import { collectMediaRefs, LearnCabinetLogo } from '@averra/schema'
import { eq } from 'drizzle-orm'
import type { Db } from '../../db/client'
import { sites } from '../../db/schema'
import type { Tx } from '../../mail/outbox'
import type { MediaPlace } from '../media/usage'
import { courseCoverIds } from './course-cover'

/**
 * Картинки, которые держит Learn: достижения, логотип кабинета (для светлой темы и, если задана,
 * для тёмной) и обложки курсов. Выключенный Learn их не отпускает: включат — они снова нужны
 */
export async function learnMediaPlaces(db: Db | Tx, siteId: string): Promise<MediaPlace[]> {
  const [site] = await db
    .select({ settings: sites.settings })
    .from(sites)
    .where(eq(sites.id, siteId))
  const logo = LearnCabinetLogo.safeParse(site?.settings.logo).data
  return [
    {
      kind: 'achievement',
      ids: new Set(collectMediaRefs(site?.settings.achievements).map((ref) => ref.mediaId)),
      refusal: {
        path: 'achievements',
        message: 'Картинка используется в достижениях. Уберите её в настройках кабинета',
      },
    },
    {
      kind: 'cabinet-logo',
      ids: new Set([logo?.light, logo?.dark].filter((id) => id !== undefined)),
      refusal: {
        path: 'logo',
        message: 'Картинка используется как логотип. Уберите её в настройках кабинета',
      },
    },
    {
      kind: 'course-cover',
      ids: await courseCoverIds(db, siteId),
      refusal: {
        path: 'coverMediaId',
        message:
          'Картинка используется как обложка курса. Уберите её в настройках курса и опубликуйте правки',
      },
    },
  ]
}
