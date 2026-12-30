import {
  type BlockType,
  PORTFOLIO_TYPE_KEY,
  type RecordPresetId,
  recordPresetFields,
  SERVICES_TYPE_KEY,
} from '@averra/schema'
import { useState } from 'react'
import { BlockSketch } from '../editor/BlockSketch'
import { catalogEntry } from '../editor/catalog'
import { DraftActionBar } from '../editor/DraftActionBar'
import type { DraftControls } from '../editor/use-draft-save'
import type { JsonSchema } from '../forms/json-schema'
import { SchemaForm } from '../forms/SchemaForm'
import { MediaCard } from '../media/MediaCard'
import { type BlockRecordType, RecordBlockFields } from '../records/RecordBlockFields'
import { Button, IconButton } from '../ui/Button'
import { Card } from '../ui/Card'
import { ChoiceOption } from '../ui/ChoiceOption'
import { DataTable } from '../ui/DataTable'
import { TextInput } from '../ui/Field'
import { RemovableChip } from '../ui/RemovableChip'
import { StatusPill } from '../ui/StatusPill'
import { moveItem } from '../ui/sortable'
import styles from './UiShowcase.module.scss'

const services = ['Приёмка', 'Ремонт квартир под ключ', 'Дизайн-проект с авторским надзором']

const bothTypes = new Set([SERVICES_TYPE_KEY, PORTFOLIO_TYPE_KEY])
const recordType = (preset: RecordPresetId, key: string, title: string, accusative: string) => ({
  key,
  title,
  accusative,
  section: { slug: key, title, published: true },
  fields: recordPresetFields(preset, bothTypes),
})
const recordTypes: BlockRecordType[] = [
  recordType('services', SERVICES_TYPE_KEY, 'Услуги', 'услугу'),
  recordType('portfolio', PORTFOLIO_TYPE_KEY, 'Портфолио', 'работу'),
]

/** Блоки записей в инспекторе: на обычной странице, в шаблоне и с полем, которого у типа уже нет */
const recordBlocks: { type: BlockType; template: boolean; props: Record<string, unknown> }[] = [
  {
    type: 'record-list',
    template: false,
    props: {
      title: 'Чем мы можем помочь',
      recordType: SERVICES_TYPE_KEY,
      limit: 3,
      button: 'Все услуги',
    },
  },
  {
    type: 'record-list',
    template: true,
    props: { title: 'Примеры таких работ', source: 'relation', relation: 'works' },
  },
  {
    type: 'record-fields',
    template: true,
    props: { items: [{ field: 'included', title: 'Что вы получите' }, { field: 'srok' }] },
  },
  { type: 'record-hero', template: true, props: {} },
]

const idle: DraftControls = {
  phase: 'dirty',
  notice: undefined,
  unsaved: true,
  unpublished: true,
  pending: false,
  saving: false,
  publishing: false,
  save: async () => true,
  publish: async () => true,
  notify: () => {},
  report: () => {},
  clear: () => {},
}

const schema: JsonSchema = {
  type: 'object',
  properties: {
    price: { type: 'string', title: 'Стоимость', maxLength: 60 },
    short: {
      type: 'string',
      title: 'Краткий текст',
      description: 'Стоит в карточке услуги',
      maxLength: 200,
      'x-multiline': true,
    },
    included: {
      type: 'array',
      title: 'Состав работ',
      items: {
        type: 'object',
        properties: { text: { type: 'string', title: 'Пункт', maxLength: 200 } },
        required: ['text'],
      },
    },
    plan: {
      title: 'Тариф',
      enum: ['standard', 'pro'],
      'x-enum-titles': { standard: 'Стандарт', pro: 'Под ключ' },
      'x-unanswered': true,
    },
    season: {
      title: 'Сезон',
      enum: ['summer', 'winter'],
      'x-enum-titles': { summer: 'Лето', winter: 'Зима' },
      'x-unanswered': true,
    },
  },
  required: ['price', 'plan'],
}

/**
 * Из чего собраны экраны записей: таблица, строки которой переставляют (`order`), выбор с пояснением,
 * фишки связи, форма записи (`look="record"`), крупное превью и три раскладки кнопок черновика. Ниже —
 * поля блоков записей из редактора и их наброски в каталоге
 */
export function RecordsShowcase() {
  const [rows, setRows] = useState<readonly string[]>(services)
  const [chips, setChips] = useState(['Двухкомнатная квартира, 64 м²', 'Студия с нишей'])
  const [preset, setPreset] = useState('ready')
  const [value, setValue] = useState<Record<string, unknown>>({
    price: 'от 9 000 ₽/м²',
    short: 'Берём на себя всё: от демонтажа до расстановки мебели.',
    included: [{ text: 'Замер и смета за два дня' }, { text: 'Закупка материалов' }],
    // Этого варианта среди настроек поля уже нет
    season: 'autumn',
  })
  const [blocks, setBlocks] = useState(recordBlocks)
  return (
    <>
      <DataTable
        caption="Записи по порядку"
        showCaption
        columns={[
          { key: 'title', header: 'Услуга', width: '80%', cell: (row) => row },
          {
            key: 'actions',
            header: <span className="visually-hidden">Действия</span>,
            align: 'end',
            cell: (row) => (
              <IconButton
                label={`Удалить «${row}»`}
                icon="trash"
                variant="danger"
                size="small"
                aria-disabled={rows.length === 1 || undefined}
                onClick={() => setRows(rows.filter((other) => other !== row))}
              />
            ),
          },
        ]}
        rows={rows}
        rowKey={(row) => row}
        order={{
          noun: 'запись',
          name: (row) => row,
          // Первая строка неподвижна: ручки у неё нет, высота та же
          fixed: (row) => row === 'Приёмка',
          onMove: (from, to) => setRows(moveItem(rows, from, to)),
        }}
      />
      <div className={styles.grid}>
        <div role="radiogroup" aria-label="Выбор с пояснением" className={styles.stack}>
          {[
            { id: 'ready', title: 'Готовый набор', hint: 'Фото, цена, коротко', disabled: false },
            { id: 'own', title: 'Свой набор', hint: 'Поля добавите сами', disabled: false },
            { id: 'taken', title: 'Занятый набор', hint: 'Уже есть на сайте', disabled: true },
          ].map(({ id, title, hint, disabled }) => (
            <ChoiceOption key={id} appearance="described">
              <input
                type="radio"
                name="showcase-preset"
                value={id}
                checked={preset === id}
                disabled={disabled}
                onChange={() => setPreset(id)}
              />
              <span data-part="option-text">
                {title}
                <span data-part="option-hint">{hint}</span>
              </span>
            </ChoiceOption>
          ))}
        </div>
        <Card>
          <StatusPill tone="warning">Есть правки</StatusPill>
          <DraftActionBar layout="stack" draft={idle} saveLabel="Сохранить черновик" />
        </Card>
        <Card>
          <DraftActionBar layout="bar" draft={idle} saveLabel="В черновик" />
        </Card>
        <MediaCard
          layout="tile"
          thumbnail={undefined}
          name={undefined}
          meta="Картинка не выбрана"
          action={<Button size="small">Выбрать картинку</Button>}
        />
        <TextInput
          label="Короткий счётчик"
          hint="Слово «символов» слышит только диктор"
          maxChars={200}
          shortCounter
          value="Пятьдесят четыре"
          readOnly
        />
        {chips.length > 0 && (
          <ul className={styles.row}>
            {chips.map((chip) => (
              <RemovableChip
                key={chip}
                removeLabel={`Убрать «${chip}»`}
                onRemove={() => setChips(chips.filter((other) => other !== chip))}
              >
                {chip}
              </RemovableChip>
            ))}
          </ul>
        )}
      </div>
      <Card>
        <SchemaForm look="record" schema={schema} value={value} errors={{}} onChange={setValue} />
      </Card>
      <div className={styles.grid}>
        {blocks.map(({ type, template, props }, index) => (
          // Блоки здесь не переставляют и не удаляют: место в списке и есть ключ
          <Card key={index}>
            <BlockSketch sketch={type} />
            <RecordBlockFields
              type={type}
              props={props}
              errors={{}}
              onChange={(next) =>
                setBlocks(
                  blocks.map((block, at) => (at === index ? { ...block, props: next } : block)),
                )
              }
              source={{
                siteId: '',
                types: recordTypes,
                failed: false,
                templateKey: template ? SERVICES_TYPE_KEY : undefined,
              }}
              schema={catalogEntry(type).schema}
              widgets={{}}
            />
          </Card>
        ))}
      </div>
    </>
  )
}
