import {
  type LeadAttribution,
  type LeadSource,
  type LeadStatus,
  leadFormLabel,
  UTM_KEYS,
} from '@averra/schema'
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

/** Заголовок CSV заявок: дата (по Москве), статус, страница, форма и колонка на каждую подпись */
export const leadsCsvHeader = (labels: readonly string[]) => [
  'Дата (МСК)',
  'Статус',
  'Страница',
  'Форма',
  ...labels,
  ...UTM_KEYS,
  'Адрес страницы',
  'Домен Referer',
]

/** Строка заявки под заголовком leadsCsvHeader(labels). У заявки без такого поля ячейка пустая */
export function leadCsvRow(lead: CsvLead, labels: readonly string[]) {
  const byLabel = new Map(lead.data.map((field) => [field.label, displayValue(field)]))
  return [
    dateFormat.format(lead.createdAt),
    statusLabels[lead.status],
    pagePath(lead.pageSlug),
    leadFormLabel(lead),
    ...labels.map((label) => byLabel.get(label) ?? ''),
    ...UTM_KEYS.map((key) => lead.attribution?.[key] ?? ''),
    lead.attribution?.pageUrl ?? '',
    lead.attribution?.referrerDomain ?? '',
  ]
}
