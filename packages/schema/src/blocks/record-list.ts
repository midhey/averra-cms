import { z } from 'zod'
import { defineBlock } from '../define-block'
import { CustomFieldName, RecordTypeKey } from '../field-keys'
import { Uuid } from '../id'

/** Сколько записей можно выбрать вручную: столько же, сколько в поле-связи */
export const RECORD_PICK_MAX = 50

/**
 * Список записей типа: услуги на главной, портфолио в его разделе. Данные записей блок не хранит —
 * их даёт снимок сайта, поэтому новая запись появляется в списке сама. Чего у типа нет (удалили
 * поле, сняли запись с сайта), то просто не выводится. Незаполненный «тип» схема пропускает, чтобы
 * блок можно было поставить на страницу; опубликовать с ним не даст recordBlockIssues
 */
export const recordList = defineBlock({
  type: 'record-list',
  title: 'Список записей',
  description: 'Карточки или строки записей: услуги, портфолио, свой тип',
  category: 'sales',
  props: z.strictObject({
    title: z.string().trim().max(120).optional().meta({ title: 'Заголовок' }),
    source: z
      .enum(['type', 'relation'])
      .default('type')
      .meta({
        title: 'Откуда записи',
        description: '«Из поля записи» — только в шаблоне страницы записи',
        'x-enum-titles': { type: 'Все записи типа', relation: 'Из поля записи' },
      }),
    recordType: RecordTypeKey.optional().meta({
      title: 'Что показать',
      description: 'Ключ типа записей',
      'x-widget': 'record-type',
    }),
    relation: CustomFieldName.optional().meta({
      title: 'Поле записи',
      description: 'Поле-связь записи, страница которой открыта',
      'x-widget': 'record-relation',
    }),
    pick: z
      .enum(['order', 'manual'])
      .default('order')
      .meta({
        title: 'Какие',
        'x-enum-titles': { order: 'По порядку', manual: 'Выбрать самому' },
      }),
    records: z.array(Uuid('Нужен id записи')).max(RECORD_PICK_MAX).default([]).meta({
      title: 'Записи',
      description: 'Для «Выбрать самому»: в этом порядке',
      'x-widget': 'records',
    }),
    limit: z
      .int()
      .min(1)
      .max(500)
      .optional()
      .meta({
        title: 'Сколько',
        description: `Пусто, если нужны все. На странице записи — не больше ${RECORD_PICK_MAX}`,
      }),
    view: z
      .enum(['cards', 'rows'])
      .default('cards')
      .meta({ title: 'Вид', 'x-enum-titles': { cards: 'Карточки', rows: 'Строки' } }),
    // Скрытые, а не показанные: поле, которое добавили в карточку позже, видно сразу, и пример
    // блока не обязан знать поля типа
    hiddenFields: z.array(CustomFieldName).max(30).default([]).meta({
      title: 'Не показывать поля',
      description: 'Ключи полей «в карточке», которых в этом списке не будет',
      'x-widget': 'record-card-fields',
    }),
    filter: z.boolean().default(false).meta({
      title: 'Фильтр над списком',
      description: 'Для услуг не нужен, в портфолио отбирает работы по услуге',
    }),
    button: z
      .string()
      .trim()
      .max(40)
      .optional()
      .meta({ title: 'Кнопка под списком', description: 'Ведёт в раздел. Пусто, если не нужна' }),
  }),
  example: { title: 'Чем мы можем помочь' },
})
