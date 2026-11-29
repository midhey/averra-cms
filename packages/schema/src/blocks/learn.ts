import { z } from 'zod'
import { defineBlock } from '../define-block'
import { LearnKey } from '../learn/common'

const courseSlug = LearnKey.optional().meta({ title: 'Курс' })

export const courseProgramme = defineBlock({
  type: 'course-programme',
  title: 'Программа курса',
  description: 'Оглавление опубликованного курса и ссылки на открытый урок и тест уровня',
  category: 'sales',
  props: z.strictObject({ courseSlug }),
  example: {},
})

export const levelTest = defineBlock({
  type: 'level-test',
  title: 'Тест уровня',
  description: 'Приглашение пройти тест уровня в кабинете ученика',
  category: 'sales',
  props: z.strictObject({
    courseSlug,
    text: z.string().trim().min(1).max(300).meta({ title: 'Текст' }),
  }),
  example: { text: 'Определите свой уровень и выберите, с какого урока начать.' },
})

export function isLearnLandingType(type: string) {
  return type === courseProgramme.type || type === levelTest.type
}
