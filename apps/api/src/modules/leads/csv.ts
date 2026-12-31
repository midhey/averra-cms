import {
  type LeadAttribution,
  type LeadSource,
  type LeadStatus,
  leadFormLabel,
  UTM_KEYS,
} from '@averra/schema'
import { csvCell } from '../../csv'
import type { StoredLeadField } from '../../db/schema'
import { displayValue, pagePath } from './service'

const dateFormat = new Intl.DateTimeFormat('ru-RU', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'Europe/Moscow',
})

const statusLabels: Record<LeadStatus, string> = { new: 'новая', processed: 'обработана' }

type CsvLead = {
  createdAt: Date
  status: LeadStatus
  pageSlug: string
  source: LeadSource
  formTitle: string
  data: StoredLeadField[]
  attribution?: Partial<LeadAttribution>
}

/**
 * Колонка поля: подпись и какое это по счёту поле с такой подписью в заявке. Два поля «Телефон» в
 * одной форме — две колонки
 */
export type LeadColumn = { label: string; nth: number }

/** Заголовок CSV заявок: дата (по Москве), статус, страница, форма и колонки полей */
export function leadsCsvHeader(columns: readonly LeadColumn[]) {
  const start = ['Дата (МСК)', 'Статус', 'Страница', 'Форма']
  const end = [...UTM_KEYS, 'Адрес страницы', 'Домен Referer']
  // Учитываем и апостроф перед формулой. Суффикс не должен занять настоящую
  // подпись, даже если её колонка стоит правее или поля переставили.
  const used = new Set([...start, ...end].map(csvCell))
  const reserved = new Set(columns.map(({ label }) => csvCell(label)))
  const fields = columns.map(({ label, nth }) => {
    if (nth === 1 && !used.has(csvCell(label))) {
      used.add(csvCell(label))
      return label
    }
    let suffix = Math.max(2, nth)
    let title = `${label} (${suffix})`
    while (used.has(csvCell(title)) || reserved.has(csvCell(title))) {
      title = `${label} (${++suffix})`
    }
    used.add(csvCell(title))
    return title
  })
  return [...start, ...fields, ...end]
}

/** Поля с одной подписью — по ключу, как в exportColumns (repo.ts): перестановка их не путает */
const byKey = (a: StoredLeadField, b: StoredLeadField) => (a.name < b.name ? -1 : 1)

/** Строка заявки под заголовком leadsCsvHeader(columns). У заявки без такого поля ячейка пустая */
export function leadCsvRow(lead: CsvLead, columns: readonly LeadColumn[]) {
  const byLabel = Map.groupBy(lead.data, (field) => field.label)
  const cellOf = ({ label, nth }: LeadColumn) => {
    const field = byLabel.get(label)?.sort(byKey)[nth - 1]
    return field ? displayValue(field) : ''
  }
  return [
    dateFormat.format(lead.createdAt),
    statusLabels[lead.status],
    pagePath(lead.pageSlug),
    leadFormLabel(lead),
    ...columns.map(cellOf),
    ...UTM_KEYS.map((key) => lead.attribution?.[key] ?? ''),
    lead.attribution?.pageUrl ?? '',
    lead.attribution?.referrerDomain ?? '',
  ]
}
