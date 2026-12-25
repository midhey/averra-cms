import {
  collectMediaRefs,
  LearnAchievementIcons,
  LearnAchievementSettings,
  LearnCabinetHome,
  LearnCabinetLogo,
  type LearnCabinetSettings,
  type LearnCabinetSettingsUpdate,
  LearnCabinetTutor,
  LearnProgressImport,
  learnAchievementMediaTypes,
} from '@averra/schema'
import { eq } from 'drizzle-orm'
import type { Db } from '../../db/client'
import { sites } from '../../db/schema'
import { settingsDiffer } from '../../settings-version'
import { mediaTypesForSite } from '../shared/media-library'

export function readLearnCabinetSettings(settings: Record<string, unknown>): LearnCabinetSettings {
  const home = LearnCabinetHome.safeParse(settings.home).data
  const achievements = LearnAchievementSettings.safeParse(settings.achievements).data
  const logo = LearnCabinetLogo.safeParse(settings.logo).data
  const tutor = LearnCabinetTutor.safeParse(settings.tutor).data
  const progressImport = LearnProgressImport.safeParse(settings.progressImport).data
  return {
    achievementIcons: LearnAchievementIcons.safeParse(settings.achievementIcons).data ?? {},
    ...(achievements && { achievements }),
    ...(home && { home }),
    ...(logo && { logo }),
    ...(progressImport && { progressImport }),
    ...(tutor && { tutor }),
  }
}

export function cabinetMediaRefs(input: Pick<LearnCabinetSettingsUpdate, 'achievements' | 'logo'>) {
  const refs = collectMediaRefs(input.achievements, ['achievements'])
  if (input.logo) {
    refs.push({ mediaId: input.logo.light, path: ['logo', 'light'] })
    if (input.logo.dark) refs.push({ mediaId: input.logo.dark, path: ['logo', 'dark'] })
  }
  return refs
}

export function cabinetMediaIssues(
  refs: ReturnType<typeof cabinetMediaRefs>,
  types: ReadonlyMap<string, string>,
) {
  return refs.flatMap(({ mediaId, path }) => {
    const type = types.get(mediaId)
    const message = !type
      ? 'Картинки нет в медиатеке сайта: выберите другую'
      : learnAchievementMediaTypes.some((allowed) => type === allowed)
        ? undefined
        : path[0] === 'logo'
          ? 'Для логотипа кабинета выберите SVG или PNG'
          : 'Для достижения выберите SVG или PNG'
    return message ? [{ path: path.join('.'), message }] : []
  })
}

/** version — версия присланных полей, от которой шла правка: другая — ничего не записано */
export async function saveLearnCabinetSettings(
  db: Db,
  siteId: string,
  input: LearnCabinetSettingsUpdate,
  version?: string,
) {
  return db.transaction(async (tx) => {
    // Удаление картинки берёт ту же блокировку. Ссылка не появится после проверки на удаление.
    const [site] = await tx
      .select({ settings: sites.settings })
      .from(sites)
      .where(eq(sites.id, siteId))
      .for('update')
    if (!site) return undefined
    if (settingsDiffer(version, readLearnCabinetSettings(site.settings), input)) return 'changed'
    const refs = cabinetMediaRefs(input)
    const types = await mediaTypesForSite(
      tx,
      siteId,
      refs.map(({ mediaId }) => mediaId),
    )
    const issues = cabinetMediaIssues(refs, types)
    if (issues.length) return { issues }
    const { logo, progressImport, ...update } = input
    const settings: Record<string, unknown> = { ...site.settings, ...update }
    if (logo === null) delete settings.logo
    if (logo) settings.logo = logo
    if (progressImport === null) delete settings.progressImport
    if (progressImport) settings.progressImport = progressImport
    await tx.update(sites).set({ settings }).where(eq(sites.id, siteId))
    return { settings: readLearnCabinetSettings(settings) }
  })
}
