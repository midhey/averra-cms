import { photoField, type RecordField } from '@averra/schema'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { thumbnailUrl } from '../media/media-format'
import { RelativeTime } from '../pages/PagesTable'
import { pagePath, pageState } from '../pages-format'
import { mediaQuery } from '../queries'
import { type Column, DataTable, type TableOrder } from '../ui/DataTable'
import { Icon } from '../ui/Icon'
import { StatusPill } from '../ui/StatusPill'
import styles from './RecordsTable.module.scss'
import {
  listFields,
  type RecordRow,
  type RecordTypeView,
  recordCellText,
  recordName,
  recordPhotoId,
} from './record-format'

type RecordsTableProps = {
  siteId: string
  type: RecordTypeView
  /** Подпись таблицы и столбца с названием: «Услуга» */
  one: string
  records: readonly RecordRow[]
  related: Readonly<Record<string, string>>
  order: Omit<TableOrder<RecordRow>, 'noun' | 'name' | 'width'>
  /** Колонка действий: только тем, кто управляет записями */
  actions?: ((record: RecordRow) => ReactNode) | undefined
  empty?: ReactNode
}

/** Доля столбца среди полей: связь — названия записей, ей нужно больше места, чем году */
const weightOf = (field: RecordField) => (field.type === 'relation' ? 3 : 1)

/**
 * Записи типа по порядку на сайте. Столбцы — из полей «в карточке». Адрес стоит, пока полей не больше
 * одного: дальше столбцам тесно, а поля говорят о записи больше
 */
export function RecordsTable({
  siteId,
  type,
  one,
  records,
  related,
  order,
  actions,
  empty,
}: RecordsTableProps) {
  const { data: library } = useQuery(mediaQuery(siteId))
  const thumbs = new Map(library?.items.map((item) => [item.id, thumbnailUrl(item.variants)]))
  const hasPhoto = photoField(type.fields)?.inCard === true
  const fields = listFields(type.fields)
  const withAddress = fields.length <= 1
  const [title, state, updated] = withAddress ? [31, 12, 11] : [33, 13, 14]
  const free = 90 - title - state - updated - (withAddress ? 21 : 0)
  const weights = fields.reduce((sum, field) => sum + weightOf(field), 0)

  const columns: Column<RecordRow>[] = [
    {
      key: 'title',
      header: one,
      wrap: 'anywhere',
      width: `${fields.length === 0 ? title + free : title}%`,
      cell: (record) => (
        <span className={styles.name}>
          {hasPhoto && (
            <RecordThumb url={thumbs.get(recordPhotoId(type.fields, record.values) ?? '')} />
          )}
          <Link to="/records/$type/$id" params={{ type: type.key, id: record.id }}>
            {recordName(record.title)}
          </Link>
        </span>
      ),
    },
    ...fields.map(
      (field): Column<RecordRow> => ({
        key: field.name,
        header: field.label,
        wrap: 'anywhere',
        width: `${(free * weightOf(field)) / weights}%`,
        minWidth: '4.5rem',
        cell: (record) => recordCellText(field, record.values[field.name], related) ?? '—',
      }),
    ),
  ]
  if (withAddress) {
    columns.push({
      key: 'address',
      header: 'Адрес',
      mono: true,
      muted: true,
      wrap: 'anywhere',
      width: '21%',
      card: 'line',
      cell: (record) => (record.address === null ? '—' : pagePath(record.address)),
    })
  }
  columns.push(
    {
      key: 'state',
      header: 'Состояние',
      wrap: 'nowrap',
      width: `${state}%`,
      card: 'plain',
      cell: (record) => {
        const { tone, label } = pageState(record)
        return <StatusPill tone={tone}>{label}</StatusPill>
      },
    },
    {
      key: 'updated',
      header: 'Изменена',
      muted: true,
      wrap: 'nowrap',
      width: `${updated}%`,
      card: 'hidden',
      cell: (record) => <RelativeTime iso={record.updatedAt} />,
    },
  )
  if (actions) {
    columns.push({
      key: 'actions',
      header: <span className="visually-hidden">Действия</span>,
      align: 'end',
      wrap: 'nowrap',
      width: '5%',
      cell: actions,
    })
  }

  return (
    <DataTable
      caption={type.title}
      columns={columns}
      rows={records}
      rowKey={(record) => record.id}
      minWidth="53.75rem"
      empty={empty}
      order={{ ...order, noun: 'запись', name: (record) => recordName(record.title) }}
    />
  )
}

/** Фото записи в строке списка. Нет — тот же размер со значком: названия стоят ровно */
export function RecordThumb({ url }: { url: string | undefined }) {
  return url ? (
    <img src={url} alt="" className={styles.thumb} />
  ) : (
    <span className={styles.thumb} aria-hidden="true">
      <Icon name="media" />
    </span>
  )
}
