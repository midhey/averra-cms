import { RECORD_LIMITS } from '@averra/schema'
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useRef, useState } from 'react'
import { api } from '../api'
import { apiRequestError, messageOf } from '../errors'
import { pagePath } from '../pages-format'
import { pagesQuery, queryKeys, recordTypesQuery } from '../queries'
import { NewRecordTypeDialog } from '../record-types/NewRecordTypeDialog'
import type { RecordTypeView } from '../records/record-format'
import { Button, IconButton } from '../ui/Button'
import { useConfirm } from '../ui/Confirm'
import { type Column, DataTable } from '../ui/DataTable'
import { EmptyState } from '../ui/EmptyState'
import { focusAfterRemoval, neighbourTargets } from '../ui/focus-after-removal'
import { InlineAlert } from '../ui/InlineAlert'
import { PageHeader } from '../ui/PageHeader'
import { Screen } from '../ui/Screen'
import { moveItem } from '../ui/sortable'
import { PHONE_SCREEN, useMediaQuery } from '../ui/use-media-query'
import { useCurrentSite, useSitePageTitle } from '../use-site'

type Notice = { kind: 'done' | 'error'; text: string }

/** «Типы записей»: разделы вроде «Услуги» и «Портфолио», их поля и порядок в меню. Только владельцу */
export function RecordTypesScreen() {
  const { id: siteId, name } = useCurrentSite()
  const { data: types } = useSuspenseQuery(recordTypesQuery(siteId))
  const { data: pages } = useSuspenseQuery(pagesQuery(siteId))
  const queryClient = useQueryClient()
  const confirm = useConfirm()
  const phone = useMediaQuery(PHONE_SCREEN)
  const [creating, setCreating] = useState(false)
  const [notice, setNotice] = useState<Notice>()
  const newButton = useRef<HTMLButtonElement>(null)
  useSitePageTitle('Типы записей')
  const listKey = queryKeys.recordTypes(siteId)
  const full = types.length >= RECORD_LIMITS.types

  const reorder = useMutation({
    mutationFn: async ({ next, before }: Record<'next' | 'before', readonly RecordTypeView[]>) => {
      const res = await api.sites[':siteId']['record-types'].order.$put({
        param: { siteId },
        json: { keys: next.map(({ key }) => key), before: before.map(({ key }) => key) },
      })
      if (res.status !== 200) throw await apiRequestError(res)
    },
    // Как у записей: строка на месте сразу, а запросы идут по одному
    scope: { id: `record-types-order-${siteId}` },
    onMutate: async ({ next }) => {
      setNotice(undefined)
      await queryClient.cancelQueries({ queryKey: listKey, exact: true })
      const before = queryClient.getQueryData<RecordTypeView[]>(listKey)
      queryClient.setQueryData<RecordTypeView[]>(listKey, [...next])
      return before
    },
    onError: async (error, _, before) => {
      if (before) queryClient.setQueryData(listKey, before)
      setNotice({ kind: 'error', text: `Порядок не сохранён: ${messageOf(error)}` })
      await queryClient.invalidateQueries({ queryKey: listKey })
    },
  })

  const remove = useMutation({
    mutationFn: async ({ key }: RecordTypeView) => {
      const res = await api.sites[':siteId']['record-types'][':key'].$delete({
        param: { siteId, key },
      })
      if (res.status !== 204) throw await apiRequestError(res)
    },
    onError: (error, { title }) =>
      setNotice({ kind: 'error', text: `Не удалось удалить «${title}»: ${messageOf(error)}` }),
  })

  async function askRemove(type: RecordTypeView, button: HTMLElement) {
    if (type.records > 0) {
      // Кнопка не прячется: иначе непонятно, как удалить тип вообще
      return setNotice({
        kind: 'error',
        text: `У типа «${type.title}» есть записи (${type.records}). Удалите их, тогда можно будет удалить и тип`,
      })
    }
    const targets = neighbourTargets(button.closest('tr'), '[data-type-remove]')
    const yes = await confirm({
      title: `Удалить тип «${type.title}»?`,
      description: type.section
        ? `Его поля и шаблон страницы записи тоже. Страница «${type.section.title}» останется обычной страницей.`
        : 'Его поля и шаблон страницы записи тоже. Вернуть их не получится.',
      confirmLabel: 'Удалить тип',
      cancelLabel: 'Оставить',
    })
    if (!yes) return
    setNotice(undefined)
    try {
      await remove.mutateAsync(type)
    } catch {
      return
    }
    queryClient.removeQueries({ queryKey: queryKeys.recordType(siteId, type.key) })
    await queryClient.invalidateQueries({ queryKey: queryKeys.site(siteId) })
    setNotice({ kind: 'done', text: `Тип «${type.title}» удалён` })
    focusAfterRemoval([...targets, () => newButton.current])
  }

  const columns: Column<RecordTypeView>[] = [
    {
      key: 'title',
      header: 'Тип',
      wrap: 'anywhere',
      width: '35%',
      cell: (type) => (
        <Link to="/record-types/$key" params={{ key: type.key }}>
          {type.title}
        </Link>
      ),
    },
    {
      key: 'section',
      header: 'Страница раздела',
      mono: true,
      muted: true,
      wrap: 'anywhere',
      width: '35%',
      card: 'line',
      cell: (type) => (type.section ? pagePath(type.section.slug) : '—'),
    },
    {
      key: 'records',
      header: 'Записей',
      wrap: 'nowrap',
      width: '18%',
      cell: (type) => type.records,
    },
    {
      key: 'actions',
      header: <span className="visually-hidden">Действия</span>,
      align: 'end',
      wrap: 'nowrap',
      width: '7%',
      cell: (type) => (
        <IconButton
          label={`Удалить тип «${type.title}»`}
          icon="trash"
          variant="danger"
          size={phone ? 'medium' : 'small'}
          data-type-remove=""
          loading={remove.isPending && remove.variables?.key === type.key}
          aria-disabled={remove.isPending || undefined}
          onClick={(event) => void askRemove(type, event.currentTarget)}
        />
      ),
    },
  ]

  return (
    <Screen layout="wide">
      <PageHeader
        eyebrow={name}
        title="Типы записей"
        meta="Разделы вроде «Услуг» и «Портфолио»: из каких полей запись и где она на сайте. В таком же порядке они стоят в меню."
        actions={
          <Button
            ref={newButton}
            variant="primary"
            icon="plus"
            aria-disabled={full || undefined}
            title={full ? `Больше ${RECORD_LIMITS.types} типов на сайте не бывает` : undefined}
            onClick={() => setCreating(true)}
          >
            Новый тип
          </Button>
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
      <DataTable
        caption="Типы записей"
        columns={columns}
        rows={types}
        rowKey={(type) => type.key}
        minWidth="45rem"
        order={{
          noun: 'тип',
          name: (type) => type.title,
          onMove: (from, to) => reorder.mutate({ next: moveItem(types, from, to), before: types }),
        }}
        empty={
          <EmptyState
            title="Типов записей пока нет"
            icon="records"
            action={
              <Button icon="plus" onClick={() => setCreating(true)}>
                Новый тип
              </Button>
            }
          >
            Начните с готового: «Услуги» с ценами или «Портфолио» с фотографиями работ. Поля потом
            можно поменять.
          </EmptyState>
        }
      />
      {creating && (
        <NewRecordTypeDialog
          siteId={siteId}
          existing={new Set(types.map((type) => type.key))}
          pages={pages}
          onClose={() => setCreating(false)}
        />
      )}
    </Screen>
  )
}
