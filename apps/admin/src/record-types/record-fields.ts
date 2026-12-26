import {
  type CustomFieldInput,
  canBeHighlighted,
  canBeInCard,
  RECORD_FIELD_TYPES,
  RECORD_LIMITS,
  RECORD_TITLE_FIELD,
  type RecordField,
  type RecordFieldInput,
  type RecordFieldType,
} from '@averra/schema'
import { changeFieldType, fieldTypesAt, suggestKey } from '../custom-blocks/custom-block-format'

type RecordTypeRef = { key: string; title: string }

/** Виды полей записи. Связь — только когда на сайте есть с чем связывать */
export const recordFieldKinds = (types: readonly RecordTypeRef[]): RecordFieldType[] => [
  ...fieldTypesAt(1),
  ...(types.length > 0 ? (['relation'] as const) : []),
]

/** Вид словами для таблицы полей: у связи — с кем она */
export const recordFieldKindLabel = (field: RecordFieldInput, types: readonly RecordTypeRef[]) =>
  field.type === 'relation'
    ? `Связь с «${types.find(({ key }) => key === field.recordType)?.title ?? field.recordType}»`
    : RECORD_FIELD_TYPES[field.type]

/**
 * Другой вид поля: ключ, подпись и обязательность остаются. Признаки карточки — только если новый
 * вид их умеет: иначе тип не сохранить, а выключить их в форме уже нечем
 */
export function changeRecordFieldKind(
  field: RecordFieldInput,
  kind: RecordFieldType,
  types: readonly RecordTypeRef[],
): RecordFieldInput {
  const { name, label, hint, required, inCard = false, highlight = false } = field
  const next: RecordFieldInput =
    kind === 'relation'
      ? {
          type: 'relation',
          name,
          label,
          ...(hint !== undefined && { hint }),
          required: required ?? false,
          recordType: types[0]?.key ?? '',
          max: RECORD_LIMITS.relation,
        }
      : changeFieldType(field as CustomFieldInput, kind)
  const shown = inCard && canBeInCard(next as RecordField)
  return { ...next, inCard: shown, highlight: shown && highlight && canBeHighlighted(next) }
}

/** Ключ поля из подписи, свободный в типе. title занят названием записи */
export function suggestFieldName(label: string, taken: readonly string[]) {
  const base = suggestKey(label, 'field').replaceAll('-', '_')
  const used = new Set([...taken, RECORD_TITLE_FIELD])
  if (!used.has(base)) return base
  let n = 2
  while (used.has(`${base.slice(0, 36)}_${n}`)) n += 1
  return `${base.slice(0, 36)}_${n}`
}

/** Новое поле — текст: остальное человек выбирает в окне */
export const newRecordField = (): RecordFieldInput => ({
  type: 'text',
  name: '',
  label: '',
  required: false,
  maxLength: 200,
  inCard: false,
  highlight: false,
})
