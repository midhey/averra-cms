import { z } from 'zod'
import { LearnKey } from './common'

const text = z.string().trim().min(1)
const paragraph = text.meta({ 'x-multiline': true })

const section = z.object({
  heading: text.max(200).meta({ title: 'Заголовок раздела' }),
  text: paragraph.meta({ title: 'Правило' }),
  formula: z
    .array(text.meta({ title: 'Строка формулы' }))
    .optional()
    .meta({ title: 'Формула' }),
  examples: z
    .array(z.tuple([text.meta({ title: 'Пример' }), text.meta({ title: 'Пояснение к примеру' })]))
    .optional()
    .meta({ title: 'Примеры' }),
})

const question = z
  .object({
    prompt: text,
    options: z.array(text).min(2).max(4),
    answer: z.int().min(0),
    explanation: text,
  })
  .refine(({ answer, options }) => answer < options.length, {
    path: ['answer'],
    message: 'Выберите правильный вариант из списка',
  })

export const LearnReferenceContent = z.object({
  title: text.max(200).meta({ title: 'Название' }),
  description: text.max(170).meta({ title: 'Описание для поиска' }),
  level: text.max(80).meta({ title: 'Уровень', description: 'Например, A1 или «Начальный».' }),
  intro: paragraph.meta({ title: 'Вступление' }),
  sections: z.array(section).min(1).meta({ title: 'Разделы статьи' }),
  mistakes: z
    .array(
      z.object({
        wrong: text.meta({ title: 'Ошибка' }),
        right: text.meta({ title: 'Правильный вариант' }),
        note: paragraph.meta({ title: 'Почему так' }),
      }),
    )
    .min(1)
    .meta({ title: 'Частые ошибки' }),
  quiz: z.array(question).min(1),
  related: z
    .array(LearnKey.meta({ title: 'Ключ статьи' }))
    .refine((keys) => new Set(keys).size === keys.length, 'Ключи связанных статей повторяются')
    .default([])
    .meta({ title: 'Связанные темы' }),
})
export type LearnReferenceContent = z.infer<typeof LearnReferenceContent>

export const LearnReferenceArticle = LearnReferenceContent.extend({ slug: LearnKey })
export type LearnReferenceArticle = z.infer<typeof LearnReferenceArticle>

export const LearnReferenceDraft = z.object({ content: LearnReferenceContent })
export const LearnReferenceParams = z.object({ key: LearnKey })
export const LearnCreateReferenceArticle = LearnReferenceDraft.extend(LearnReferenceParams.shape)

export const learnReferencePath = '/grammar/'
export const learnReferenceArticlePath = (key: string) => `${learnReferencePath}${key}/`
export const learnReferenceCourseAnchor = (slug: string) => `course-${slug}`
export const learnReferenceCoursePath = (slug: string) =>
  `${learnReferencePath}#${learnReferenceCourseAnchor(slug)}`
