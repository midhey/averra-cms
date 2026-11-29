import { z } from 'zod'
import { LearnKey, LearnLevel } from './common'

export const LearnPlacementSkill = z.enum(['grammar', 'vocabulary', 'reading', 'listening'])

export const LearnPlacementQuestion = z
  .object({
    id: LearnKey,
    level: LearnLevel,
    skill: LearnPlacementSkill,
    prompt: z.string().min(3),
    passage: z.string().min(1).optional(),
    audio: z.string().min(1).optional(),
    options: z.array(z.string().min(1)).min(3).max(4),
    answer: z.int().min(0),
    explanation: z.string().optional(),
  })
  .refine((question) => question.answer < question.options.length, {
    path: ['answer'],
    error: 'Номер ответа выходит за пределы вариантов',
  })
  .refine((question) => new Set(question.options).size === question.options.length, {
    path: ['options'],
    error: 'Варианты повторяются',
  })
  .refine((question) => (question.skill === 'listening') === Boolean(question.audio), {
    path: ['audio'],
    error: 'Текст озвучки нужен только для аудирования',
  })
  .refine((question) => question.skill !== 'reading' || Boolean(question.passage), {
    path: ['passage'],
    error: 'Нужен текст для чтения',
  })

export const LearnPlacementQuestions = z.array(LearnPlacementQuestion).superRefine((bank, ctx) => {
  const ids = new Set<string>()
  for (const [index, question] of bank.entries()) {
    if (ids.has(question.id)) {
      ctx.addIssue({ code: 'custom', path: [index, 'id'], message: 'Ключ вопроса повторяется' })
    }
    ids.add(question.id)
  }
})
export const LearnPlacementBank = LearnPlacementQuestions.min(1)
export type LearnPlacementBank = z.infer<typeof LearnPlacementBank>
