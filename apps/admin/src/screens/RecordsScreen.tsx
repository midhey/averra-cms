import { RECORD_LIMITS, recordTypeWords } from '@averra/schema'
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { getRouteApi, Link } from '@tanstack/react-router'
import { useRef, useState } from 'react'
import { api } from '../api'
import { apiRequestError, messageOf } from '../errors'
import { canDefineRecordTypes, canManagePages, canPublish } from '../permissions'
import { queryKeys, recordsQuery, recordTypeQuery, siteQuery } from '../queries'
import { NewRecordDialog } from '../records/NewRecordDialog'
import { RecordsTable } from '../records/RecordsTable'
import {
  filterRecords,
  type RecordListView,
  type RecordRow,
  recordName,
  recordsSummary,
} from '../records/record-format'
import { Button, buttonClassName, IconButton } from '../ui/Button'
import { useConfirm } from '../ui/Confirm'
import { EmptyState } from '../ui/EmptyState'
import { TextInput } from '../ui/Field'
import { focusAfterRemoval, neighbourTargets } from '../ui/focus-after-removal'
import { Icon } from '../ui/Icon'
import { InlineAlert } from '../ui/InlineAlert'
import { PageHeader } from '../ui/PageHeader'
import { mutedClassName, Screen } from '../ui/Screen'
import { moveItem } from '../ui/sortable'
import { PHONE_SCREEN, useMediaQuery } from '../ui/use-media-query'
import { usePageTitle } from '../ui/use-page-title'
import { useSiteId } from '../use-site'
import styles from './RecordsScreen.module.scss'

const route = getRouteApi('/_app/records/$type')

type Notice = { kind: 'done' | 'error'; text: string }

/** Записи одного типа: «Услуги», «Портфолио» */
export function RecordsScreen() {
  const { type } = route.useParams()
  // Другой тип — другой список: поиск и сообщения прежнего с ним не переезжают
  return <Records key={type} siteId={useSiteId()} typeKey={type} />
}

function Records({ siteId, typeKey }: { siteId: string; typeKey: string }) {
  const { data: site } = useSuspenseQuery(siteQuery(siteId))
  const { data: type } = useSuspenseQuery(recordTypeQuery(siteId, typeKey))
  const { data: list } = useSuspenseQuery(recordsQuery(siteId, typeKey))
  const { records, related } = list
  const queryClient = useQueryClient()
  const confirm = useConfirm()
  const phone = useMediaQuery(PHONE_SCREEN)
  const [search, setSearch] = useState('')
  const [adding, setAdding] = useState(false)
  const [notice, setNotice] = useState<Notice>()
  const addButton = useRef<HTMLButtonElement>(null)
  usePageTitle(type.title, site.name)

  const words = recordTypeWords(type)
  const query = search.trim()
  const manage = canManagePages(site.access)
  const full = records.length >= RECORD_LIMITS.records
  const listKey = queryKeys.recordList(siteId, typeKey)

  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: listKey }),
      queryClient.invalidateQueries({ queryKey: queryKeys.recordTypes(siteId) }),
    ])

  const reorder = useMutation({
    mutationFn: async ({ next, before }: Record<'next' | 'before', readonly RecordRow[]>) => {
      const res = await api.sites[':siteId']['record-types'][':key'].records.order.$put({
        param: { siteId, key: typeKey },
        json: { ids: next.map(({ id }) => id), before: before.map(({ id }) => id) },
      })
      if (res.status !== 204) throw await apiRequestError(res)
    },
    // Строка встаёт на место сразу: ждать ответа с ней в воздухе незачем. Очередь одна: второй
    // перенос уйдёт после первого и с уже новым порядком
    scope: { id: `records-order-${siteId}-${typeKey}` },
    onMutate: async ({ next }) => {
      setNotice(undefined)
      await queryClient.cancelQueries({ queryKey: listKey })
      const before = queryClient.getQueryData<RecordListView>(listKey)
      queryClient.setQueryData<RecordListView>(listKey, (current) =>
        current ? { ...current, records: [...next] } : current,
      )
      return before
    },
    onError: async (error, _, before) => {
      if (before) queryClient.setQueryData(listKey, before)
      setNotice({ kind: 'error', text: `Порядок не сохранён: ${messageOf(error)}` })
      await refresh()
    },
  })

  const remove = useMutation({
    mutationFn: async ({ id }: RecordRow) => {
      const res = await api.sites[':siteId'].records[':id'].$delete({ param: { siteId, id } })
      if (res.status !== 204) throw await apiRequestError(res)
    },
    onError: (error, { title }) =>
      setNotice({
        kind: 'error',
        text: `Не удалось удалить «${recordName(title)}»: ${messageOf(error)}`,
      }),
  })

  async function askRemove(record: RecordRow, button: HTMLElement) {
    // Соседа находим до вопроса: после удаления строки уже нет
    const targets = neighbourTargets(button.closest('tr'), '[data-record-remove]')
    const live = record.publishedAt !== null
    const yes = await confirm({
      title: `Удалить «${recordName(record.title)}»?`,
      description: live
        ? 'Запись сразу уйдёт с сайта. Вернуть её не получится.'
        : 'Вернуть её не получится.',
      confirmLabel: 'Удалить',
      cancelLabel: 'Оставить',
    })
    if (!yes) return
    setNotice(undefined)
    try {
      await remove.mutateAsync(record)
    } catch {
      return
    }
    queryClient.removeQueries({ queryKey: queryKeys.record(siteId, record.id) })
    await refresh()
    setNotice({ kind: 'done', text: `«${recordName(record.title)}» удалена` })
    focusAfterRemoval([...targets, () => addButton.current])
  }

  const move = (from: number, to: number) =>
    reorder.mutate({ next: moveItem(records, from, to), before: records })
  const shown = filterRecords(records, search, type, related)
  const addLabel = `Добавить ${type.accusative}`

  return (
    <Screen layout="wide">
      <PageHeader
        eyebrow={site.name}
        title={type.title}
        meta={recordsSummary(type, records)}
        actions={
          <>
            {canDefineRecordTypes(site.access) && (
              <Link
                to="/record-types/$key"
                params={{ key: type.key }}
                className={buttonClassName()}
              >
                <Icon name="settings" />
                Настроить тип
              </Link>
            )}
            {manage && (
              <Button
                ref={addButton}
                variant="primary"
                icon="plus"
                aria-disabled={full || undefined}
                title={
                  full ? `Больше ${RECORD_LIMITS.records} записей у типа не бывает` : undefined
                }
                onClick={() => setAdding(true)}
              >
                {addLabel}
              </Button>
            )}
          </>
        }
      />

      <div className={styles.list}>
        {records.length > 0 && (
          <div className={styles.toolbar}>
            <p className={mutedClassName}>
              {query === ''
                ? `В таком же порядке ${words.many} стоят на сайте.`
                : 'Чтобы менять порядок, сбросьте поиск.'}
            </p>
            <TextInput
              label={`Найти ${type.accusative}`}
              hideLabel
              icon="search"
              type="search"
              placeholder={`Найти ${type.accusative}`}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              className={styles.search}
            />
          </div>
        )}
        <RecordsTable
          siteId={siteId}
          type={type}
          one={words.one}
          records={shown}
          related={related}
          order={{ onMove: move, paused: query !== '' || !canPublish(site.access) }}
          actions={
            manage
              ? (record) => (
                  <IconButton
                    label={`Удалить «${recordName(record.title)}»`}
                    icon="trash"
                    variant="danger"
                    size={phone ? 'medium' : 'small'}
                    data-record-remove=""
                    loading={remove.isPending && remove.variables?.id === record.id}
                    aria-disabled={remove.isPending || undefined}
                    onClick={(event) => void askRemove(record, event.currentTarget)}
                  />
                )
              : undefined
          }
          empty={
            query !== '' ? (
              <EmptyState
                title="Ничего не нашлось"
                icon="search"
                action={<Button onClick={() => setSearch('')}>Сбросить поиск</Button>}
              >
                Нет записей, в которых есть «{query}».
              </EmptyState>
            ) : (
              <EmptyState
                title="Записей пока нет"
                icon="records"
                action={
                  manage ? (
                    <Button icon="plus" onClick={() => setAdding(true)}>
                      {addLabel}
                    </Button>
                  ) : undefined
                }
              >
                {type.section
                  ? `Опубликованные записи появятся на странице раздела «${type.section.title}».`
                  : 'Опубликованные записи появятся в блоках «Список записей».'}
              </EmptyState>
            )
          }
        />
        {notice && (
          <InlineAlert
            tone={notice.kind === 'done' ? 'success' : 'danger'}
            live={notice.kind === 'done'}
          >
            {notice.text}
          </InlineAlert>
        )}
      </div>

      {adding && (
        <NewRecordDialog
          siteId={siteId}
          type={type}
          taken={records.map((record) => record.slug)}
          onClose={() => setAdding(false)}
        />
      )}
    </Screen>
  )
}
