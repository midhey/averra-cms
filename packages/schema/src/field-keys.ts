import { z } from 'zod'

// Ключи полей и типов записей — отдельно от определений: их берут и схемы встроенных блоков
// (record-list ссылается на тип и поле), а определения сами зависят от списка блоков

/** Латиница в нижнем регистре, цифры и дефис между ними: ключ своего блока и типа записей */
export const KEY_PATTERN = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/

// Имена, которые в шаблоне Liquid значат другое: поле с таким ключом было бы недоступно
const RESERVED_FIELD_NAMES: ReadonlySet<string> = new Set([
  'block',
  'forloop',
  'tablerowloop',
  'empty',
  'blank',
  'nil',
  'null',
  'true',
  'false',
  'and',
  'or',
  'contains',
])

/** Ключ поля: имя переменной в шаблоне ({{ title }}) и ключ в данных блока на странице */
export const CustomFieldName = z
  .string()
  .min(1, { abort: true })
  .max(40, { abort: true })
  .regex(/^[a-z][a-z0-9_]*$/, 'Ключ поля: латиница в нижнем регистре, цифры и _, с буквы')
  .refine((name) => !RESERVED_FIELD_NAMES.has(name), 'Это слово занято в шаблоне: выберите другое')

/** Ключи, занятые адресами API и админки (…/record-types/order, …/records/new) */
const RESERVED_TYPE_KEYS: ReadonlySet<string> = new Set(['new', 'order', 'presets', 'preview'])

/**
 * Ключ типа записей: uslugi. Не меняется после создания: по нему тип находят блоки «Список
 * записей» и поля-связи, из него же адрес шаблона (-uslugi) и адрес новой страницы раздела
 */
export const RecordTypeKey = z
  .string()
  .min(2, { abort: true })
  .max(40, { abort: true })
  .regex(KEY_PATTERN, 'Ключ: латиница в нижнем регистре, цифры и дефис между ними, например uslugi')
  .refine((key) => !RESERVED_TYPE_KEYS.has(key), 'Этот ключ занят: выберите другой')
