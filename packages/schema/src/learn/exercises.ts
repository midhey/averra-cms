import { z } from 'zod'
import { LearnKey } from './common'

const base = z.object({
  id: LearnKey,
  topic: z.string().optional(),
  translation: z.string().optional(),
  explanation: z.string().optional(),
})
const uniqueOptions = (options: string[]) => new Set(options).size === options.length
const options = (max: number) =>
  z.array(z.string().min(1)).min(2).max(max).refine(uniqueOptions, 'Варианты повторяются')

const question = z.object({
  prompt: z.string(),
  answer: z
    .int({
      error: ({ input }) => (input === undefined ? 'Отметьте правильный вариант' : undefined),
    })
    .min(0),
})
const answerInRange = (value: { options: string[]; answer: number }) =>
  value.answer < value.options.length
const rangeError = { path: ['answer'], error: 'Номер ответа выходит за пределы вариантов' }

export const learnExerciseTypes = {
  choice: base
    .extend({
      ...question.shape,
      type: z.literal('choice'),
      options: options(5),
    })
    .refine(answerInRange, rangeError),
  gap: base.extend({
    type: z.literal('gap'),
    prompt: z.string().refine((text) => text.split('___').length === 2, 'Нужен один пропуск ___'),
    answers: z.array(z.string().trim().min(1)).min(1),
    hint: z.string().optional(),
  }),
  order: base.extend({
    type: z.literal('order'),
    prompt: z.string(),
    answer: z.string().trim().min(1),
    alternatives: z.array(z.string()).optional(),
    distractors: z.array(z.string().trim().min(1)).optional(),
  }),
  match: base.extend({
    type: z.literal('match'),
    prompt: z.string(),
    pairs: z
      .array(z.tuple([z.string().min(1), z.string().min(1)]))
      .min(3)
      .max(6)
      .refine(
        (pairs) =>
          uniqueOptions(pairs.map(([left]) => left)) &&
          uniqueOptions(pairs.map(([, right]) => right)),
        'Элементы каждой колонки должны различаться',
      ),
  }),
  listen: base
    .extend({
      ...question.shape,
      type: z.literal('listen'),
      audio: z.string().min(1),
      options: options(4),
    })
    .refine(answerInRange, rangeError),
  dictation: base.extend({
    type: z.literal('dictation'),
    audio: z.string().min(1),
    alternatives: z.array(z.string()).optional(),
  }),
  speak: base.extend({
    type: z.literal('speak'),
    phrase: z.string().min(1),
  }),
  reading: base.extend({
    type: z.literal('reading'),
    title: z.string().optional(),
    passage: z.string().min(80).meta({
      'x-text-body': true,
      description:
        'Пустая строка — новый абзац. «- » — пункт списка, «## » — подзаголовок, «**текст**» — жирный текст.',
    }),
    questions: z
      .array(question.extend({ options: options(4) }).refine(answerInRange, rangeError))
      .min(1)
      .max(5),
  }),
}

const { choice, ...otherExerciseTypes } = learnExerciseTypes
export const LearnExercise = z.discriminatedUnion('type', [
  choice,
  ...Object.values(otherExerciseTypes),
])
export type LearnExercise = z.infer<typeof LearnExercise>
export type LearnExerciseType = LearnExercise['type']
