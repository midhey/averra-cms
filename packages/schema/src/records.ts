import { z } from 'zod'
import {
  BooleanFieldDef,
  CUSTOM_BLOCK_LIMITS,
  CUSTOM_FIELD_TYPES,
  type CustomField,
  type CustomFieldInput,
  customFieldBase,
  customFieldSchema,
  fieldTreeIssues,
  GroupFieldDef,
  ImageFieldDef,
  LinkFieldDef,
  NumberFieldDef,
  RepeaterFieldDef,
  SelectFieldDef,
  TextareaFieldDef,
  TextFieldDef,
} from './custom-blocks'
import { stableJson } from './draft-version'
import { CustomFieldName, RecordTypeKey } from './field-keys'
import { Uuid } from './id'
import { ExistingPageSlug, PageDraftVersion, PageSegment, PageSeo, PageTitle } from './page'

export { RecordTypeKey }

/**
 * Записи: услуги, портфолио, свои типы. Тип — набор полей (те же поля, что у своих блоков, плюс
 * связь с другим типом), запись — название и значения этих полей. Из определения типа строится
 * Zod-схема значений — одна для API, админки и MCP
 */

export const RECORD_LIMITS = {
  /** Типов на сайт */
  types: 20,
  /** Записей у типа */
  records: 500,
  /** Записей в одном поле-связи */
  relation: 50,
  /** Знаков в JSON значений записи: у API нет общего предела тела */
  content: 200_000,
} as const

/** Название записи — не поле типа: колонка записи, есть всегда и всегда обязательно */
export const RECORD_TITLE_FIELD = 'title'

/** Виды полей записи: поля своих блоков и связь */
export const RECORD_FIELD_TYPES = {
  ...CUSTOM_FIELD_TYPES,
  relation: 'Связь с записями',
} as const
export type RecordFieldType = keyof typeof RECORD_FIELD_TYPES

/** Как поле показывают в карточке записи и в столбцах списка админки */
type CardFlags = {
  /** «В карточке»: блок «Список записей» и столбец в админке */
  inCard: boolean
  /** «Выделить в карточке»: жирная строка — обычно цена */
  highlight: boolean
}
type CardFlagsInput = { inCard?: boolean | undefined; highlight?: boolean | undefined }

type RelationFieldBase = {
  type: 'relation'
  name: string
  label: string
  hint?: string | undefined
  /** Ключ типа, с записями которого связь */
  recordType: string
}
export type RelationField = RelationFieldBase & { required: boolean; max: number }
export type RecordField = (CustomField | RelationField) & CardFlags
export type RecordFieldInput = (
  | CustomFieldInput
  | (RelationFieldBase & { required?: boolean | undefined; max?: number | undefined })
) &
  CardFlagsInput

const card = {
  inCard: z.boolean().default(false),
  highlight: z.boolean().default(false),
}

const RelationFieldDef = z.strictObject({
  type: z.literal('relation'),
  ...customFieldBase,
  recordType: RecordTypeKey,
  max: z.int().min(1).max(RECORD_LIMITS.relation).default(RECORD_LIMITS.relation),
  ...card,
})

/**
 * Поле типа записей. Внутри повторителя и группы — обычные поля своих блоков: связь бывает только
 * на верхнем уровне, а признаки карточки у вложенных полей ничего бы не значили
 */
export const RecordFieldDef: z.ZodType<RecordField, RecordFieldInput> = z.discriminatedUnion(
  'type',
  [
    TextFieldDef.extend(card),
    TextareaFieldDef.extend(card),
    NumberFieldDef.extend(card),
    BooleanFieldDef.extend(card),
    SelectFieldDef.extend(card),
    LinkFieldDef.extend(card),
    ImageFieldDef.extend(card),
    RepeaterFieldDef.extend(card),
    GroupFieldDef.extend(card),
    RelationFieldDef,
  ],
)

/** Фото записи: картинка или повторитель, в котором одна картинка («Фотографии» в портфолио) */
export const isPhotoField = (field: RecordField | CustomField) =>
  field.type === 'image' ||
  (field.type === 'repeater' && field.fields.length === 1 && field.fields[0]?.type === 'image')

/** Можно ли показать поле в карточке: группе и повторителю без картинок там нет места */
export const canBeInCard = (field: RecordField | CustomField) =>
  isPhotoField(field) || (field.type !== 'repeater' && field.type !== 'group')

/** Можно ли выделить поле в карточке жирной строкой */
export const canBeHighlighted = (field: { type: RecordFieldType }) =>
  field.type === 'text' || field.type === 'number' || field.type === 'select'

type Issue = { path: (string | number)[]; message: string }

/** Правила карточки: одно фото, один краткий текст, одна выделенная строка */
function cardIssues(fields: readonly RecordField[]): Issue[] {
  const issues: Issue[] = []
  const once = (test: (field: RecordField) => boolean, key: string, message: string) => {
    let first = true
    fields.forEach((field, index) => {
      if (!test(field)) return
      if (!first) issues.push({ path: ['fields', index, key], message })
      first = false
    })
  }
  fields.forEach((field, index) => {
    if (field.inCard && !canBeInCard(field)) {
      issues.push({
        path: ['fields', index, 'inCard'],
        message: 'Группу и повторитель в карточке не показать. Исключение — повторитель с фото',
      })
    }
    if (field.highlight && !field.inCard) {
      issues.push({
        path: ['fields', index, 'highlight'],
        message: 'Выделить можно только поле, которое есть в карточке',
      })
    } else if (field.highlight && !canBeHighlighted(field)) {
      issues.push({
        path: ['fields', index, 'highlight'],
        message: 'Выделить можно текст, число или выбор из списка',
      })
    }
  })
  once(
    (field) => field.inCard && isPhotoField(field),
    'inCard',
    'Фото в карточке одно: уберите из неё другое поле с картинкой',
  )
  once(
    (field) => field.inCard && field.type === 'textarea',
    'inCard',
    'Краткий текст в карточке один: уберите из неё другое многострочное поле',
  )
  once((field) => field.highlight, 'highlight', 'Выделенная строка в карточке одна')
  return issues
}

/** Поля типа: связь — вместе с обычными; название записи сюда не входит */
export const RecordFields = z
  .array(RecordFieldDef)
  .max(CUSTOM_BLOCK_LIMITS.fieldsPerLevel)
  .superRefine((fields, ctx) => {
    fields.forEach((field, index) => {
      if (field.name === RECORD_TITLE_FIELD) {
        ctx.addIssue({
          code: 'custom',
          path: [index, 'name'],
          message: 'Ключ title занят названием записи: выберите другой',
        })
      }
    })
    for (const issue of [...fieldTreeIssues(fields, ['fields'], 'типе'), ...cardIssues(fields)]) {
      // Пути выше считаны от поля fields типа, а здесь — сам список
      ctx.addIssue({ code: 'custom', path: issue.path.slice(1), message: issue.message })
    }
  })

/** Название раздела: «Услуги» — так тип называется в меню админки */
export const RecordTypeTitle = z.string().trim().min(1).max(60)
/** Слово для «Добавить…» в винительном падеже: «услугу» */
export const RecordTypeAccusative = z.string().trim().min(1).max(40)

/**
 * Настройки типа — экран с одной кнопкой «Сохранить»: действуют сразу, без черновика. section —
 * адрес страницы раздела, null — раздела нет (тогда у записей нет и адресов)
 */
export const RecordTypeSave = z.strictObject({
  title: RecordTypeTitle,
  accusative: RecordTypeAccusative,
  section: ExistingPageSlug.nullable(),
  sectionPage: Uuid().optional(),
  ownPages: z.boolean(),
  fields: RecordFields,
  updatedAt: PageDraftVersion.optional(),
})
export type RecordTypeSave = z.infer<typeof RecordTypeSave>
export type RecordTypeSaveInput = z.input<typeof RecordTypeSave>

/**
 * Порядок типов в меню: ключи всех типов сайта. before — порядок, который видел человек: другой с тех
 * пор — отказ, а не чужая перестановка, затёртая старой вкладкой
 */
export const RecordTypeOrder = z.strictObject({
  keys: z.array(RecordTypeKey).max(RECORD_LIMITS.types),
  before: z.array(RecordTypeKey).max(RECORD_LIMITS.types).optional(),
})

/** Создание типа из предустановки. createSection — «Создать и страницу раздела» */
export const NewRecordType = z.discriminatedUnion('preset', [
  z.strictObject({ preset: z.literal('services'), createSection: z.boolean().default(true) }),
  z.strictObject({ preset: z.literal('portfolio'), createSection: z.boolean().default(true) }),
  z.strictObject({
    preset: z.literal('custom'),
    key: RecordTypeKey,
    title: RecordTypeTitle,
    accusative: RecordTypeAccusative,
    createSection: z.boolean().default(true),
  }),
])
export type NewRecordType = z.infer<typeof NewRecordType>
export type NewRecordTypeInput = z.input<typeof NewRecordType>

/** Адрес шаблона страницы записи в таблице страниц: дефис в начале PageSlug не пропускает */
export const recordTemplateSlug = (key: string) => `-${key}`
/** Ключ типа по адресу шаблона, или undefined — это не адрес шаблона */
export function recordTemplateKey(slug: string): string | undefined {
  const key = RecordTypeKey.safeParse(slug.slice(1))
  return slug.startsWith('-') && key.success ? key.data : undefined
}

/**
 * Черновик шаблона перед записью в базу: noindex стоит всегда. Своего адреса у шаблона нет, а прежняя
 * версия Averra после отката увидела бы в нём обычную страницу — в поиск она попасть не должна
 */
export const recordTemplateDraft = <T extends { seo?: PageSeo | undefined }>(content: T): T => ({
  ...content,
  seo: { ...content.seo, noindex: true },
})

// ── Значения ────────────────────────────────────────────────────────────────────────────────

type Values = Record<string, unknown>
const isObject = (value: unknown): value is Values =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * Поле без требований полноты: черновик сохраняют и наполовину заполненным. Виды и пределы
 * остаются — то, что в поле не влезет никогда, лучше сказать сразу. Умолчания уходят: иначе
 * стёртое поле заполнялось бы само
 */
function relaxed(field: CustomField): CustomField {
  switch (field.type) {
    case 'text':
    case 'textarea':
      return { ...field, required: false, minLength: undefined, default: undefined }
    case 'number':
      return { ...field, required: false, default: undefined }
    default:
      return { ...field, required: false }
  }
}

type Stage = 'draft' | 'publish'

const fieldMeta = (field: RecordField | CustomField) => ({
  title: field.label,
  ...(field.hint ? { description: field.hint } : {}),
})

/** Поля одного уровня: самой записи, группы или пункта повторителя — правила у всех одни */
const valuesObject = (fields: readonly (RecordField | CustomField)[], stage: Stage) =>
  z.strictObject(Object.fromEntries(fields.map((field) => [field.name, valueSchema(field, stage)])))

function valueSchema(field: RecordField | CustomField, stage: Stage): z.ZodType {
  const required = stage === 'publish' && field.required
  if (field.type === 'relation') {
    const list = z.array(Uuid('Нужен id записи')).max(field.max)
    const meta = { ...fieldMeta(field), 'x-widget': 'relation', 'x-record-type': field.recordType }
    return required ? list.min(1).meta(meta) : list.default([]).meta(meta)
  }
  if (field.type === 'select') {
    // У своего блока без выбора берётся первый вариант. В записях так нельзя: добавленное в тип
    // поле сказало бы о сотне опубликованных записей то, чего никто не выбирал
    const values = field.options.map((option) => option.value) as [string, ...string[]]
    const meta = {
      ...fieldMeta(field),
      'x-enum-titles': Object.fromEntries(
        field.options.map((option) => [option.value, option.label]),
      ),
    }
    const choice = z.enum(values)
    if (field.default === undefined || stage === 'draft') {
      // Форма не отмечает за человека первый вариант, даже когда ответ обязателен
      return (required ? choice : choice.optional()).meta({ ...meta, 'x-unanswered': true })
    }
    return choice.default(field.default).meta(meta)
  }
  // Вложенные поля — по тем же правилам записи, а не своего блока: иначе выбор без ответа внутри
  // группы сам становился бы первым вариантом
  if (field.type === 'group') {
    const group = valuesObject(field.fields, stage)
    return (required ? group : group.optional()).meta(fieldMeta(field))
  }
  if (field.type === 'repeater') {
    const min = stage === 'draft' ? 0 : Math.max(field.min, required ? 1 : 0)
    const list = z
      .array(valuesObject(field.fields, stage))
      .min(min)
      .max(field.max)
      // Пустые пункты сайт пропускает, и без них список мог бы молча пропасть целиком (siteValue)
      .refine((items) => items.filter((item) => !isEmptyRecordValue(item)).length >= min, {
        error: `Заполненных пунктов нужно не меньше ${min}: пустые на сайт не попадают`,
      })
    return (min === 0 ? list.default([]) : list).meta(fieldMeta(field))
  }
  return customFieldSchema(stage === 'draft' ? relaxed(field) : field)
}

const schemas: Record<Stage, WeakMap<readonly RecordField[], z.ZodObject>> = {
  draft: new WeakMap(),
  publish: new WeakMap(),
}

/**
 * Схема значений записи. draft — для сохранения черновика и формы (обязательное можно оставить
 * пустым), publish — для публикации
 */
export function recordValuesSchema(fields: readonly RecordField[], stage: Stage): z.ZodObject {
  const cached = schemas[stage].get(fields)
  if (cached) return cached
  const schema = valuesObject(fields, stage)
  schemas[stage].set(fields, schema)
  return schema
}

/** Содержимое записи: значения полей и SEO. Название — отдельно, как у страницы */
export const RecordContent = z.strictObject({
  values: z.record(z.string(), z.unknown()).default({}),
  seo: PageSeo.optional(),
})
export type RecordContent = z.infer<typeof RecordContent>
export type RecordContentInput = z.input<typeof RecordContent>

/** Пустое значение: на сайте такого поля нет. false — «нет», а не ответ */
export function isEmptyRecordValue(value: unknown): boolean {
  if (value === undefined || value === null || value === false) return true
  if (typeof value === 'string') return value.trim() === ''
  if (Array.isArray(value)) return value.every(isEmptyRecordValue)
  return isObject(value) && Object.values(value).every(isEmptyRecordValue)
}

/**
 * Подходит ли значение виду поля — без пределов: длинный текст человек ещё сократит. typing —
 * значение из формы, которую сейчас заполняют: недописанное число там ещё текст («-», «1 5»), а у
 * ссылки может не быть адреса
 */
function sameKind(field: RecordField | CustomField, value: unknown, typing: boolean): boolean {
  switch (field.type) {
    case 'text':
    case 'textarea':
    case 'select':
      return typeof value === 'string'
    case 'number':
      return typeof value === 'number' || (typing && typeof value === 'string')
    case 'boolean':
      return typeof value === 'boolean'
    case 'relation':
      return Array.isArray(value) && value.every((item) => typeof item === 'string')
    case 'image':
      return isObject(value) && 'mediaId' in value
    case 'link':
      return isObject(value) && (typing || 'href' in value)
    case 'group':
      return isObject(value)
    case 'repeater':
      return Array.isArray(value) && value.every(isObject)
  }
}

function valuesOfKind(
  fields: readonly (RecordField | CustomField)[],
  values: unknown,
  typing: boolean,
): Values {
  if (!isObject(values)) return {}
  return Object.fromEntries(
    fields.flatMap((field) => {
      const value = values[field.name]
      if (value === undefined || !sameKind(field, value, typing)) return []
      if (field.type === 'group') return [[field.name, valuesOfKind(field.fields, value, typing)]]
      if (field.type === 'repeater') {
        const items = value as unknown[]
        return [[field.name, items.map((item) => valuesOfKind(field.fields, item, typing))]]
      }
      return [[field.name, value]]
    }),
  )
}

/**
 * Сохранённые значения полей, которые у типа есть сейчас, — то, что отдаёт API. Значения удалённых
 * полей и другого вида наружу не выходят, на всех уровнях
 */
export const knownRecordValues = (
  fields: readonly (RecordField | CustomField)[],
  stored: unknown,
): Values => valuesOfKind(fields, stored, false)

/**
 * Значения формы записи — только полей, которые у типа есть сейчас. В отличие от сохранённых,
 * недописанное остаётся: отфильтруй его — и поле стиралось бы под руками («1 500» стало бы «00»).
 * Что в поле не число, скажет проверка черновика
 */
export const typedRecordValues = (
  fields: readonly (RecordField | CustomField)[],
  typed: unknown,
): Values => valuesOfKind(fields, typed, true)

/**
 * Значения для записи в базу: присланные — целиком, а от прежних остаются только значения полей,
 * которых у типа сейчас нет. Вернут поле с тем же ключом — вернётся и значение. В повторителе — у
 * пунктов, которые удалось узнать (mergeItems)
 */
export function mergeRecordValues(
  fields: readonly (RecordField | CustomField)[],
  stored: unknown,
  next: Values,
): Values {
  if (!isObject(stored)) return next
  const known = new Map(fields.map((field) => [field.name, field]))
  const kept = Object.fromEntries(Object.entries(stored).filter(([name]) => !known.has(name)))
  const merged = Object.fromEntries(
    Object.entries(next).map(([name, value]) => {
      const field = known.get(name)
      return [
        name,
        field?.type === 'group' && isObject(value)
          ? mergeRecordValues(field.fields, stored[name], value)
          : field?.type === 'repeater' && Array.isArray(value)
            ? mergeItems(field.fields, stored[name], value)
            : value,
      ]
    }),
  )
  return { ...kept, ...merged }
}

/**
 * Пункты повторителя вместе со значениями удалённых полей. Своего id у пункта нет, поэтому прежний
 * узнаётся по содержимому, где бы он теперь ни стоял. Изменённый не узнаётся, даже если он один:
 * тариф могли переименовать, а могли убрать и завести на его месте другой. Одинаковые пункты, часть
 * которых убрали, тоже не различить. Тогда значение пропадает: цена у чужого тарифа хуже пустой
 */
function mergeItems(
  fields: readonly CustomField[],
  stored: unknown,
  next: readonly unknown[],
): unknown[] {
  const rest = Array.isArray(stored) ? stored.filter(isObject) : []
  const content = (item: unknown) =>
    stableJson(
      Object.fromEntries(
        Object.entries(knownRecordValues(fields, item)).filter(
          ([, value]) => !isEmptyRecordValue(value),
        ),
      ),
    )
  const before = Map.groupBy(rest, content)
  const after = Map.groupBy(next, content)
  return next.map((item) => {
    if (!isObject(item)) return item
    const same = content(item)
    const twins = after.get(same) ?? []
    const candidates = before.get(same) ?? []
    const known = candidates.length === twins.length ? candidates[twins.indexOf(item)] : undefined
    return mergeRecordValues(fields, known, item)
  })
}

/**
 * Опубликованные значения для сайта. Правила типа могли поменяться после публикации: поле, которое
 * их не проходит, пропускается — в повторителе и группе только оно, — а сборка идёт дальше
 */
export function siteRecordValues(
  fields: readonly (RecordField | CustomField)[],
  stored: unknown,
): Values {
  const known = knownRecordValues(fields, stored)
  return Object.fromEntries(
    fields.flatMap((field) => {
      const value = known[field.name]
      const kept = siteValue(field, value)
      return kept === undefined || isEmptyRecordValue(kept) ? [] : [[field.name, kept]]
    }),
  )
}

function siteValue(field: RecordField | CustomField, value: unknown): unknown {
  if (field.type === 'group') {
    return value === undefined ? undefined : siteRecordValues(field.fields, value)
  }
  if (field.type === 'repeater') {
    if (!Array.isArray(value)) return undefined
    const items = value
      .map((item) => siteRecordValues(field.fields, item))
      .filter((item) => !isEmptyRecordValue(item))
    return items.length < field.min || items.length > field.max ? undefined : items
  }
  const parsed = valueSchema(field, 'publish').safeParse(value)
  return parsed.success ? parsed.data : undefined
}

/** Поле и значение по пути ошибки. Внутри картинки и ссылки полей типа уже нет */
function fieldAt(
  fields: readonly (RecordField | CustomField)[],
  values: Values,
  path: readonly (string | number)[],
) {
  let inner = fields
  let found: RecordField | CustomField | undefined
  let value: unknown = values
  for (const part of path) {
    value = isObject(value) || Array.isArray(value) ? (value as Values)[part] : undefined
    if (typeof part === 'number') continue
    found = inner.find((field) => field.name === part)
    if (!found) return undefined
    inner = 'fields' in found ? found.fields : []
  }
  return found && { label: found.label, value }
}

/**
 * Ошибки значений записи с путём от записи: content.values.price. Пустое обязательное поле и ключ,
 * которого у типа нет, названы словами: эти ошибки читает человек, а не форма
 */
export function recordValueIssues(fields: readonly RecordField[], values: Values, stage: Stage) {
  const result = recordValuesSchema(fields, stage).safeParse(values)
  return {
    values: result.success ? result.data : values,
    issues: (result.error?.issues ?? []).flatMap((issue) => {
      const at = issue.path.map((part) => part as string | number)
      const path = ['content', 'values', ...at]
      if (issue.code === 'unrecognized_keys') {
        return issue.keys.map((key) => ({
          path: [...path, key],
          message: `Поля с ключом «${key}» у типа записей нет`,
        }))
      }
      const field = fieldAt(fields, values, at)
      const empty = field && isEmptyRecordValue(field.value)
      return [{ path, message: empty ? `Заполните «${field.label}»` : issue.message }]
    }),
  }
}

/** Id записей в полях-связях: по ним проверяют, что записи есть и того типа */
export const recordRelations = (fields: readonly RecordField[], values: Values) =>
  fields.flatMap((field) => {
    if (field.type !== 'relation') return []
    const ids = values[field.name]
    return Array.isArray(ids)
      ? [{ field, ids: ids.filter((id): id is string => typeof id === 'string') }]
      : []
  })

/**
 * Смена вида поля с тем же ключом: значения записей под новым видом не прочитать, поэтому с
 * записями она запрещена. Связь с другим типом — тоже смена вида. Путь — от типа.
 *
 * known — поля, которые у типа когда-либо были (knownFields): значения удалённого поля лежат в
 * записях дальше, и под новым видом старый служебный текст вышел бы на сайт
 */
export function changedFieldKinds(
  before: readonly KnownField[],
  after: readonly KnownField[],
  known: readonly KnownField[] = before,
  path: (string | number)[] = ['fields'],
): Issue[] {
  const byName = (fields: typeof before) => new Map(fields.map((field) => [field.name, field]))
  const [current, former] = [byName(before), byName(known)]
  return after.flatMap((field, index) => {
    const now = current.get(field.name)
    const old = now ?? former.get(field.name)
    if (!old) return []
    const at = [...path, index]
    const otherType = old.type === field.type && old.recordType !== field.recordType
    if (!now && (old.type !== field.type || otherType)) {
      return [
        {
          path: [...at, 'name'],
          message: `Ключ «${field.name}» был у удалённого поля «${old.label}» другого вида, и в записях остались его значения. Возьмите другой ключ`,
        },
      ]
    }
    if (old.type !== field.type) {
      return [
        {
          path: [...at, 'type'],
          message: `Вид поля «${old.label}» не поменять: в записях уже есть его значения. Удалите поле и добавьте другое, с новым ключом`,
        },
      ]
    }
    if (otherType) {
      return [
        {
          path: [...at, 'recordType'],
          message: `Связь «${old.label}» не переключить на другой тип: в записях уже выбраны записи. Добавьте новое поле`,
        },
      ]
    }
    if (!field.fields) return []
    return changedFieldKinds(
      now?.fields ?? [],
      field.fields,
      former.get(field.name)?.fields ?? [],
      [...at, 'fields'],
    )
  })
}

/**
 * Поле, значения которого могут лежать в записях: только вид и название. Не схема поля: у неё
 * пределы нынешних настроек, а удалённых полей в группе со временем больше, чем в неё помещается, —
 * с пределом вся история группы не прочиталась бы и ключи снова считались бы свободными
 */
const KnownFieldDef = z.object({
  name: z.string(),
  type: z.string(),
  label: z.string(),
  recordType: z.string().optional(),
  get fields() {
    return z.array(KnownFieldDef).optional()
  },
})
export type KnownField = z.infer<typeof KnownFieldDef>

/** Прежние поля типа из базы. Непонятное пропускается одно */
export const readKnownFields = (stored: unknown): KnownField[] =>
  (Array.isArray(stored) ? stored : []).flatMap((field) => {
    const parsed = KnownFieldDef.safeParse(field)
    return parsed.success ? [parsed.data] : []
  })

/**
 * Поля, значения которых могут лежать в записях: нынешние и все удалённые, на каждом уровне. У
 * вернувшегося поля — нынешнее определение
 */
export function knownFields(
  known: readonly KnownField[],
  now: readonly KnownField[],
): KnownField[] {
  const former = new Map(known.map((field) => [field.name, field]))
  const names = new Set(now.map((field) => field.name))
  return [
    ...now.map(({ name, type, label, recordType, fields }) => ({
      name,
      type,
      label,
      ...(recordType !== undefined && { recordType }),
      ...(fields && { fields: knownFields(former.get(name)?.fields ?? [], fields) }),
    })),
    ...known.filter((field) => !names.has(field.name)),
  ]
}

/** Значения без картинок, которых больше нет в медиатеке */
export function withoutMedia(value: unknown, gone: ReadonlySet<string>): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => withoutMedia(item, gone)).filter((item) => item !== undefined)
  }
  if (!isObject(value)) return value
  if (typeof value.mediaId === 'string' && gone.has(value.mediaId)) return undefined
  return Object.fromEntries(
    Object.entries(value).flatMap(([name, item]) => {
      const kept = withoutMedia(item, gone)
      return kept === undefined ? [] : [[name, kept]]
    }),
  )
}

// ── Записи в API ────────────────────────────────────────────────────────────────────────────

/** Новая запись: своя часть адреса и название; содержимое можно прислать сразу */
export const NewRecord = z.strictObject({
  slug: PageSegment,
  title: PageTitle,
  content: RecordContent.optional(),
})
export type NewRecord = z.infer<typeof NewRecord>

/** Сохранение черновика записи. updatedAt — версия черновика, как у страницы */
export const RecordDraftSave = z.strictObject({
  // При очистке необязательного поля его ключ исчезает из values.
  cleared: z.array(CustomFieldName).max(CUSTOM_BLOCK_LIMITS.fieldsPerLevel).optional(),
  title: PageTitle,
  content: RecordContent,
  updatedAt: PageDraftVersion.optional(),
})
export type RecordDraftSave = z.infer<typeof RecordDraftSave>

/** Смена адреса записи: своя часть, раздел у всех записей типа общий */
export const RecordMoveInput = z.strictObject({
  slug: PageSegment,
  /** Адрес, который видел человек: перенос не меняет версию черновика, и сверять надо сам адрес */
  from: PageSegment.optional(),
  updatedAt: PageDraftVersion.optional(),
})
export type RecordMoveInput = z.infer<typeof RecordMoveInput>

/** Порядок записей: id всех записей типа. before — как у RecordTypeOrder */
export const RecordOrder = z.strictObject({
  ids: z.array(Uuid()).max(RECORD_LIMITS.records),
  before: z.array(Uuid()).max(RECORD_LIMITS.records).optional(),
})
