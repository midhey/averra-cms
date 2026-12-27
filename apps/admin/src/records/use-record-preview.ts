import { type RecordIndex, recordIndex, type SiteRecord } from '@averra/schema'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { recordPreviewQuery } from '../queries'
import { recordName } from './record-format'
import { recordKeysOnPage, SAMPLE_RECORD_ID, sampleRecord } from './record-preview'

type RecordPreviewInput = {
  siteId: string
  blocks: readonly { type: string; props: unknown }[] | undefined
  /** Страница — шаблон записи: ключ её типа. Предпросмотр тогда — на записи этого типа */
  templateKey?: string | undefined
  /** Картинка медиатеки для примера записи */
  sampleImageId?: string | undefined
}

export type RecordPreview = {
  records: RecordIndex | undefined
  /** Запись, на которой показан шаблон */
  record: SiteRecord | undefined
  /** Показан пример, а не запись сайта */
  sample: boolean
  /** Из чего выбирать: записи по порядку и пример. Пусто — выбирать не из чего */
  options: { value: string; label: string }[]
  select: (id: string) => void
  pending: boolean
  error: Error | null
}

/**
 * Записи для предпросмотра страницы: черновики, как и сама страница. Нет на странице блоков записей —
 * нет и запроса
 */
export function useRecordPreview({
  siteId,
  blocks,
  templateKey,
  sampleImageId,
}: RecordPreviewInput): RecordPreview {
  const keys = recordKeysOnPage(blocks, templateKey)
  const enabled = keys.length > 0
  const { data, isPending, error } = useQuery({
    ...recordPreviewQuery(siteId, keys),
    enabled,
    // Сменили тип в списке — прежние записи остаются, пока грузятся новые: предпросмотр не мигает
    placeholderData: keepPreviousData,
  })
  const [chosen, setChosen] = useState<string>()
  const type = data?.types.find(({ key }) => key === templateKey)
  const example = useMemo(
    () => data && type && sampleRecord(type, data.records, sampleImageId),
    [data, type, sampleImageId],
  )
  const records = useMemo(() => (enabled && data ? recordIndex(data) : undefined), [enabled, data])
  const own = (type && records?.byType.get(type.key)) ?? []
  // Выбранную запись могли удалить в другой вкладке: тогда — первая по порядку
  const record =
    chosen === SAMPLE_RECORD_ID
      ? example
      : (own.find(({ id }) => id === chosen) ?? own[0] ?? example)
  return {
    records,
    record,
    sample: record !== undefined && record === example,
    options:
      own.length === 0
        ? []
        : [
            ...own.map(({ id, title }) => ({ value: id, label: recordName(title) })),
            { value: SAMPLE_RECORD_ID, label: 'Пример: заполнены все поля' },
          ],
    select: setChosen,
    pending: enabled && isPending,
    error: data ? null : error,
  }
}
