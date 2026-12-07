import {
  collectMediaRefs,
  LearnAchievementIcons,
  LearnAchievementSettings,
  LearnCabinetHome,
  type LearnCabinetSettings,
  type LearnCabinetSettingsUpdate,
  learnAchievementMediaTypes,
} from '@averra/schema'
import { eq } from 'drizzle-orm'
import type { Db } from '../../db/client'
import { sites } from '../../db/schema'
import { mediaTypesForSite } from '../media/repo'

export function readLearnCabinetSettings(settings: Record<string, unknown>): LearnCabinetSettings {
  const home = LearnCabinetHome.safeParse(settings.home).data
  const achievements = LearnAchievementSettings.safeParse(settings.achievements).data
  return {
    achievementIcons: LearnAchievementIcons.safeParse(settings.achievementIcons).data ?? {},
    ...(achievements && { achievements }),
    ...(home && { home }),
  }
}

export function achievementMediaIssues(
  refs: ReturnType<typeof collectMediaRefs>,
  types: ReadonlyMap<string, string>,
) {
  return refs.flatMap(({ mediaId, path }) => {
    const type = types.get(mediaId)
    const message = !type
      ? 'Картинки нет в медиатеке сайта: выберите другую'
      : learnAchievementMediaTypes.some((allowed) => type === allowed)
        ? undefined
        : 'Для достижения выберите SVG или PNG'
    return message ? [{ path: path.join('.'), message }] : []
  })
}

export async function saveLearnCabinetSettings(
  db: Db,
  siteId: string,
  input: LearnCabinetSettingsUpdate,
) {
  return db.transaction(async (tx) => {
    // Удаление картинки берёт ту же блокировку. Ссылка не появится после проверки на удаление.
    const [site] = await tx
      .select({ settings: sites.settings })
      .from(sites)
      .where(eq(sites.id, siteId))
      .for('update')
    if (!site) return undefined
    const refs = collectMediaRefs(input.achievements, ['achievements'])
    const types = await mediaTypesForSite(
      tx,
      siteId,
      refs.map(({ mediaId }) => mediaId),
    )
    const issues = achievementMediaIssues(refs, types)
    if (issues.length) return { issues }
    const settings = { ...site.settings, ...input }
    await tx.update(sites).set({ settings }).where(eq(sites.id, siteId))
    return { settings: readLearnCabinetSettings(settings) }
  })
}
