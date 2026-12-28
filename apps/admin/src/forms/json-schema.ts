import type { EnumSketch } from '@averra/schema'

/**
 * Та часть JSON Schema, которую понимает конструктор форм. Её же отдаёт Zod через z.toJSONSchema
 */
export type JsonSchema = {
  type?: string
  title?: string
  description?: string
  enum?: readonly (string | number)[]
  default?: unknown
  maxLength?: number
  minimum?: number
  maximum?: number
  pattern?: string
  properties?: Record<string, JsonSchema>
  required?: readonly string[]
  items?: JsonSchema
  prefixItems?: readonly JsonSchema[]
  minItems?: number
  maxItems?: number
  /** Свой виджет вместо обычных полей: пометку ставит схема в @averra/schema (например, Image) */
  'x-widget'?: string
  /** Картинке можно быть SVG (логотип в «Клиентах»): пометку ставит схема Logo */
  'x-allow-svg'?: boolean
  /** Связь с записями: ключ типа, записи которого выбирают (records.ts) */
  'x-record-type'?: string
  /**
   * Строка особого вида — почта или телефон (EmailAddress, PhoneNumber): однострочное поле с
   * нужным type и клавиатурой на телефоне
   */
  'x-input'?: 'email' | 'tel'
  /** Многострочный текст своего блока: поле textarea, даже если текст короткий */
  'x-multiline'?: boolean
  /** Строка с лёгкой разметкой из parseTextBody */
  'x-text-body'?: boolean
  /** Выбор в записи без умолчания: пока человек не выбрал, ответа нет, даже если он обязателен */
  'x-unanswered'?: boolean
  /** Подписи вариантов выбора для людей: значение → подпись (тип поля формы: phone → «Телефон») */
  'x-enum-titles'?: Readonly<Record<string, string>>
  /**
   * Миниатюры вариантов оформления: значение → рисунок на карточке варианта (у первого экрана)
   */
  'x-enum-sketches'?: Readonly<Record<string, EnumSketch>>
}

export type FieldKind =
  | 'text'
  | 'textarea'
  | 'select'
  | 'checkbox'
  | 'number'
  | 'object'
  | 'list'
  | 'tuple'
  | 'image'
  | 'relation'
  | 'unsupported'

/** Каким полем формы показывать значение. Длинный текст — многострочным полем */
export function fieldKind(schema: JsonSchema): FieldKind {
  // Картинка по устройству — объект { mediaId, alt }, но человеку нужен выбор из медиатеки
  if (schema['x-widget'] === 'image') return 'image'
  // Связь — список id, а выбирают записи по названиям
  if (schema['x-widget'] === 'relation') return 'relation'
  if (schema.enum) return 'select'
  switch (schema.type) {
    case 'string':
      // Строка с шаблоном (ссылка и т.п.), почта и телефон всегда однострочные, даже если
      // допускают 254 или 2048 символов
      if (schema['x-multiline'] || schema['x-text-body']) return 'textarea'
      if (schema.pattern || schema['x-input']) return 'text'
      return (schema.maxLength ?? 0) > 150 ? 'textarea' : 'text'
    case 'boolean':
      return 'checkbox'
    case 'number':
    case 'integer':
      return 'number'
    case 'object':
      return 'object'
    case 'array':
      if (schema.prefixItems) return 'tuple'
      // Пункты-объекты (преимущества) и пункты-строки (что входит в тариф) — карточки списка
      return schema.items?.type === 'object' ||
        schema.items?.type === 'string' ||
        schema.items?.prefixItems
        ? 'list'
        : 'unsupported'
    default:
      return 'unsupported'
  }
}

/** Пустое значение для нового элемента: значения по умолчанию и пустые обязательные поля */
export function emptyValue(schema: JsonSchema): unknown {
  if (schema.default !== undefined) return structuredClone(schema.default)
  if (schema['x-unanswered']) return undefined
  if (schema.enum) return schema.enum[0]
  switch (schema.type) {
    case 'string':
      return ''
    case 'array':
      return schema.prefixItems?.map(emptyValue) ?? []
    case 'object': {
      const value: Record<string, unknown> = {}
      for (const key of schema.required ?? []) {
        const child = schema.properties?.[key]
        const empty = child && emptyValue(child)
        if (empty !== undefined) value[key] = empty
      }
      return value
    }
    default:
      return undefined
  }
}

/**
 * Единственное короткое текстовое поле пункта: такой список («Что входит») ставится строками, а не
 * карточками. Ключ поля, null — пункты сами строки, undefined — пункт сложнее одной строки
 */
export function singleLineItem(item: JsonSchema): string | null | undefined {
  const oneLine = (schema: JsonSchema | undefined) =>
    schema?.type === 'string' &&
    !schema.enum &&
    !schema['x-multiline'] &&
    !schema['x-text-body'] &&
    (schema.maxLength ?? 0) <= COUNTER_MAX_LENGTH
  if (oneLine(item)) return null
  const [only, ...others] = Object.entries(item.properties ?? {})
  return only && others.length === 0 && oneLine(only[1]) ? only[0] : undefined
}

/** Предел для полей со счётчиком в одну строку: у адресов и ссылок он отвлекает от ввода */
export const COUNTER_MAX_LENGTH = 300

/** Подпись варианта выбора для людей: из x-enum-titles, иначе само значение */
export const enumLabel = (schema: JsonSchema, option: string | number) =>
  schema['x-enum-titles']?.[String(option)] ?? String(option)

/** Короткий выбор помещается дорожкой сегментов: не больше стольких вариантов… */
const SEGMENTS_MAX_OPTIONS = 4
/** …и подписи не длиннее (иначе на узкой колонке полей дорожка вылезла бы за край) */
const SEGMENTS_MAX_LABEL = 14

/**
 * Каким элементом выбирать из вариантов: варианты оформления с миниатюрами — карточками,
 * короткий выбор («Колонок»: 2, 3, 4) — сегментами, длинный (тип поля формы) — списком
 */
export function enumAppearance(schema: JsonSchema): 'cards' | 'segments' | 'select' {
  const options = schema.enum ?? []
  const sketches = schema['x-enum-sketches']
  if (sketches && options.every((option) => sketches[String(option)] !== undefined)) return 'cards'
  const short = options.every((option) => enumLabel(schema, option).length <= SEGMENTS_MAX_LABEL)
  return options.length <= SEGMENTS_MAX_OPTIONS && short ? 'segments' : 'select'
}

/** Строка по шаблону (ссылка, адрес) — моноширинным: в адресе важен каждый знак */
export const isMonospace = (schema: JsonSchema) =>
  schema.type === 'string' && schema.pattern !== undefined
