import { PageContent } from './page'
import { type RecordField, RecordFields, type RecordTypeSave } from './records'

// Предустановки типов записей: с чего начинается «Новый тип записей». Дальше это обычный тип —
// поля, раздел и шаблон меняют как угодно

export type RecordPresetId = 'services' | 'portfolio' | 'custom'

/** Ключи предустановок: по ним же они находят друг друга для связи */
export const SERVICES_TYPE_KEY = 'uslugi'
export const PORTFOLIO_TYPE_KEY = 'portfolio'

/** Карточки выбора в «Новый тип записей». Ключ — и адрес страницы раздела */
export const recordPresets = {
  services: {
    key: SERVICES_TYPE_KEY,
    title: 'Услуги',
    accusative: 'услугу',
    all: 'Все услуги',
    one: 'Услуга',
    many: 'услуги',
    description: 'Фото, цена, коротко, что входит, описание',
  },
  portfolio: {
    key: PORTFOLIO_TYPE_KEY,
    title: 'Портфолио',
    accusative: 'работу',
    all: 'Все работы',
    one: 'Работа',
    many: 'работы',
    description: 'Фотографии, год, услуга, рассказ о работе',
  },
  custom: {
    key: undefined,
    title: 'Свой тип',
    accusative: undefined,
    all: undefined,
    one: undefined,
    many: undefined,
    description: 'Только название. Остальные поля добавите сами',
  },
} as const satisfies Record<
  RecordPresetId,
  {
    key: string | undefined
    title: string
    accusative: string | undefined
    /** Первая кнопка фильтра над списком: «Все работы» */
    all: string | undefined
    /** Столбец списка в админке: «Услуга» */
    one: string | undefined
    /** Фразы админки: «Выбрать работы», «Один шаблон на все услуги» */
    many: string | undefined
    description: string
  }
>

/**
 * Подпись «показать все» в фильтре. У готовых типов — своими словами, пока их не переименовали. У
 * остальных просто «Все»: название раздела («Команда») в такую фразу не ставится
 */
export function recordFilterAllLabel({ key, title }: { key: string; title: string }): string {
  const preset = Object.values(recordPresets).find((item) => item.key === key)
  return (preset?.title === title && preset.all) || 'Все'
}

/**
 * Слова типа для админки. У типа хранится только «Добавить…», а «Услуга» и «услуги» есть лишь у
 * готовых типов — пока их слово не поменяли. Остальным — общие «Название» и «записи»: угадывать
 * падежи по чужому слову нельзя
 */
export function recordTypeWords({ key, accusative }: { key: string; accusative: string }): {
  one: string
  many: string
} {
  const preset = Object.values(recordPresets).find((item) => item.key === key)
  return preset?.one && preset.accusative === accusative
    ? { one: preset.one, many: preset.many }
    : { one: 'Название', many: 'записи' }
}

/**
 * Что будет в новом типе — подпись под выбором. Поле «Услуга» у портфолио появляется, только если
 * услуги уже есть (recordPresetFields): без них обещать его нельзя
 */
export const recordPresetDescription = (preset: RecordPresetId, existing: ReadonlySet<string>) =>
  preset === 'portfolio' && !existing.has(SERVICES_TYPE_KEY)
    ? 'Фотографии, год, рассказ о работе'
    : recordPresets[preset].description

/**
 * Поля предустановки. Связь ставится, только если второй тип на сайте уже есть: поле, которое ни с
 * чем не связано, в форме записи было бы пустым выбором
 */
export function recordPresetFields(
  preset: RecordPresetId,
  existing: ReadonlySet<string>,
): RecordField[] {
  if (preset === 'services') {
    return RecordFields.parse([
      { type: 'image', name: 'photo', label: 'Фото', inCard: true },
      {
        type: 'text',
        name: 'price',
        label: 'Цена',
        maxLength: 60,
        inCard: true,
        highlight: true,
      },
      {
        type: 'textarea',
        name: 'short',
        label: 'Коротко',
        hint: 'Стоит в карточке услуги',
        maxLength: 200,
        inCard: true,
      },
      {
        type: 'repeater',
        name: 'included',
        label: 'Что входит',
        max: 30,
        fields: [{ type: 'text', name: 'text', label: 'Пункт', required: true, maxLength: 200 }],
      },
      { type: 'textarea', name: 'description', label: 'Описание', maxLength: 5000 },
      ...(existing.has(PORTFOLIO_TYPE_KEY)
        ? [
            {
              type: 'relation' as const,
              name: 'works',
              label: 'Работы из портфолио',
              recordType: PORTFOLIO_TYPE_KEY,
            },
          ]
        : []),
    ])
  }
  if (preset === 'portfolio') {
    return RecordFields.parse([
      {
        type: 'repeater',
        name: 'photos',
        label: 'Фотографии',
        max: 30,
        inCard: true,
        fields: [{ type: 'image', name: 'image', label: 'Фото', required: true }],
      },
      ...(existing.has(SERVICES_TYPE_KEY)
        ? [
            {
              type: 'relation' as const,
              name: 'service',
              label: 'Услуга',
              recordType: SERVICES_TYPE_KEY,
              max: 5,
              inCard: true,
            },
          ]
        : []),
      { type: 'text', name: 'year', label: 'Год', maxLength: 20, inCard: true },
      { type: 'textarea', name: 'story', label: 'Рассказ о работе', maxLength: 5000 },
    ])
  }
  return []
}

type PresetType = Pick<RecordTypeSave, 'title' | 'fields'> & { key: string }

/**
 * Черновик шаблона страницы записи: название с фото и все поля, которых нет в начале страницы.
 * Связи — списком карточек. noindex — у самого шаблона: страницы записей его не наследуют
 */
export function recordTemplateContent({ fields }: PresetType): PageContent {
  const shownInHero = (field: RecordField) =>
    field.highlight ||
    (field.inCard && (field.type === 'image' || field.type === 'textarea')) ||
    false
  const relations = fields.filter((field) => field.type === 'relation' && !field.inCard)
  const items = fields
    .filter((field) => !shownInHero(field) && !relations.includes(field))
    .map((field) => ({ field: field.name }))
  return PageContent.parse({
    blocks: [
      { id: 'record', type: 'record-hero', props: {} },
      ...(items.length > 0 ? [{ id: 'fields', type: 'record-fields', props: { items } }] : []),
      ...relations.map((field) => ({
        id: `list-${field.name}`,
        type: 'record-list' as const,
        props: { title: field.label, source: 'relation' as const, relation: field.name },
      })),
    ],
    seo: { noindex: true },
  })
}

/**
 * Черновик страницы раздела: один список записей во всю страницу. Его заголовок — главный (h1,
 * mainHeadingBlock). Фильтр — если есть по чему отбирать
 */
export function recordSectionContent({ key, title, fields }: PresetType): PageContent {
  return PageContent.parse({
    blocks: [
      {
        id: 'records',
        type: 'record-list',
        props: {
          title,
          recordType: key,
          filter: fields.some(
            (field) => field.inCard && (field.type === 'relation' || field.type === 'select'),
          ),
        },
      },
    ],
  })
}
