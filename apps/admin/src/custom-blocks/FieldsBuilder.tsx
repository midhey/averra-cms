import {
  CONTAINER_FIELD_TYPES,
  CUSTOM_BLOCK_LIMITS,
  CUSTOM_FIELD_TYPES,
  type CustomFieldInput,
  type CustomFieldType,
  canBeHighlighted,
  canBeInCard,
  RECORD_FIELD_TYPES,
  RECORD_LIMITS,
  type RecordFieldInput,
} from '@averra/schema'
import { createContext, type RefObject, useContext, useRef, useState } from 'react'
import type { FieldErrors } from '../forms/field-errors'
import { removeAt, replaceAt } from '../forms/list'
import { changeRecordFieldKind, recordFieldKinds } from '../record-types/record-fields'
import { AddItemButton } from '../ui/AddItemButton'
import { IconButton } from '../ui/Button'
import { useConfirm } from '../ui/Confirm'
import { Select, TextInput } from '../ui/Field'
import { focusAfterRemoval } from '../ui/focus-after-removal'
import { ItemActions } from '../ui/ItemActions'
import { Switch } from '../ui/Switch'
import { moveItem } from '../ui/sortable'
import { changeFieldType, fieldTypesAt, newField, numberOf } from './custom-block-format'
import styles from './FieldsBuilder.module.scss'

type Field = CustomFieldInput
/** Поле своего блока или типа записей: у записей есть ещё связь и признаки карточки */
type AnyField = CustomFieldInput | RecordFieldInput
/** Поле объектом: настройки зависят от вида, а меняются одинаково */
type FieldRecord = Record<string, unknown>

type BuilderProps = {
  fields: readonly Field[]
  onChange: (fields: Field[]) => void
  /** Ошибки структуры: путь от определения (fields.0.name) → текст */
  errors: FieldErrors
  /** Путь этого уровня: fields, fields.2.fields */
  path: string
  /** Уровень: 1 — поля блока. На последнем повторителя и группы нет */
  depth?: number
  /** Полей во всём блоке: на вложенных уровнях его считает корень */
  total?: number
  disabled?: boolean
  /**
   * Поля своего вида шапки или подвала: их заполняют в «Шапка и подвал», а не в редакторе
   * страницы — так и подписываем. Задаётся у корня, вложенные уровни берут его из контекста
   */
  place?: boolean
}

/** Где человек видит подсказку поля: у блока страницы — в редакторе, у шапки — в своём разделе */
const HintWhere = createContext('Под полем в редакторе страницы')

/** Полей всего, с вложенными: предел общий, а не только на уровень */
export const countFields = (fields: readonly AnyField[]): number =>
  fields.reduce(
    (sum, field) => sum + 1 + ('fields' in field ? countFields(field.fields as AnyField[]) : 0),
    0,
  )

/** Где лежат поля внутри поля записи: в группе или в пунктах повторителя. undefined — свой блок */
const RecordNesting = createContext<'group' | 'items' | undefined>(undefined)

// У пункта нет id: значение возвращается к тому, который узнали по остальным полям (mergeRecordValues)
const REMOVAL_NOTES = {
  block: 'Его значения в блоках на страницах пропадут после публикации.',
  group:
    'После сохранения типа оно пропадёт из записей и с сайта. Заполненное не сотрётся: если вернуть поле с тем же ключом и видом, значения появятся снова.',
  items:
    'После сохранения типа оно пропадёт из записей и с сайта. Если вернуть поле с тем же ключом и видом, значения появятся снова, но не у пунктов, которые за это время изменили.',
}

let lastKey = 0

/**
 * Постоянные ключи карточек полей. У поля нет id, а объект меняется с каждой буквой подписи,
 * поэтому ключи хранятся рядом и переставляются вместе с полями: карточка (и кнопка «Опустить»
 * в фокусе) уезжает вместе со своим полем. Список сменили не здесь (возврат версии) — длина
 * подгоняется, ключи остаются по местам
 */
function useFieldKeys(length: number) {
  const keys = useRef<number[]>([])
  if (keys.current.length > length) keys.current = keys.current.slice(0, length)
  while (keys.current.length < length) keys.current = [...keys.current, ++lastKey]
  return {
    keys: keys.current,
    move: (from: number, to: number) => {
      keys.current = [...moveItem(keys.current, from, to)]
    },
    remove: (index: number) => {
      keys.current = removeAt(keys.current, index)
    },
  }
}

/**
 * Конструктор полей своего блока, как в ACF: поле — карточка с видом, подписью, ключом и
 * настройками вида; у повторителя и группы — свои поля внутри. Порядок — стрелками: они
 * доступны с клавиатуры и диктору. Ошибки — у настройки, в которой они
 */
export function FieldsBuilder({
  fields,
  onChange,
  errors,
  path,
  depth = 1,
  total,
  disabled,
  place,
}: BuilderProps) {
  const inRecord = useContext(RecordNesting) !== undefined
  const all = total ?? countFields(fields)
  const atLevel = fields.length >= CUSTOM_BLOCK_LIMITS.fieldsPerLevel
  const full = atLevel || all >= CUSTOM_BLOCK_LIMITS.fields
  const keys = useFieldKeys(fields.length)
  // Куда уйти фокусу, когда удалили последнее поле уровня: на «Добавить поле»
  const addButton = useRef<HTMLButtonElement>(null)
  const update = (index: number, field: Field) => onChange(replaceAt(fields, index, field))
  const move = (from: number, to: number) => {
    keys.move(from, to)
    onChange([...moveItem(fields, from, to)])
  }
  const remove = (index: number) => {
    keys.remove(index)
    onChange(removeAt(fields, index))
  }
  const builder = (
    <div className={styles.builder}>
      {errors[path] && <p className={styles.error}>{errors[path]}</p>}
      {fields.length > 0 && (
        <ol className={styles.list}>
          {fields.map((field, index) => (
            <FieldCard
              key={keys.keys[index]}
              field={field}
              index={index}
              count={fields.length}
              path={`${path}.${index}`}
              depth={depth}
              total={all}
              errors={errors}
              disabled={disabled}
              fallbackFocus={addButton}
              onChange={(next) => update(index, next)}
              onMove={move}
              onRemove={() => remove(index)}
            />
          ))}
        </ol>
      )}
      {!disabled && (
        <AddItemButton
          ref={addButton}
          size="small"
          limit={
            atLevel
              ? `На одном уровне не больше ${CUSTOM_BLOCK_LIMITS.fieldsPerLevel} полей`
              : full
                ? `${inRecord ? 'У типа вместе с вложенными' : 'Во всём блоке'} не больше ${CUSTOM_BLOCK_LIMITS.fields} полей`
                : undefined
          }
          onAdd={() => onChange([...fields, newField('text', fields)])}
        >
          {depth === 1 ? 'Добавить поле' : 'Добавить поле внутрь'}
        </AddItemButton>
      )}
    </div>
  )
  if (place === undefined) return builder
  return (
    <HintWhere.Provider
      value={place ? 'Под полем в «Шапка и подвал»' : 'Под полем в редакторе страницы'}
    >
      {builder}
    </HintWhere.Provider>
  )
}

type CardProps = {
  field: Field
  index: number
  count: number
  path: string
  depth: number
  total: number
  errors: FieldErrors
  disabled: boolean | undefined
  /** «Добавить поле» своего уровня: фокус после удаления, если соседних полей нет */
  fallbackFocus: RefObject<HTMLButtonElement | null>
  onChange: (field: Field) => void
  onMove: (from: number, to: number) => void
  onRemove: () => void
}

function FieldCard({
  field,
  index,
  count,
  path,
  depth,
  total,
  errors,
  disabled,
  fallbackFocus,
  onChange,
  onMove,
  onRemove,
}: CardProps) {
  const confirm = useConfirm()
  const nesting = useContext(RecordNesting)
  const name = field.label.trim() || field.name

  // Заголовки карточек по уровню: поля блока — h3 (под «Поля» экрана), вложенные — глубже
  const Heading = depth === 1 ? 'h3' : depth === 2 ? 'h4' : 'h5'
  return (
    <li className={styles.card}>
      <div className={styles.head}>
        <Heading className={styles.title}>
          <span className={styles.number}>{index + 1}.</span> {name}
          <span className={styles.kind}> · {CUSTOM_FIELD_TYPES[field.type]}</span>
        </Heading>
        {!disabled && (
          <ItemActions
            noun="поле"
            name={name}
            index={index}
            count={count}
            onMove={onMove}
            scope="field"
            focus={{ fallback: () => fallbackFocus.current }}
            onRemove={async () => {
              const yes = await confirm({
                title: `Удалить поле «${name}»?`,
                description: REMOVAL_NOTES[nesting ?? 'block'],
                confirmLabel: 'Удалить поле',
                cancelLabel: 'Оставить',
              })
              if (yes) onRemove()
              return yes
            }}
          />
        )}
      </div>
      <FieldSettings
        field={field}
        path={path}
        depth={depth}
        total={total}
        errors={errors}
        disabled={disabled}
        // Без record связь и признаки карточки не появятся: поле остаётся полем своего блока
        onChange={(next) => onChange(next as Field)}
      />
    </li>
  )
}

/** Что ещё умеет поле типа записей: связь, карточка, запрет менять вид */
export type RecordFieldOptions = {
  /** Типы сайта, с записями которых бывает связь */
  types: readonly { key: string; title: string }[]
  /** В записях уже есть значения этого поля: другой вид, ключ и тип связи им не подойдут */
  kindLocked: boolean
}

type FieldSettingsProps = {
  field: AnyField
  path: string
  depth: number
  total: number
  errors: FieldErrors
  disabled?: boolean | undefined
  onChange: (field: AnyField) => void
  /** Поле типа записей, верхний уровень. У вложенных полей этих настроек нет */
  record?: RecordFieldOptions | undefined
}

/** Настройки одного поля: в карточке конструктора блока и в окне поля типа записей */
export function FieldSettings({
  field,
  path,
  depth,
  total,
  errors,
  disabled,
  onChange,
  record: options,
}: FieldSettingsProps) {
  const hintWhere = useContext(HintWhere)
  const outer = useContext(RecordNesting)
  const record = field as FieldRecord
  const error = (key: string) => errors[`${path}.${key}`]
  const set = (key: string, value: unknown) => {
    const next: FieldRecord = { ...record }
    if (value === undefined) delete next[key]
    else next[key] = value
    onChange(next as AnyField)
  }
  const name = field.label.trim() || field.name
  const container = field.type !== 'relation' && CONTAINER_FIELD_TYPES.has(field.type)
  const kinds = options ? recordFieldKinds(options.types) : fieldTypesAt(depth)
  // У своего блока без выбора берётся первый вариант, а у записи поле честно остаётся пустым — и
  // внутри группы или повторителя
  const inRecord = options !== undefined || outer !== undefined
  const asksRequired = inRecord
    ? field.type !== 'boolean'
    : !['boolean', 'select'].includes(field.type)

  return (
    <fieldset className={styles.fieldset} disabled={disabled}>
      <legend className="visually-hidden">Настройки поля «{name}»</legend>
      <div className={styles.grid}>
        <Select
          label="Вид"
          value={field.type}
          error={error('type')}
          disabled={options?.kindLocked}
          hint={options?.kindLocked ? 'В записях уже есть значения: вид не меняется' : undefined}
          onChange={(event) => {
            const type = kinds.find((item) => item === event.target.value)
            if (!type) return
            if (options) onChange(changeRecordFieldKind(field, type, options.types))
            else if (type !== 'relation') onChange(changeFieldType(field as Field, type))
          }}
        >
          {kinds.map((type) => (
            <option key={type} value={type}>
              {RECORD_FIELD_TYPES[type]}
            </option>
          ))}
        </Select>
        <TextInput
          label="Подпись"
          value={field.label}
          maxChars={80}
          error={error('label')}
          onChange={(event) => set('label', event.target.value)}
        />
        <TextInput
          label="Ключ"
          hint={
            options
              ? options.kindLocked
                ? 'По ключу записи находят свои значения: он не меняется'
                : 'Латиница, цифры и _. По ключу поле находят записи и шаблон страницы'
              : inRecord
                ? 'Латиница, цифры и _. По ключу записи находят свои значения'
                : `В шаблоне: {{ ${field.name || 'ключ'} }}`
          }
          mono
          value={field.name}
          error={error('name')}
          disabled={options?.kindLocked}
          onChange={(event) => set('name', event.target.value)}
        />
        <TextInput
          label="Подсказка"
          hint={inRecord ? 'Под полем в форме записи' : hintWhere}
          value={field.hint ?? ''}
          error={error('hint')}
          onChange={(event) => set('hint', event.target.value || undefined)}
        />
      </div>
      {asksRequired && (
        <Switch
          label="Обязательное"
          checked={field.required === true}
          onChange={(event) => set('required', event.target.checked)}
        />
      )}
      {options && <CardSettings field={field} set={set} error={error} />}
      {options && field.type === 'relation' ? (
        <RelationSettings field={field} record={record} set={set} error={error} options={options} />
      ) : (
        <TypeSettings
          field={field}
          record={record}
          set={set}
          error={error}
          emptyChoice={inRecord ? 'Не выбран' : 'Первый вариант'}
        />
      )}
      {container && 'fields' in field && (
        <div className={styles.nested}>
          <p className={styles.nestedTitle}>
            {field.type === 'repeater' ? 'Поля пункта' : 'Поля группы'}
          </p>
          <RecordNesting.Provider
            value={
              options === undefined && outer === undefined
                ? undefined
                : field.type === 'repeater' || outer === 'items'
                  ? 'items'
                  : 'group'
            }
          >
            <FieldsBuilder
              fields={field.fields as Field[]}
              onChange={(fields) => set('fields', fields)}
              errors={errors}
              path={`${path}.fields`}
              depth={depth + 1}
              total={total}
              disabled={disabled}
            />
          </RecordNesting.Provider>
        </div>
      )}
    </fieldset>
  )
}

/** «В карточке» и «Выделить»: чего поле не умеет, того и не предлагаем */
function CardSettings({ field, set, error }: Pick<SettingsProps, 'field' | 'set' | 'error'>) {
  const { inCard = false, highlight = false } = field as RecordFieldInput
  // Ошибку показываем и у поля, которое в карточку не встаёт: признак мог остаться от прежнего вида
  if (!canBeInCard(field as Parameters<typeof canBeInCard>[0]) && !inCard) return null
  return (
    <>
      <Switch
        label="В карточке"
        hint="В блоке «Список записей» и столбцом в списке записей"
        checked={inCard}
        error={error('inCard')}
        onChange={(event) => set('inCard', event.target.checked)}
      />
      {inCard && (canBeHighlighted(field) || highlight) && (
        <Switch
          label="Выделить в карточке"
          hint="Жирной строкой — например, цена"
          checked={highlight}
          error={error('highlight')}
          onChange={(event) => set('highlight', event.target.checked)}
        />
      )}
    </>
  )
}

function RelationSettings({
  record,
  set,
  error,
  options,
}: SettingsProps & { options: RecordFieldOptions }) {
  return (
    <div className={styles.grid}>
      <Select
        label="С какими записями"
        value={String(record.recordType ?? '')}
        error={error('recordType')}
        disabled={options.kindLocked}
        onChange={(event) => set('recordType', event.target.value)}
      >
        {options.types.map(({ key, title }) => (
          <option key={key} value={key}>
            {title}
          </option>
        ))}
      </Select>
      <NumberSetting
        label="Записей не больше"
        hint={`До ${RECORD_LIMITS.relation}`}
        value={record.max}
        error={error('max')}
        onChange={(next) => set('max', next)}
      />
    </div>
  )
}

type SettingsProps = {
  field: AnyField
  record: FieldRecord
  set: (key: string, value: unknown) => void
  error: (key: string) => string | undefined
  /** Что значит «по умолчанию ничего» у выбора из вариантов */
  emptyChoice?: string | undefined
}

/**
 * Числовая настройка поля. Набранный текст хранится здесь: промежуточное «-» или «0,» ещё не
 * число, и если сразу превращать его в число, минус и дробь набрать нельзя
 */
function NumberSetting({
  label,
  hint,
  value,
  error,
  onChange,
}: {
  label: string
  hint?: string | undefined
  value: unknown
  error: string | undefined
  onChange: (value: number | undefined) => void
}) {
  const [text, setText] = useState(() => (typeof value === 'number' ? String(value) : ''))
  // Значение сменили не здесь (другое поле, возврат версии) — показываем его
  const shown =
    typeof value === 'number'
      ? numberOf(text) === value
        ? text
        : String(value)
      : numberOf(text) === undefined
        ? text
        : ''
  return (
    <TextInput
      label={label}
      hint={hint}
      inputMode="decimal"
      value={shown}
      error={error}
      onChange={(event) => {
        setText(event.target.value)
        onChange(numberOf(event.target.value))
      }}
    />
  )
}

/** Настройки, которые зависят от вида поля: длина, пределы, варианты, умолчание */
function TypeSettings({ field, record, set, error, emptyChoice }: SettingsProps) {
  const numberInput = (key: string, label: string, hint?: string) => (
    <NumberSetting
      label={label}
      hint={hint}
      value={record[key]}
      error={error(key)}
      onChange={(next) => set(key, next)}
    />
  )
  switch (field.type as CustomFieldType) {
    case 'text':
    case 'textarea':
      return (
        <div className={styles.grid}>
          {numberInput('minLength', 'Не короче, знаков')}
          {numberInput('maxLength', 'Не длиннее, знаков')}
          <TextInput
            label="По умолчанию"
            hint="Пустое поле на сайте покажет его"
            value={typeof record.default === 'string' ? record.default : ''}
            error={error('default')}
            onChange={(event) => set('default', event.target.value || undefined)}
          />
        </div>
      )
    case 'number':
      return (
        <div className={styles.grid}>
          {numberInput('min', 'Не меньше')}
          {numberInput('max', 'Не больше')}
          {numberInput('default', 'По умолчанию')}
          <Switch
            label="Только целое"
            checked={record.integer === true}
            onChange={(event) => set('integer', event.target.checked)}
          />
        </div>
      )
    case 'boolean':
      return (
        <Switch
          label="Включено по умолчанию"
          checked={record.default === true}
          onChange={(event) => set('default', event.target.checked)}
        />
      )
    case 'select':
      return <SelectOptions record={record} set={set} error={error} emptyChoice={emptyChoice} />
    case 'repeater':
      return (
        <div className={styles.grid}>
          {numberInput('min', 'Пунктов не меньше')}
          {numberInput('max', 'Пунктов не больше', `До ${CUSTOM_BLOCK_LIMITS.repeaterItems}`)}
        </div>
      )
    default:
      return null
  }
}

type Option = { value: string; label: string }

/** Варианты выбора: значение (для шаблона) и подпись (для людей), умолчание — из них */
function SelectOptions({
  record,
  set,
  error,
  emptyChoice = 'Первый вариант',
}: Omit<SettingsProps, 'field'>) {
  const options = Array.isArray(record.options) ? (record.options as Option[]) : []
  const change = (index: number, key: keyof Option, value: string) =>
    set('options', replaceAt(options, index, { ...(options[index] as Option), [key]: value }))
  return (
    <div className={styles.options}>
      <p className={styles.nestedTitle}>Варианты</p>
      {error('options') && <p className={styles.error}>{error('options')}</p>}
      <ol className={styles.optionList}>
        {options.map((option, index) => (
          <li key={index} className={styles.option}>
            <TextInput
              label={`Значение ${index + 1}`}
              mono
              value={option.value}
              error={error(`options.${index}.value`)}
              onChange={(event) => change(index, 'value', event.target.value)}
            />
            <TextInput
              label={`Подпись ${index + 1}`}
              value={option.label}
              error={error(`options.${index}.label`)}
              onChange={(event) => change(index, 'label', event.target.value)}
            />
            <IconButton
              label={`Удалить вариант ${index + 1}`}
              icon="trash"
              size="small"
              data-remove-option=""
              aria-disabled={options.length <= 2 ? true : undefined}
              onClick={(event) => {
                if (options.length <= 2) return
                // Строки — по номеру (key={index}): уходит последняя строка, а не нажатая. Фокус —
                // на «Удалить» той же позиции, а если удалили последний вариант — предыдущего
                const list = event.currentTarget.closest('ol')
                const at = Math.min(index, options.length - 2)
                set('options', removeAt(options, index))
                focusAfterRemoval([
                  () => list?.querySelectorAll<HTMLElement>('[data-remove-option]')[at],
                ])
              }}
            />
          </li>
        ))}
      </ol>
      <AddItemButton
        size="small"
        limit={
          options.length >= CUSTOM_BLOCK_LIMITS.options
            ? `Вариантов не больше ${CUSTOM_BLOCK_LIMITS.options}`
            : undefined
        }
        onAdd={() =>
          set('options', [...options, { value: `option-${options.length + 1}`, label: 'Вариант' }])
        }
      >
        Добавить вариант
      </AddItemButton>
      <Select
        label="По умолчанию"
        value={typeof record.default === 'string' ? record.default : ''}
        error={error('default')}
        onChange={(event) => set('default', event.target.value || undefined)}
      >
        <option value="">{emptyChoice}</option>
        {options.map((option, index) => (
          <option key={index} value={option.value}>
            {option.label || option.value}
          </option>
        ))}
      </Select>
    </div>
  )
}
