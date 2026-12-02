import { z } from 'zod'
import { LearnKey } from './common'
import { LearnExercise } from './exercises'

export const LearnTextPairs = z.array(z.tuple([z.string(), z.string()])).min(1)

export const LearnVocabItem = z.object({
  word: z.string(),
  ipa: z
    .string()
    .regex(/^\/[^/]+\/$/, 'Транскрипция IPA должна быть в косых чертах')
    .optional(),
  translation: z.string(),
  example: z.string().optional(),
})

export const LearnDialogue = z.object({
  title: z.string(),
  context: z.string().optional(),
  lines: z
    .array(
      z.object({ speaker: z.string(), text: z.string().min(2), translation: z.string().min(2) }),
    )
    .min(1),
})

export const LearnSource = z.object({
  title: z.string(),
  url: z.url({ protocol: /^https$/ }),
  license: z.string().optional(),
})

const block = <T extends string, S extends z.ZodType>(type: T, props: S) =>
  z.object({ id: LearnKey, type: z.literal(type), props })

export const learnBlockTypes = {
  theory: block(
    'theory',
    z.object({
      text: z.string().min(1).meta({
        'x-text-body': true,
        description:
          'Пустая строка — новый абзац. «- » — пункт списка, «## » — подзаголовок, «**текст**» — жирный текст.',
      }),
    }),
  ),
  examples: block('examples', z.object({ items: LearnTextPairs })),
  vocabulary: block('vocabulary', z.object({ items: z.array(LearnVocabItem).min(1) })),
  dialogue: block('dialogue', LearnDialogue),
  exercise: block('exercise', LearnExercise),
  summary: block('summary', z.object({ items: z.array(z.string().min(1)).min(1) })),
  phrases: block('phrases', z.object({ title: z.string().optional(), items: LearnTextPairs })),
  sources: block('sources', z.object({ items: z.array(LearnSource).min(1) })),
}

const { theory, ...otherBlockTypes } = learnBlockTypes
export const LearnBlock = z.discriminatedUnion('type', [theory, ...Object.values(otherBlockTypes)])
export type LearnBlock = z.infer<typeof LearnBlock>
