import { z } from 'zod'
import { Uuid } from '../id'
import { LearnAchievementIcons, LearnAchievementSettings } from './achievements'

export const learnCabinetHomeLimits = { note: 120, title: 200, subtitle: 500 } as const

const copy = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Не больше ${max} символов`)
    .transform((value) => value || undefined)
    .optional()

export const LearnCabinetHome = z.strictObject({
  style: z.enum(['notebook', 'plain']).optional(),
  note: copy(learnCabinetHomeLimits.note),
  title: copy(learnCabinetHomeLimits.title),
  subtitle: copy(learnCabinetHomeLimits.subtitle),
})
export type LearnCabinetHome = z.infer<typeof LearnCabinetHome>

export const LearnCabinetLogo = z
  .strictObject({ light: Uuid(), dark: Uuid().optional() })
  .meta({ title: 'Логотип кабинета' })

export const LearnCabinetSettings = z.strictObject({
  achievementIcons: LearnAchievementIcons,
  achievements: LearnAchievementSettings.optional(),
  home: LearnCabinetHome.optional(),
  logo: LearnCabinetLogo.optional(),
})
export type LearnCabinetSettings = z.infer<typeof LearnCabinetSettings>

// Разные разделы сохраняются независимо. Для удаления логотипа передаётся null.
export const LearnCabinetSettingsUpdate = LearnCabinetSettings.partial().extend({
  logo: LearnCabinetLogo.nullable().optional(),
})
export type LearnCabinetSettingsUpdate = z.infer<typeof LearnCabinetSettingsUpdate>
