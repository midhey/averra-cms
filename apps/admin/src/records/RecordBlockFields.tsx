import {
  filterField,
  highlightField,
  optionalCardFields,
  photoField,
  RECORD_PICK_MAX,
  type RecordField,
  shortTextField,
} from '@averra/schema'
import { CardList } from '../forms/CardList'
import type { JsonSchema } from '../forms/json-schema'
import { replaceAt } from '../forms/list'
import { SchemaForm, type Widgets } from '../forms/SchemaForm'
import { Checkbox } from '../ui/Checkbox'
import { Select, TextInput } from '../ui/Field'
import { InlineAlert } from '../ui/InlineAlert'
import { Note } from '../ui/Note'
import { SegmentedControl } from '../ui/SegmentedControl'
import styles from './RecordBlockFields.module.scss'
import { RelationField } from './RelationField'
import type { RecordTypeView } from './record-format'

export type BlockRecordType = Pick<
  RecordTypeView,
  'key' | 'title' | 'accusative' | 'section' | 'fields'
>

/** Типы записей сайта для инспектора. types нет — ещё грузятся или не загрузились (failed) */
export type RecordBlockSource = {
  siteId: string
  types: readonly BlockRecordType[] | undefined
  failed: boolean
  /** Страница — шаблон записи: ключ её типа */
  templateKey: string | undefined
}

type BlockFieldsProps = {
  type: string
  props: Readonly<Record<string, unknown>>
  errors: Readonly<Record<string, string>>
  onChange: (props: Record<string, unknown>) => void
  source: RecordBlockSource
  schema: JsonSchema
  widgets: Widgets
}

const text = (value: unknown) => (typeof value === 'string' ? value : '')

/** Правка полей блока: пустое поле убираем совсем, а не храним пустой строкой */
const patched = (
  props: Readonly<Record<string, unknown>>,
  patch: Readonly<Record<string, unknown>>,
) =>
  Object.fromEntries(
    Object.entries({ ...props, ...patch }).filter(
      ([, value]) => value !== undefined && value !== '',
    ),
  )

/**
 * Поля блоков записей. Своя форма вместо общей: какие поля показать и из чего выбирать, решает тип
 * записей сайта, а в схеме блока его нет
 */
export function RecordBlockFields(props: BlockFieldsProps) {
  const { type, source } = props
  if (source.failed) {
    return (
      <InlineAlert tone="danger">
        Не удалось загрузить типы записей. Обновите страницу редактора
      </InlineAlert>
    )
  }
  if (!source.types) return <Note>Загружаю типы записей…</Note>
  const template = source.types.find(({ key }) => key === source.templateKey)
  if (type === 'record-list') {
    return <ListFields {...props} types={source.types} template={template} />
  }
  if (type === 'record-fields') return <PageFields {...props} fields={template?.fields ?? []} />
  return <HeroFields {...props} fields={template?.fields ?? []} />
}

/** «Список записей»: порядок и подписи полей — по утверждённому макету */
function ListFields({
  props,
  errors,
  onChange,
  source,
  types,
  template,
}: BlockFieldsProps & {
  types: readonly BlockRecordType[]
  template: BlockRecordType | undefined
}) {
  const set = (patch: Record<string, unknown>) => onChange(patched(props, patch))
  const fromRelation = props.source === 'relation'
  const relations = template?.fields.filter((field) => field.type === 'relation') ?? []
  const relation = relations.find(({ name }) => name === props.relation)
  const typeKey = fromRelation ? relation?.recordType : text(props.recordType)
  const type = types.find(({ key }) => key === typeKey)
  const manual = props.pick === 'manual'
  const hidden = Array.isArray(props.hiddenFields) ? props.hiddenFields.map(String) : []
  const button = text(props.button)
  const filter = props.filter === true

  return (
    <div className={styles.form}>
      <TextInput
        label="Заголовок"
        value={text(props.title)}
        error={errors.title}
        onChange={(event) => set({ title: event.target.value })}
      />
      {(relations.length > 0 || fromRelation) && (
        <SegmentedControl
          legend="Откуда записи"
          fill
          options={[
            { value: 'relation', label: 'Из поля записи' },
            { value: 'type', label: 'Все записи' },
          ]}
          value={fromRelation ? 'relation' : 'type'}
          // Скрытые поля были у другого типа: в новом списке такие же ключи значат другое
          onChange={(next) =>
            set({
              source: next,
              hiddenFields: undefined,
              ...(next === 'relation' && !relation && { relation: relations[0]?.name }),
            })
          }
        />
      )}
      {fromRelation ? (
        <Select
          label="Поле записи"
          value={text(props.relation)}
          error={errors.relation ?? errors.source}
          hint={
            relation || !props.relation
              ? undefined
              : 'Этого поля у типа уже нет: на сайте списка не будет'
          }
          onChange={(event) => set({ relation: event.target.value, hiddenFields: undefined })}
        >
          {!relation && (
            <option value={text(props.relation)}>
              {props.relation ? `Поле «${text(props.relation)}» удалено` : 'Выберите поле'}
            </option>
          )}
          {relations.map(({ name, label }) => (
            <option key={name} value={name}>
              {label}
            </option>
          ))}
        </Select>
      ) : (
        <>
          <Select
            label="Что показать"
            value={text(props.recordType)}
            error={errors.recordType}
            hint={
              types.length === 0
                ? 'Типов записей на сайте пока нет. Их создаёт владелец в разделе «Типы записей»'
                : undefined
            }
            onChange={(event) =>
              // Записи и поля — прежнего типа: в списке другого они ничего не значат
              set({ recordType: event.target.value, records: undefined, hiddenFields: undefined })
            }
          >
            {!type && (
              <option value={text(props.recordType)}>
                {props.recordType ? `Тип «${text(props.recordType)}» удалён` : 'Выберите тип'}
              </option>
            )}
            {types.map(({ key, title }) => (
              <option key={key} value={key}>
                {title}
              </option>
            ))}
          </Select>
          <SegmentedControl
            legend="Какие"
            fill
            options={[
              { value: 'order', label: 'По порядку' },
              { value: 'manual', label: 'Выбрать самому' },
            ]}
            value={manual ? 'manual' : 'order'}
            onChange={(pick) => set({ pick })}
          />
          {manual && type && (
            <RelationField
              // Другой тип — другой список: выбор начинается заново
              key={type.key}
              siteId={source.siteId}
              schema={{ 'x-record-type': type.key, maxItems: RECORD_PICK_MAX }}
              value={props.records}
              path={['records']}
              label="Записи"
              required
              errors={errors}
              onChange={(_path, records) => set({ records })}
              widgets={{}}
            />
          )}
        </>
      )}
      <TextInput
        label="Сколько"
        hint={
          template
            ? `Пусто — первые ${RECORD_PICK_MAX}: больше на странице записи не выводится`
            : 'Пусто, если нужны все'
        }
        inputMode="numeric"
        value={String(props.limit ?? '')}
        error={errors.limit}
        onChange={(event) => {
          const value = event.target.value.trim()
          // Не число уходит как есть: что не так, скажет схема
          set({ limit: /^\d+$/.test(value) ? Number(value) : value })
        }}
      />
      <SegmentedControl
        legend="Вид"
        fill
        options={[
          { value: 'cards', label: 'Карточки' },
          { value: 'rows', label: 'Строки' },
        ]}
        value={props.view === 'rows' ? 'rows' : 'cards'}
        onChange={(view) => set({ view })}
      />
      {optionalCardFields(type?.fields ?? []).map(({ name, label }) => (
        <Checkbox
          key={name}
          label={label}
          checked={!hidden.includes(name)}
          onChange={(event) =>
            set({
              hiddenFields: event.target.checked
                ? hidden.filter((other) => other !== name)
                : [...hidden, name],
            })
          }
        />
      ))}
      <Checkbox
        label="Фильтр над списком"
        hint={
          filter && type && !filterField(type.fields)
            ? 'Отбирать не по чему: у типа нет связи или выбора из списка «в карточке»'
            : 'Для услуг не нужен, в портфолио отбирает работы по услуге'
        }
        checked={filter}
        onChange={(event) => set({ filter: event.target.checked || undefined })}
      />
      <TextInput
        // «Из поля записи» ставит ссылку на раздел справа от заголовка, а не кнопкой снизу
        label={fromRelation ? 'Ссылка рядом с заголовком' : 'Кнопка под списком'}
        hint={
          button && type && !type.section
            ? 'У типа нет страницы раздела: вести некуда, на сайте этого не будет'
            : 'Ведёт в раздел. Пусто, если не нужна'
        }
        value={button}
        error={errors.button}
        onChange={(event) => set({ button: event.target.value })}
      />
    </div>
  )
}

const quoted = (fields: readonly (RecordField | undefined)[]) =>
  fields.flatMap((field) => (field ? [`«${field.label}»`] : [])).join(', ')

/** «Запись: начало страницы»: своего у блока — только кнопка, остальное даёт запись */
function HeroFields({
  props,
  errors,
  onChange,
  schema,
  widgets,
  fields,
}: BlockFieldsProps & { fields: readonly RecordField[] }) {
  const shown = quoted([shortTextField(fields), highlightField(fields), photoField(fields)])
  return (
    <>
      <Note>
        {`Из записи: название${shown && `, ${shown}`}. Что стоит здесь, решают отметки у полей в настройке типа.`}
      </Note>
      <SchemaForm
        schema={schema}
        value={props}
        errors={errors}
        onChange={onChange}
        widgets={widgets}
      />
    </>
  )
}

type FieldItem = { field: string; title?: string | undefined }

/** «Запись: поля»: какие поля, в каком порядке и под какими заголовками */
function PageFields({
  props,
  errors,
  onChange,
  fields,
}: BlockFieldsProps & { fields: readonly RecordField[] }) {
  const items = (Array.isArray(props.items) ? props.items : []) as FieldItem[]
  const set = (next: FieldItem[]) => onChange({ ...props, items: next })
  const labelOf = (name: string) => fields.find((field) => field.name === name)?.label
  const free = fields.filter(({ name }) => !items.some(({ field }) => field === name))
  return (
    <CardList
      label="Поля"
      noun="поле"
      items={items}
      nameOf={({ field, title }) => title?.trim() || labelOf(field) || field}
      error={errors.items}
      newItem={(): FieldItem => ({ field: free[0]?.name ?? '' })}
      addLabel="Добавить поле"
      limit={
        free.length > 0
          ? undefined
          : fields.length === 0
            ? 'У типа нет полей: добавьте их в настройке типа.'
            : 'Все поля записи уже в списке.'
      }
      onChange={set}
    >
      {({ field, title }, index) => {
        const label = labelOf(field)
        const change = (next: FieldItem) => set(replaceAt(items, index, next))
        return (
          <>
            <Select
              label="Поле"
              value={field}
              error={errors[`items.${index}.field`]}
              hint={
                label === undefined ? 'Этого поля у типа уже нет: на сайте его не будет' : undefined
              }
              onChange={(event) =>
                change({ field: event.target.value, ...(title !== undefined && { title }) })
              }
            >
              {/* Занятые поля не предлагаем: дважды одно поле не показать */}
              {label === undefined && <option value={field}>{`Поле «${field}» удалено`}</option>}
              {fields
                .filter((option) => option.name === field || free.includes(option))
                .map((option) => (
                  <option key={option.name} value={option.name}>
                    {option.label}
                  </option>
                ))}
            </Select>
            <TextInput
              label="Заголовок"
              hint="Пусто — название поля"
              placeholder={label}
              value={title ?? ''}
              error={errors[`items.${index}.title`]}
              onChange={(event) =>
                change({ field, ...(event.target.value !== '' && { title: event.target.value }) })
              }
            />
          </>
        )
      }}
    </CardList>
  )
}
