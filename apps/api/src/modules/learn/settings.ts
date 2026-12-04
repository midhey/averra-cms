import {
  LearnAchievementIcons,
  LearnCabinetHome,
  type LearnCabinetSettings,
  type LearnCabinetSettingsUpdate,
} from '@averra/schema'
import { eq, sql } from 'drizzle-orm'
import type { Db } from '../../db/client'
import { sites } from '../../db/schema'

export function readLearnCabinetSettings(settings: Record<string, unknown>): LearnCabinetSettings {
  const home = LearnCabinetHome.safeParse(settings.home).data
  return {
    achievementIcons: LearnAchievementIcons.safeParse(settings.achievementIcons).data ?? {},
    ...(home && { home }),
  }
}

export async function saveLearnCabinetSettings(
  db: Db,
  siteId: string,
  input: LearnCabinetSettingsUpdate,
) {
  // Меняем ключи обучения одним запросом, чтобы параллельное сохранение SEO не затёрло их.
  const [site] = await db
    .update(sites)
    .set({ settings: sql`${sites.settings} || ${JSON.stringify(input)}::jsonb` })
    .where(eq(sites.id, siteId))
    .returning({ settings: sites.settings })
  return site && readLearnCabinetSettings(site.settings)
}
