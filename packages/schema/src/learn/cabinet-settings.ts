import { z } from 'zod'
import { Uuid } from '../id'
import { LearnAchievementIcons, LearnAchievementSettings } from './achievements'
import { LearnProgressImport } from './progress-import'

export const learnCabinetHomeLimits = { note: 120, title: 200, subtitle: 500 } as const

const copy = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Не больше ${max} символов`)
    .transform((value) => value || undefined)
    .optional()

/**
 * Пример задания в коллаже главной (вид «Тетрадь»): подпись листа, фраза с ответом в *звёздочках*,
 * варианты (верный — тот, что в звёздочках) и две записки. Нет — нейтральный пример кабинета
 */
export const LearnCabinetSample = z.strictObject({
  label: copy(40),
  sentence: z
    .string()
    .trim()
    .max(80, 'Не больше 80 символов')
    .refine((text) => /\*[^*]+\*/.test(text), 'Отметьте ответ звёздочками: I *am* a student.'),
  options: z.array(z.string().trim().min(1).max(24)).min(2).max(4),
  mood: copy(60),
  note: copy(60),
})
export type LearnCabinetSample = z.infer<typeof LearnCabinetSample>

export const LearnCabinetHome = z.strictObject({
  style: z.enum(['notebook', 'plain']).optional(),
  note: copy(learnCabinetHomeLimits.note),
  title: copy(learnCabinetHomeLimits.title),
  subtitle: copy(learnCabinetHomeLimits.subtitle),
  sample: LearnCabinetSample.optional(),
})
export type LearnCabinetHome = z.infer<typeof LearnCabinetHome>

export const LearnCabinetLogo = z
  .strictObject({ light: Uuid(), dark: Uuid().optional() })
  .meta({ title: 'Логотип кабинета' })

export const LearnCabinetTutor = z
  .strictObject({ name: copy(60), note: copy(80) })
  .meta({ title: 'Преподаватель' })

export const LearnCabinetSettings = z.strictObject({
  achievementIcons: LearnAchievementIcons,
  achievements: LearnAchievementSettings.optional(),
  home: LearnCabinetHome.optional(),
  logo: LearnCabinetLogo.optional(),
  progressImport: LearnProgressImport.optional(),
  tutor: LearnCabinetTutor.optional(),
})
export type LearnCabinetSettings = z.infer<typeof LearnCabinetSettings>

// Разные разделы сохраняются независимо. Для удаления логотипа и переноса прогресса — null.
export const LearnCabinetSettingsUpdate = LearnCabinetSettings.partial().extend({
  logo: LearnCabinetLogo.nullable().optional(),
  progressImport: LearnProgressImport.nullable().optional(),
})
export type LearnCabinetSettingsUpdate = z.infer<typeof LearnCabinetSettingsUpdate>
