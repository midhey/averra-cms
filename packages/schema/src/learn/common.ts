import { z } from 'zod'

// Ключи контента переживают повторный импорт, ссылки и переносы между установками.
export const LearnKey = z
  .string()
  .max(160)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Используйте строчные латинские буквы, цифры и дефисы')
export const LearnLevel = z.enum(['A1', 'A2', 'B1', 'B2', 'C1', 'C2'])

export const englishBookSlugs = { main: 'english', it: 'english-it' } as const

export const LearnAccess = z.enum(['free', 'locked'])
export type LearnAccess = z.infer<typeof LearnAccess>

export function learnLessonAccess(unit: LearnAccess, lesson: LearnAccess | null | undefined) {
  return lesson ?? unit
}
