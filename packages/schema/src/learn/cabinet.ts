import { z } from 'zod'
import { Uuid } from '../id'
import { Theme } from '../theme'
import { LearnCabinetAchievement, learnAchievementLimits, learnAchievements } from './achievements'
import { LearnAudioMap } from './audio'
import { LearnCabinetSettingsUpdate } from './cabinet-settings'
import { LearnAccess, LearnKey } from './common'
import { LearnCourseOutline, LearnLessonContent } from './course'
import { LearnPlacementBank } from './placement'
import { LearnProgressImport } from './progress-import'

// Достижения и логотип кабинет получает готовыми, а null у переноса прогресса — только команда
// сброса настройки
const cabinetSettings = LearnCabinetSettingsUpdate.omit({
  achievements: true,
  logo: true,
  progressImport: true,
})

export const LearnCabinetTheme = z.object({
  ...cabinetSettings.shape,
  progressImport: LearnProgressImport.optional(),
  achievements: z
    .array(LearnCabinetAchievement)
    .max(learnAchievements.length + learnAchievementLimits.custom)
    .optional(),
  name: z.string(),
  theme: Theme,
  brand: z
    .object({
      text: z.string(),
      mark: z.string(),
      logoUrl: z.string().nullable(),
      imageOnly: z.boolean().optional(),
      inverseUrl: z.string().nullable().optional(),
      flourish: z.object({ highlight: z.string() }).optional(),
    })
    .optional(),
  siteUrl: z.string().nullable().optional(),
  siteButton: z.object({ label: z.string(), href: z.string(), newTab: z.boolean() }).optional(),
  // Галочка «Липкая шапка» сайта; в прежних офлайн-копиях её нет, тогда шапка липкая.
  stickyHeader: z.boolean().optional(),
  contacts: z
    .object({
      phone: z.string(),
      email: z.string(),
      address: z.string(),
      socials: z.array(
        z.object({ href: z.string(), label: z.string(), short: z.string().optional() }),
      ),
    })
    .nullish(),
  account: z.object({ policyUrl: z.string().nullable() }).nullish(),
  salesEnabled: z.boolean().optional(),
  voiceEnabled: z.boolean().optional(),
})
export type LearnCabinetTheme = z.infer<typeof LearnCabinetTheme>

// В прежних офлайн-копиях списка курсов оглавления ещё нет.
export const LearnCabinetCatalog = z.array(LearnCourseOutline.partial({ units: true }))
export const LearnCabinetAccess = z.array(
  z.object({
    slug: LearnKey,
    title: z.string(),
    hasFreeLessons: z.boolean(),
    grants: z.array(
      z.object({
        id: Uuid(),
        module: z.string().nullable(),
        unit: z.string().nullable(),
        lesson: z.string().nullable(),
        expiresAt: z.iso.datetime({ precision: 3 }).nullable(),
      }),
    ),
  }),
)
export type LearnCabinetAccess = z.infer<typeof LearnCabinetAccess>
export const LearnCabinetLesson = LearnLessonContent.extend({
  id: LearnKey,
  access: LearnAccess,
  referenceSlug: LearnKey.optional(),
  audio: LearnAudioMap.optional(),
})
export const LearnCabinetPlacement = z.object({
  questions: LearnPlacementBank,
  audio: LearnAudioMap.optional(),
})
export const LearnCabinetProducts = z.object({
  offerUrl: z.string().nullable(),
  test: z.boolean().nullable().default(null),
  items: z.array(
    z.object({
      id: Uuid(),
      title: z.string(),
      priceKopecks: z.number(),
      durationDays: z.number().nullable(),
      course: z.string().nullable(),
      module: z.string().nullable(),
      moduleId: LearnKey.nullable(),
      unit: z.string().nullable(),
      unitKey: LearnKey.nullable(),
      // Версия условий покупки: кабинет возвращает её при оплате. У прежнего API поля нет
      version: z.string().optional(),
    }),
  ),
})
