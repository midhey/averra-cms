import {
  type ComponentType,
  createContext,
  type ReactNode,
  type RefObject,
  useContext,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react'
import { AddItemButton } from '../ui/AddItemButton'
import { IconButton } from '../ui/Button'
import { cx } from '../ui/cx'
import { Select, TextInput } from '../ui/Field'
import { focusAfterRemoval, neighbourTargets } from '../ui/focus-after-removal'
import { ItemActions } from '../ui/ItemActions'
import { LongTextField } from '../ui/LongTextField'
import { Note } from '../ui/Note'
import { LayoutThumbnail, SegmentedControl } from '../ui/SegmentedControl'
import { DragHandle, SortableList, useSortableItem } from '../ui/SortableList'
import { Switch } from '../ui/Switch'
import { moveItem } from '../ui/sortable'
import { PHONE_SCREEN, useMediaQuery } from '../ui/use-media-query'
import { useItemKeys } from './item-keys'
import {
  COUNTER_MAX_LENGTH,
  emptyValue,
  enumAppearance,
  enumLabel,
  fieldKind,
  isMonospace,
  type JsonSchema,
  singleLineItem,
} from './json-schema'
import { getIn, type Path, pathKey, setIn } from './path'
import styles from './SchemaForm.module.scss'

type Errors = Readonly<Record<string, string>>

/** Что получает поле формы, в том числе свой виджет (например, выбор картинки) */
export type FieldProps = {
  schema: JsonSchema
  value: unknown
  path: Path
  label: string
  required: boolean
  errors: Errors
  onChange: (path: Path, value: unknown) => void
  widgets: Widgets
}

/**
 * Виджеты для полей с пометкой x-widget. Форма общая и не знает ни про медиатеку, ни про сайт:
 * виджет приходит в неё явно от того, кто знает (редактор)
 */
export type Widgets = {
  image?: ComponentType<FieldProps>
  /** Связь с записями: выбор по названиям */
  relation?: ComponentType<FieldProps>
}

/**
 * Вид формы. block — узкая колонка инспектора: у необязательных полей пометка, пункты списка —
 * карточками, длинный текст разворачивается в окно. record — форма на весь экран (запись): там
 * почти всё необязательно, поэтому помечены, наоборот, обязательные; список из одной строки стоит
 * строками, а текст помещается целиком
 */
export type FormLook = 'block' | 'record'

const Look = createContext<FormLook>('block')

type SchemaFormProps = {
  schema: JsonSchema
  value: Record<string, unknown>
  /** Ошибки по путям внутри value: 'button.href', 'items.0.title' */
  errors: Errors
  onChange: (value: Record<string, unknown>) => void
  widgets?: Widgets
  look?: FormLook | undefined
}

/** Форма по JSON Schema: поля, подписи и ограничения берутся из той же схемы, что проверяет API */
export function SchemaForm({
  schema,
  value,
  errors,
  onChange,
  widgets = {},
  look = 'block',
}: SchemaFormProps) {
  const change = (path: Path, next: unknown) =>
    onChange(setIn(value, path, next) as Record<string, unknown>)
  return (
    <Look value={look}>
      <div className={styles.form}>
        <Fields
          schema={schema}
          value={value}
          path={[]}
          errors={errors}
          onChange={change}
          widgets={widgets}
        />
      </div>
    </Look>
  )
}

function Fields(props: Omit<FieldProps, 'label' | 'required'>) {
  const { schema, value, path, errors, onChange, widgets } = props
  const required = new Set(schema.required ?? [])
  return Object.entries(schema.properties ?? {}).map(([key, child]) => (
    <SchemaField
      key={key}
      schema={child}
      value={getIn(value, [key])}
      path={[...path, key]}
      label={child.title ?? key}
      required={required.has(key)}
      errors={errors}
      onChange={onChange}
      widgets={widgets}
    />
  ))
}

function SchemaField(props: FieldProps) {
  switch (fieldKind(props.schema)) {
    case 'text':
      return <TextField {...props} />
    case 'textarea':
      return <TextField {...props} multiline />
    case 'select':
      return <EnumField {...props} />
    case 'checkbox':
      return <SwitchField {...props} />
    case 'number':
      return <NumberField {...props} />
    case 'object':
      return <ObjectField {...props} />
    case 'list':
      return <ListField {...props} />
    case 'tuple':
      return <TupleField {...props} />
    case 'image': {
      const Image = props.widgets.image
      if (Image) return <Image {...props} />
      return <Unsupported label={props.label} />
    }
    case 'relation': {
      const Relation = props.widgets.relation
      if (Relation) return <Relation {...props} />
      return <Unsupported label={props.label} />
    }
    default:
      return <Unsupported label={props.label} />
  }
}

function Unsupported({ label }: { label: string }) {
  return <Note>Поле «{label}» пока не редактируется в админке</Note>
}

/** Подпись поля с пометкой, чтобы не гадать, можно ли оставить его пустым (какой — см. FormLook) */
export function FieldLabel({ label, required }: { label: string; required: boolean }) {
  if (useContext(Look) === 'record') {
    return (
      <>
        {label}
        {required && <span className={styles.optional}> · обязательно</span>}
      </>
    )
  }
  return (
    <>
      {label}
      {!required && <span className={styles.optional}> · необязательно</span>}
    </>
  )
}

function TextField(props: FieldProps & { multiline?: boolean }) {
  const { schema, value, path, label, required, errors, onChange, multiline = false } = props
  const text = typeof value === 'string' ? value : ''
  // Пустое необязательное поле убираем совсем, а не храним пустую строку
  const update = (next: string) => onChange(path, next === '' && !required ? undefined : next)
  const roomy = useContext(Look) === 'record'
  const mono = isMonospace(schema)
  const input = schema['x-input']
  const common = {
    label: <FieldLabel label={label} required={required} />,
    hint: schema.description,
    error: errors[pathKey(path)],
    value: text,
    // Значение по умолчанию — подсказкой: пустое поле на сайте покажет именно его
    placeholder: typeof schema.default === 'string' ? schema.default : undefined,
    // Почте и телефону счётчик ни к чему: длина у них не та забота, что у заголовка
    maxChars:
      !mono &&
      !input &&
      // У записи счётчик — только там, где на предел смотрят, пока пишут: у краткого текста
      (roomy
        ? multiline && (schema.maxLength ?? 0) <= COUNTER_MAX_LENGTH
        : multiline || (schema.maxLength ?? 0) <= COUNTER_MAX_LENGTH)
        ? schema.maxLength
        : undefined,
    shortCounter: roomy,
    mono,
  }
  return multiline ? (
    <LongTextField
      {...common}
      {...(roomy && {
        expandable: false,
        rows: (schema.maxLength ?? 0) <= COUNTER_MAX_LENGTH ? 3 : 5,
      })}
      format={schema['x-text-body'] ? 'text-body' : undefined}
      onChange={update}
    />
  ) : (
    <TextInput
      {...common}
      type={input ?? 'text'}
      inputMode={input}
      onChange={(event) => update(event.target.value)}
    />
  )
}

/** Значение поля «Число» по его тексту: пусто — нет значения, не число — строка как есть */
function numberFromText(text: string) {
  const trimmed = text.trim()
  if (trimmed === '') return undefined
  const number = Number(trimmed.replace(',', '.'))
  return Number.isFinite(number) ? number : trimmed
}

/**
 * Число (поля своих блоков): обычное поле с цифровой клавиатурой. Текст поля — свой: пока человек
 * пишет «1,» или «-», значение не теряется. Не число — уходит строкой, и схема скажет, что не так
 */
function NumberField({ schema, value, path, label, required, errors, onChange }: FieldProps) {
  const [text, setText] = useState('')
  // Текст значит не то, что в данных, — значение сменили не здесь (вернули версию, другой блок):
  // поле показывает его, в том числе пустое
  const shown = numberFromText(text) === value ? text : String(value ?? '')
  const integer = schema.type === 'integer'
  const range =
    schema.minimum !== undefined || schema.maximum !== undefined
      ? `от ${schema.minimum ?? '−∞'} до ${schema.maximum ?? '∞'}`
      : undefined
  return (
    <TextInput
      label={<FieldLabel label={label} required={required} />}
      hint={[schema.description, range].filter(Boolean).join('. ') || undefined}
      error={errors[pathKey(path)]}
      value={shown}
      inputMode={integer ? 'numeric' : 'decimal'}
      placeholder={typeof schema.default === 'number' ? String(schema.default) : undefined}
      onChange={(event) => {
        const next = event.target.value
        setText(next)
        onChange(path, numberFromText(next))
      }}
    />
  )
}

/**
 * Выбор из вариантов: карточки с миниатюрами, сегменты или список — по схеме (enumAppearance).
 * Необязательный выбор без значения по умолчанию — всегда список с пунктом «не задан»: у сегментов
 * выбор не снять, а «первый вариант» на экране был бы неправдой, ведь в данных значения нет
 */
function EnumField({ schema, value, path, label, required, errors, onChange }: FieldProps) {
  const options = schema.enum ?? []
  const optional = !required && schema.default === undefined
  const current = value ?? schema.default ?? (optional ? '' : options[0])
  const pick = (raw: string) =>
    onChange(
      path,
      options.find((option) => String(option) === raw),
    )
  const error = errors[pathKey(path)]
  const appearance = optional ? 'select' : enumAppearance(schema)
  const errorId = useId()

  if (appearance === 'select') {
    return (
      <Select
        label={optional ? <FieldLabel label={label} required={false} /> : label}
        hint={schema.description}
        error={error}
        value={String(current)}
        onChange={(event) => pick(event.target.value)}
      >
        {optional && <option value="">— не задан —</option>}
        {options.map((option) => (
          <option key={String(option)} value={String(option)}>
            {enumLabel(schema, option)}
          </option>
        ))}
      </Select>
    )
  }

  const sketches = schema['x-enum-sketches']
  return (
    <div className={styles.choice}>
      <SegmentedControl
        legend={label}
        appearance={appearance}
        name={pathKey(path)}
        options={options.map((option) => {
          const sketch = sketches?.[String(option)]
          return {
            value: String(option),
            label: enumLabel(schema, option),
            ...(appearance === 'cards' &&
              sketch && { thumbnail: <LayoutThumbnail sketch={sketch} /> }),
          }
        })}
        value={String(current)}
        onChange={pick}
        aria-describedby={error ? errorId : undefined}
      />
      {error && (
        <p id={errorId} className={styles.error}>
          {error}
        </p>
      )}
    </div>
  )
}

/**
 * Да или нет: флажок с подписью. Значение по умолчанию — из схемы. Ошибка — у флажка: «выделить
 * можно один тариф» встаёт у второго выделенного
 */
function SwitchField({ schema, value, path, label, errors, onChange }: FieldProps) {
  const checked = typeof value === 'boolean' ? value : schema.default === true
  return (
    <Switch
      label={label}
      hint={schema.description}
      error={errors[pathKey(path)]}
      checked={checked}
      onChange={(event) => onChange(path, event.target.checked)}
    />
  )
}

/** Все поля объекта однострочные (текст кнопки и ссылка) — их можно поставить в ряд */
const fitsInRow = (schema: JsonSchema) => {
  const children = Object.values(schema.properties ?? {})
  return children.length === 2 && children.every((child) => fieldKind(child) === 'text')
}

/**
 * Группа полей. Необязательная — с переключателем «Показывать»; обязательная показана всегда: без
 * переключателя иначе её было бы не заполнить, пока значения нет (новый свой блок, пример без
 * группы). Первая правка поля создаёт объект (setIn)
 */
function ObjectField(props: FieldProps) {
  const { schema, value, path, label, required, onChange } = props
  const present = required || value !== undefined
  const toggle = (on: boolean) => onChange(path, on ? emptyValue(schema) : undefined)

  return (
    <fieldset className={styles.group}>
      <legend className={styles.legend}>{label}</legend>
      {!required && (
        <Switch
          label="Показывать"
          checked={present}
          onChange={(event) => toggle(event.target.checked)}
        />
      )}
      {present && (
        <div className={fitsInRow(schema) ? styles.row : styles.stack}>
          <Fields {...props} />
        </div>
      )}
    </fieldset>
  )
}

function TupleField({ schema, value, path, label, errors, onChange, widgets }: FieldProps) {
  return (
    <fieldset className={styles.group}>
      <legend className={styles.legend}>{label}</legend>
      <div className={styles.row}>
        {schema.prefixItems?.map((item, index) => (
          <SchemaField
            key={index}
            schema={item}
            label={item.title ?? `Поле ${index + 1}`}
            value={getIn(value, [index])}
            path={[...path, index]}
            required
            errors={errors}
            onChange={onChange}
            widgets={widgets}
          />
        ))}
      </div>
    </fieldset>
  )
}

function ListField(props: FieldProps) {
  const line = singleLineItem(props.schema.items ?? {})
  return useContext(Look) === 'record' && line !== undefined ? (
    <LineListField {...props} line={line} />
  ) : (
    <CardListField {...props} />
  )
}

/** Список из одной строки в пункте: ручка, поле, удаление — без шапки и подписи у каждого */
function LineListField({
  schema,
  value,
  path,
  label,
  required,
  errors,
  onChange,
  line,
}: FieldProps & { line: string | null }) {
  const items: unknown[] = Array.isArray(value) ? value : []
  const itemSchema = schema.items ?? {}
  const canAdd = schema.maxItems === undefined || items.length < schema.maxItems
  const itemKeys = useItemKeys(items.length)
  const { keys } = itemKeys
  const list = useRef<HTMLOListElement>(null)
  const addButton = useRef<HTMLButtonElement>(null)
  const errorId = useId()
  const error = errors[pathKey(path)]
  const textOf = (item: unknown) => {
    const text = line === null ? item : getIn(item, [line])
    return typeof text === 'string' ? text : ''
  }
  const entries = items.map((item, index) => ({
    id: keys[index] ?? String(index),
    label: textOf(item).trim() || `№ ${index + 1}`,
  }))

  return (
    <fieldset
      className={cx(styles.group, styles.lines)}
      aria-describedby={error ? errorId : undefined}
    >
      <legend className={styles.legend}>
        <FieldLabel label={label} required={required} />
      </legend>
      {schema.description && <Note>{schema.description}</Note>}
      {items.length > 0 && (
        <SortableList
          entries={entries}
          noun="пункт"
          onMove={(from, to) => {
            itemKeys.move(from, to)
            onChange(path, moveItem(items, from, to))
          }}
        >
          <ol ref={list} className={styles.items}>
            {entries.map((entry, index) => {
              const at = line === null ? [...path, index] : [...path, index, line]
              return (
                <LineItem
                  key={entry.id}
                  id={entry.id}
                  name={entry.label}
                  onRemove={(item) => {
                    const targets = neighbourTargets(item, '[data-remove-line]')
                    itemKeys.remove(index)
                    onChange(path, items.toSpliced(index, 1))
                    focusAfterRemoval([...targets, () => addButton.current])
                  }}
                >
                  <TextInput
                    label={`${label}, пункт ${index + 1}`}
                    hideLabel
                    value={textOf(items[index])}
                    error={errors[pathKey(at)]}
                    onChange={(event) => onChange(at, event.target.value)}
                  />
                </LineItem>
              )
            })}
          </ol>
        </SortableList>
      )}
      {error && (
        <p id={errorId} className={styles.error}>
          {error}
        </p>
      )}
      <AddItemButton
        ref={addButton}
        size="small"
        className={styles.add}
        limit={canAdd ? undefined : `Пунктов уже ${items.length} — больше не поместится.`}
        onAdd={() => {
          onChange(path, [...items, emptyValue(itemSchema)])
          // Пункт — одна строка: сразу пишем в неё
          requestAnimationFrame(() =>
            list.current?.querySelector<HTMLElement>('li:last-child input')?.focus(),
          )
        }}
      >
        Добавить пункт
      </AddItemButton>
    </fieldset>
  )
}

function LineItem({
  id,
  name,
  onRemove,
  children,
}: {
  id: string
  name: string
  onRemove: (item: Element | null) => void
  children: ReactNode
}) {
  const sortable = useSortableItem(id)
  const phone = useMediaQuery(PHONE_SCREEN)
  return (
    <li
      ref={sortable.ref}
      style={sortable.style}
      className={styles.line}
      data-dragging={sortable.dragging}
    >
      <span className={styles.lineButton}>
        <DragHandle size="medium" handle={sortable.handle} label={`Переместить пункт «${name}»`} />
      </span>
      {children}
      <span className={styles.lineButton}>
        <IconButton
          label={`Убрать пункт «${name}»`}
          icon="trash"
          variant="danger"
          size={phone ? 'medium' : 'small'}
          data-remove-line=""
          onClick={(event) => onRemove(event.currentTarget.closest('li'))}
        />
      </span>
    </li>
  )
}

function CardListField({ schema, value, path, label, errors, onChange, widgets }: FieldProps) {
  const items: unknown[] = Array.isArray(value) ? value : []
  const itemSchema = schema.items ?? {}
  const error = errors[pathKey(path)]
  const canAdd = schema.maxItems === undefined || items.length < schema.maxItems
  const canRemove = items.length > (schema.minItems ?? 0)
  const itemKeys = useItemKeys(items.length)
  const { keys } = itemKeys
  const entries = useMemo(
    () => keys.map((key, index) => ({ id: key, label: itemLabel(items[index], index) })),
    [keys, items],
  )

  const move = (from: number, to: number) => {
    itemKeys.move(from, to)
    onChange(path, moveItem(items, from, to))
  }
  const errorId = useId()
  const addButton = useRef<HTMLButtonElement>(null)
  const remove = (index: number) => {
    itemKeys.remove(index)
    onChange(path, items.toSpliced(index, 1))
  }

  return (
    <fieldset className={styles.group} aria-describedby={error ? errorId : undefined}>
      <legend className={styles.legend}>{label}</legend>
      <SortableList entries={entries} noun="пункт" onMove={move}>
        <ol className={styles.items}>
          {items.map((item, index) => (
            <ListItem
              key={keys[index]}
              id={keys[index] ?? String(index)}
              name={entries[index]?.label ?? `№ ${index + 1}`}
              index={index}
              count={items.length}
              canRemove={canRemove}
              addButton={addButton}
              onMove={move}
              onRemove={remove}
            >
              {itemSchema.type === 'object' ? (
                <Fields
                  schema={itemSchema}
                  value={item}
                  path={[...path, index]}
                  errors={errors}
                  onChange={onChange}
                  widgets={widgets}
                />
              ) : (
                // Пункт-строка — одно поле: подпись из схемы пункта, пустым его не оставить
                <SchemaField
                  schema={itemSchema}
                  value={item}
                  path={[...path, index]}
                  label={itemSchema.title ?? 'Текст'}
                  required
                  errors={errors}
                  onChange={onChange}
                  widgets={widgets}
                />
              )}
            </ListItem>
          ))}
        </ol>
      </SortableList>
      {error && (
        <p id={errorId} className={styles.error}>
          {error}
        </p>
      )}
      <AddItemButton
        ref={addButton}
        size="small"
        className={styles.add}
        limit={canAdd ? undefined : `Пунктов уже ${items.length} — больше не поместится.`}
        onAdd={() => onChange(path, [...items, emptyValue(itemSchema)])}
      >
        Добавить пункт
      </AddItemButton>
    </fieldset>
  )
}

type ListItemProps = {
  id: string
  /** Имя пункта для подписей ручки и кнопок: заголовок или номер */
  name: string
  index: number
  count: number
  canRemove: boolean
  /** «Добавить пункт»: фокус после удаления, когда соседей не осталось */
  addButton: RefObject<HTMLButtonElement | null>
  onMove: (from: number, to: number) => void
  onRemove: (index: number) => void
  children: ReactNode
}

/** Пункт списка — карточка: шапка с ручкой, номером и именем, стрелками и удалением, ниже поля */
function ListItem(props: ListItemProps) {
  const { id, name, index, count, canRemove, addButton, onMove, onRemove, children } = props
  const sortable = useSortableItem(id)
  return (
    <li
      ref={sortable.ref}
      style={sortable.style}
      className={styles.item}
      data-dragging={sortable.dragging}
    >
      <div className={styles.itemBar}>
        <DragHandle handle={sortable.handle} label={`Перетащить пункт «${name}»`} />
        <span className={styles.itemName}>
          <span className={styles.itemNumber}>№ {index + 1}</span>
          {name !== `№ ${index + 1}` && <span className={styles.itemTitle}>{name}</span>}
        </span>
        <ItemActions
          noun="пункт"
          name={name}
          index={index}
          count={count}
          onMove={onMove}
          scope="schema-item"
          focus={{ fallback: () => addButton.current }}
          removeUnavailable={canRemove ? undefined : 'меньше пунктов быть не может'}
          onRemove={() => {
            onRemove(index)
            return true
          }}
        />
      </div>
      <div className={styles.itemFields}>{children}</div>
    </li>
  )
}

/**
 * Имя пункта для диктора: заголовок, подпись, вопрос, название тарифа или имя, подпись фото,
 * иначе номер
 */
function itemLabel(item: unknown, index: number) {
  if (typeof item === 'string') return item.trim() === '' ? `№ ${index + 1}` : item
  const fields = typeof item === 'object' && item !== null ? (item as Record<string, unknown>) : {}
  // Тариф и человек называются name, вопрос — question, фото галереи — caption; у поля формы name —
  // ключ, поэтому подпись раньше
  const name = [fields.title, fields.label, fields.question, fields.name, fields.caption].find(
    (candidate) => typeof candidate === 'string' && candidate.trim() !== '',
  )
  return typeof name === 'string' ? name : `№ ${index + 1}`
}
