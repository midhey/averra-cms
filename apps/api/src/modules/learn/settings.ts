import { LearnAchievementIcons, type LearnCabinetSettings } from '@averra/schema'
import { eq, sql } from 'drizzle-orm'
import type { Db } from '../../db/client'
import { sites } from '../../db/schema'

export function readLearnCabinetSettings(settings: Record<string, unknown>): LearnCabinetSettings {
  return { achievementIcons: LearnAchievementIcons.safeParse(settings.achievementIcons).data ?? {} }
}

export async function saveLearnCabinetSettings(
  db: Db,
  siteId: string,
  input: LearnCabinetSettings,
) {
  // Меняем ключи обучения одним запросом, чтобы параллельное сохранение SEO не затёрло их.
  const [site] = await db
    .update(sites)
    .set({ settings: sql`${sites.settings} || ${JSON.stringify(input)}::jsonb` })
    .where(eq(sites.id, siteId))
    .returning({ id: sites.id })
  return site ? input : undefined
}
