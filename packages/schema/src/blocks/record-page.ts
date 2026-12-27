import { z } from 'zod'
import { Button } from '../common'
import { defineBlock } from '../define-block'
import { CustomFieldName } from '../field-keys'

// Блоки шаблона страницы записи: показывают поля той записи, чья страница открыта. На обычной
// странице записи нет, поэтому их туда не ставят (recordBlockIssues)

/** Начало страницы записи: название (h1), краткий текст, выделенное поле и фото — из записи */
export const recordHero = defineBlock({
  type: 'record-hero',
  title: 'Запись: начало страницы',
  description: 'Название, краткий текст, цена и фото записи. Только в шаблоне страницы записи',
  category: 'start',
  props: z.strictObject({
    button: Button.optional().meta({ title: 'Кнопка' }),
  }),
  example: {},
})

const RecordFieldItem = z.strictObject({
  field: CustomFieldName.meta({ title: 'Поле', 'x-widget': 'record-field' }),
  title: z
    .string()
    .trim()
    .max(120)
    .optional()
    .meta({ title: 'Заголовок', description: 'Пусто — название поля' }),
})

/** Поля записи по порядку, у каждого свой заголовок. Пустое поле не оставляет ни заголовка, ни места */
export const recordFields = defineBlock({
  type: 'record-fields',
  title: 'Запись: поля',
  description: 'Выбранные поля записи с заголовками. Только в шаблоне страницы записи',
  category: 'about',
  props: z
    .strictObject({
      items: z.array(RecordFieldItem).max(30).default([]).meta({ title: 'Поля' }),
    })
    .superRefine(({ items }, ctx) => {
      const seen = new Set<string>()
      items.forEach(({ field }, index) => {
        if (seen.has(field)) {
          ctx.addIssue({
            code: 'custom',
            path: ['items', index, 'field'],
            message: `Поле «${field}» уже есть в списке`,
          })
        }
        seen.add(field)
      })
    }),
  example: {},
})

/** Типы блоков, которые ставят только в шаблон страницы записи */
const TEMPLATE_BLOCKS: ReadonlySet<string> = new Set([recordHero.type, recordFields.type])
export const isRecordTemplateBlock = (type: string) => TEMPLATE_BLOCKS.has(type)
