import { z } from 'zod'
import { MediaId, mediaMimeTypes } from '../media'
import { LearnKey } from './common'

export const learnAchievementIcons = {
  target: {
    label: 'Мишень',
    path: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M12 7.5a4.5 4.5 0 1 0 0 9a4.5 4.5 0 1 0 0-9M12 11.5v1',
  },
  flag: { label: 'Флаг', path: 'M5 21V4M5 4h12l-2.5 4L17 12H5' },
  books: { label: 'Книги', path: 'M4 20V5h5v15zM9 20V4h5v16zM14.5 5.5l4-1 3 14.5-4 1z' },
  star: {
    label: 'Звезда',
    path: 'M12 3l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.4l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z',
  },
  flame: {
    label: 'Пламя',
    path: 'M12 3c1 3 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3.5 2-4.5 0 2 1 3 2 3 0-3-1-5 1-8.5z',
  },
  calendar: {
    label: 'Календарь',
    path: 'M4 6h16v14H4zM4 10h16M8 3v5M16 3v5M8 14.5h.01M12 14.5h.01M16 14.5h.01M8 17.5h.01',
  },
  book: {
    label: 'Открытая книга',
    path: 'M3 5h6a3 3 0 0 1 3 2 3 3 0 0 1 3-2h6v13h-6a3 3 0 0 0-3 2 3 3 0 0 0-3-2H3zM12 7v13',
  },
  repeat: {
    label: 'Повтор',
    path: 'M17 2l3 3-3 3M4 11V9a4 4 0 0 1 4-4h12M7 22l-3-3 3-3M20 13v2a4 4 0 0 1-4 4H4',
  },
  trophy: {
    label: 'Кубок',
    path: 'M8 21h8M12 16v5M7 4h10v5a5 5 0 0 1-10 0zM7 6H4v1a3 3 0 0 0 3 3M17 6h3v1a3 3 0 0 1-3 3',
  },
  medal: {
    label: 'Медаль',
    path: 'M9 11 5 3h5l2 5 2-5h5l-4 8M12 10a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11zM11 14.5l1-1v4',
  },
  bolt: { label: 'Молния', path: 'M13.5 3 5 13h6l-.5 8L19 11h-6z' },
  heart: {
    label: 'Сердце',
    path: 'M12 20 4.5 12.5A4.6 4.6 0 0 1 11 6l1 1 1-1a4.6 4.6 0 0 1 6.5 6.5z',
  },
  rocket: {
    label: 'Ракета',
    path: 'M9 15l-2-2c2-6 7-9 14-10 0 7-4 12-10 14zM8 10H5l-2 4 4-1M14 16v3l-4 2 1-4M6 17l-3 4 4-3M16 8h.01',
  },
  crown: { label: 'Корона', path: 'm3 7 5 4 4-6 4 6 5-4-2 11H5zM5.5 15h13' },
  clock: { label: 'Часы', path: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2' },
  headphones: {
    label: 'Наушники',
    path: 'M4 14v-2a8 8 0 0 1 16 0v2M4 14h4v6H6a2 2 0 0 1-2-2zM20 14h-4v6h2a2 2 0 0 0 2-2z',
  },
  feather: {
    label: 'Перо',
    path: 'M5 19v-6l8.5-8.5a4.2 4.2 0 0 1 6 6L11 19zM3 21 16 8M8 16h6',
  },
  key: {
    label: 'Ключ',
    path: 'M14 4a5 5 0 0 0-4.5 7L3 17.5V21h3.5l2-2v-2h2l2.5-2.5A5 5 0 1 0 14 4zM15.5 8h.01',
  },
  'circle-check': {
    label: 'Галочка в круге',
    path: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM8 12l2.5 2.5 5.5-5.5',
  },
} as const

export type LearnAchievementIcon = keyof typeof learnAchievementIcons
export const LearnAchievementIcon = z.enum(
  Object.keys(learnAchievementIcons) as LearnAchievementIcon[],
)

export const learnAchievements = [
  { id: 'placement', title: 'Точка отсчёта', description: 'Пройти тест уровня', icon: 'target' },
  { id: 'first-lesson', title: 'Первый шаг', description: 'Завершить первый урок', icon: 'flag' },
  { id: 'ten-lessons', title: 'Десятка', description: 'Завершить 10 уроков', icon: 'books' },
  { id: 'perfect', title: 'Без ошибок', description: 'Пройти урок на 100%', icon: 'star' },
  {
    id: 'streak-3',
    title: 'Три дня подряд',
    description: 'Заниматься 3 дня подряд',
    icon: 'flame',
  },
  { id: 'streak-7', title: 'Неделя', description: 'Заниматься 7 дней подряд', icon: 'calendar' },
  {
    id: 'words-50',
    title: 'Полсотни слов',
    description: 'Собрать 50 слов в словаре',
    icon: 'book',
  },
  {
    id: 'reviews',
    title: 'Повторение — мать учения',
    description: 'Довести 20 слов до интервала в неделю',
    icon: 'repeat',
  },
  { id: 'level', title: 'Уровень взят', description: 'Пройти все уроки уровня', icon: 'trophy' },
] as const satisfies readonly {
  id: string
  title: string
  description: string
  icon: LearnAchievementIcon
}[]

export type LearnAchievementId = (typeof learnAchievements)[number]['id']
const achievementId = z.literal(learnAchievements.map(({ id }) => id))
export const LearnAchievementIcons = z.partialRecord(achievementId, LearnAchievementIcon)
export type LearnAchievementIcons = z.infer<typeof LearnAchievementIcons>

export const learnAchievementLimits = {
  custom: 30,
  title: 120,
  description: 280,
  threshold: 1_000_000,
}
export const learnAchievementMediaTypes = [mediaMimeTypes.png, mediaMimeTypes.svg] as const
export const learnAchievementImagePath = (mediaId: string) =>
  `/api/learn/app/achievement-image/${mediaId}`

export const learnAchievementConditionLabels = {
  lessons: 'Завершено уроков',
  streak: 'Дней занятий подряд',
  words: 'Слов в словаре',
  'learned-words': 'Выучено слов',
  xp: 'Набрано XP',
  placement: 'Пройден тест уровня',
  course: 'Пройден курс',
  level: 'Пройдены все уроки уровня',
} as const
export type LearnAchievementConditionType = keyof typeof learnAchievementConditionLabels

export const LearnAchievementCondition = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.enum(['lessons', 'streak', 'words', 'learned-words', 'xp']),
    threshold: z.int().min(1).max(learnAchievementLimits.threshold),
  }),
  z.strictObject({ type: z.literal('placement') }),
  z.strictObject({ type: z.literal('course'), slug: LearnKey }),
  // Ключ уровня принадлежит курсу. Эта пара работает и на другом сайте с тем же курсом.
  z.strictObject({ type: z.literal('level'), slug: LearnKey, key: LearnKey }),
])
export type LearnAchievementCondition = z.infer<typeof LearnAchievementCondition>

const title = z.string().trim().min(1, 'Введите название').max(learnAchievementLimits.title)
const description = z
  .string()
  .trim()
  .min(1, 'Введите описание')
  .max(learnAchievementLimits.description)
const customId = LearnKey.refine(
  (value) => value.startsWith('custom-'),
  'Ключ своего достижения начинается с custom-',
)
const badge = z.strictObject({
  title,
  description,
  icon: LearnAchievementIcon,
  mediaId: MediaId.optional(),
})
const customBadge = badge.extend({ id: customId, condition: LearnAchievementCondition })
const disabled = z.boolean().optional()

export const LearnAchievementSettings = z.strictObject({
  builtIn: z.partialRecord(
    achievementId,
    z.strictObject({ title: title.optional(), disabled, mediaId: MediaId.optional() }),
  ),
  custom: z
    .array(customBadge.extend({ disabled }))
    .max(learnAchievementLimits.custom)
    .refine((items) => new Set(items.map(({ id }) => id)).size === items.length, {
      message: 'Ключи своих достижений должны быть уникальны',
    }),
})
export type LearnAchievementSettings = z.infer<typeof LearnAchievementSettings>

export const LearnCabinetAchievement = z.union([badge.extend({ id: achievementId }), customBadge])
export type LearnCabinetAchievement = z.infer<typeof LearnCabinetAchievement>

export function cabinetAchievements({
  achievementIcons,
  achievements,
}: {
  achievementIcons?: LearnAchievementIcons | undefined
  achievements?: LearnAchievementSettings | undefined
} = {}): LearnCabinetAchievement[] {
  const builtIn = learnAchievements.flatMap((item) => {
    const change = achievements?.builtIn[item.id]
    return change?.disabled
      ? []
      : [
          {
            ...item,
            title: change?.title ?? item.title,
            icon: achievementIcons?.[item.id] ?? item.icon,
            ...(change?.mediaId && { mediaId: change.mediaId }),
          },
        ]
  })
  return [
    ...builtIn,
    ...(achievements?.custom ?? []).flatMap(({ disabled, ...item }) => (disabled ? [] : [item])),
  ]
}
