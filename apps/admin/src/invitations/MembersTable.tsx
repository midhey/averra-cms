import { roleLabels } from '@averra/schema'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { type FormEvent, useId, useRef, useState } from 'react'
import { api } from '../api'
import { apiRequestError, messageOf } from '../errors'
import { assignableRoles, canManageMember, type SiteAccess } from '../permissions'
import { membersQuery, queryKeys } from '../queries'
import { Button } from '../ui/Button'
import { useConfirm } from '../ui/Confirm'
import { type Column, DataTable } from '../ui/DataTable'
import { Dialog } from '../ui/Dialog'
import { EmptyState } from '../ui/EmptyState'
import { Checkbox } from '../ui/Field'
import { InlineAlert } from '../ui/InlineAlert'
import { mutedClassName } from '../ui/Screen'
import { SegmentedControl } from '../ui/SegmentedControl'
import { StatusPill } from '../ui/StatusPill'
import styles from './InvitationsSection.module.scss'
import {
  disableDescription,
  type MemberRecipient,
  recipientsWarning,
  roleHints,
  tokensReminder,
} from './invitation-format'

type Member = {
  id: string
  name: string
  email: string
  role: SiteAccess | null
  /** Роль до отключения: кто может вернуть доступ и что предложить в окне */
  disabledRole: SiteAccess | null
  status: 'active' | 'disabled'
  /** Рабочие токены для ИИ, которые выпустил этот человек: отключение и смена роли их не гасят */
  activeTokens: number
  /** Получатели уведомлений, которые ведут к нему: отключение и смена роли их не убирают */
  leadRecipients: MemberRecipient[]
  self: boolean
}

type Notice = { kind: 'done' | 'error'; text: string }

/** Окно, открытое над таблицей: роль участника или возврат доступа */
type Open = { kind: 'role' | 'restore'; member: Member } | undefined

/**
 * Убрать получателей уведомлений, которые ведут к участнику. Ошибка — исключением с текстом API:
 * вызывающий решает, как сказать о ней (доступ к этому моменту уже мог быть отключён)
 */
async function removeRecipients(siteId: string, member: Member) {
  const res = await api.sites[':siteId'].members[':userId'].recipients.$delete({
    param: { siteId, userId: member.id },
  })
  if (res.status !== 200) throw await apiRequestError(res)
  return (await res.json()).removed
}

/** Сказать, что сделано с получателями: дописывается к сообщению об отключении или смене роли */
const recipientsOutcome = (outcome: RecipientsOutcome) =>
  outcome.kind === 'none'
    ? ''
    : outcome.kind === 'removed'
      ? ` Получатели уведомлений убраны: ${outcome.count}.`
      : ` Получателей уведомлений убрать не удалось: ${outcome.message}. Уберите их кнопкой в строке участника или в разделе «Уведомления».`

type RecipientsOutcome =
  | { kind: 'none' }
  | { kind: 'removed'; count: number }
  | { kind: 'failed'; message: string }

/** Убрать получателей, если попросили: отказ не отменяет уже сделанного (отключения, роли) */
async function maybeRemoveRecipients(
  siteId: string,
  member: Member,
  wanted: boolean,
): Promise<RecipientsOutcome> {
  if (!wanted || member.leadRecipients.length === 0) return { kind: 'none' }
  try {
    return { kind: 'removed', count: await removeRecipients(siteId, member) }
  } catch (error) {
    return { kind: 'failed', message: messageOf(error) }
  }
}

/**
 * Кто работает с сайтом: владельцы, администраторы сайта, редакторы и отключённые. Роль,
 * отключение, возврат доступа и передача владения — здесь, без команд на сервере. Кого можно
 * трогать, решает API (assignableRoles в access.ts), а таблица только не предлагает лишнего:
 * свою строку не меняет никто, администратор сайта — только редакторов
 */
export function MembersTable({ siteId, access }: { siteId: string; access: SiteAccess }) {
  const queryClient = useQueryClient()
  const confirm = useConfirm()
  const headingRef = useRef<HTMLHeadingElement>(null)
  const members = useQuery({ ...membersQuery(siteId), retryOnMount: false })
  const [open, setOpen] = useState<Open>()
  const [disabling, setDisabling] = useState<Member>()
  const [notice, setNotice] = useState<Notice>()
  const assignable = assignableRoles[access]

  // Роль поменялась — могли поменяться и права вошедшего (передача владения): меню, сайт и
  // участники перечитываются
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.members(siteId) }),
      queryClient.invalidateQueries({ queryKey: queryKeys.invitations(siteId) }),
    ])

  const disable = useMutation({
    mutationFn: async ({ member, dropRecipients }: { member: Member; dropRecipients: boolean }) => {
      const res = await api.sites[':siteId'].members[':userId'].disable.$post({
        param: { siteId, userId: member.id },
      })
      if (res.status !== 200) throw await apiRequestError(res)
      return maybeRemoveRecipients(siteId, member, dropRecipients)
    },
    onSuccess: async (outcome, { member }) => {
      setDisabling(undefined)
      await refresh()
      setNotice({
        kind: outcome.kind === 'failed' ? 'error' : 'done',
        text: `Доступ для ${member.name} отключён: все входы этого человека завершены.${recipientsOutcome(outcome)}`,
      })
      headingRef.current?.focus()
    },
    onError: (error, { member }) => {
      setDisabling(undefined)
      setNotice({
        kind: 'error',
        text: `Не удалось отключить доступ для ${member.name}: ${messageOf(error)}`,
      })
    },
  })

  // У отключённого получатели остались (отключали до появления кнопки или оставили флажком)
  const dropRecipients = useMutation({
    mutationFn: (member: Member) => removeRecipients(siteId, member),
    onSuccess: async (count, member) => {
      await refresh()
      setNotice({ kind: 'done', text: `${member.name}: получатели уведомлений убраны (${count})` })
      headingRef.current?.focus()
    },
    onError: (error, member) =>
      setNotice({
        kind: 'error',
        text: `Не удалось убрать получателей уведомлений ${member.name}: ${messageOf(error)}`,
      }),
  })

  async function askDropRecipients(member: Member) {
    setNotice(undefined)
    const yes = await confirm({
      title: `Убрать получателей уведомлений ${member.name}?`,
      description: recipientsWarning(member.leadRecipients),
      confirmLabel: 'Убрать получателей',
      cancelLabel: 'Оставить',
    })
    if (yes) dropRecipients.mutate(member)
  }

  const columns: Column<Member>[] = [
    {
      key: 'name',
      header: 'Имя',
      minWidth: '8rem',
      wrap: 'anywhere',
      cell: (member) => (
        <span className={styles.memberName}>
          {member.name}
          {member.self && <span className={mutedClassName}>это вы</span>}
        </span>
      ),
    },
    {
      key: 'email',
      header: 'Почта',
      wrap: 'anywhere',
      minWidth: '10rem',
      muted: true,
      cell: (member) => member.email,
    },
    {
      key: 'role',
      header: 'Роль',
      // «Администратор сайта» переносится между словами: в одну строку таблица не помещалась
      cell: (member) =>
        member.role ? (
          roleLabels[member.role]
        ) : member.disabledRole ? (
          <span className={mutedClassName}>до отключения: {roleLabels[member.disabledRole]}</span>
        ) : (
          '—'
        ),
    },
    {
      key: 'status',
      header: 'Состояние',
      wrap: 'nowrap',
      cell: (member) =>
        member.status === 'active' ? (
          <StatusPill tone="success">Действует</StatusPill>
        ) : (
          <StatusPill tone="neutral">Отключён</StatusPill>
        ),
    },
    {
      key: 'actions',
      header: <span className="visually-hidden">Действия</span>,
      align: 'end',
      wrap: 'nowrap',
      pinned: true,
      cell: (member) => {
        if (member.self || !canManageMember(access, member.role, member.disabledRole)) {
          return null
        }
        if (member.role === null) {
          return (
            <span className={styles.actions}>
              {member.leadRecipients.length > 0 && (
                <Button
                  size="small"
                  variant="danger"
                  aria-label={`Убрать получателей уведомлений: ${member.name}`}
                  disabled={dropRecipients.isPending}
                  onClick={() => void askDropRecipients(member)}
                >
                  Убрать получателей
                </Button>
              )}
              <Button
                size="small"
                aria-label={`Вернуть доступ: ${member.name}`}
                onClick={() => {
                  setNotice(undefined)
                  setOpen({ kind: 'restore', member })
                }}
              >
                Вернуть доступ
              </Button>
            </span>
          )
        }
        return (
          <span className={styles.actions}>
            {/* Администратору сайта выбирать не из чего: он назначает только редакторов */}
            {assignable.length > 1 && (
              <Button
                size="small"
                aria-label={`Роль: ${member.name}`}
                onClick={() => {
                  setNotice(undefined)
                  setOpen({ kind: 'role', member })
                }}
              >
                Роль
              </Button>
            )}
            <Button
              size="small"
              variant="danger"
              aria-label={`Отключить доступ: ${member.name}`}
              disabled={disable.isPending}
              onClick={() => {
                setNotice(undefined)
                setDisabling(member)
              }}
            >
              Отключить
            </Button>
          </span>
        )
      },
    },
  ]

  return (
    <div className={styles.members}>
      <h3 ref={headingRef} tabIndex={-1} className={styles.subtitle}>
        Кто работает с сайтом
      </h3>
      {members.error && (
        <InlineAlert
          tone="danger"
          action={
            <Button
              size="small"
              loading={members.isFetching}
              onClick={() => void members.refetch()}
            >
              Повторить
            </Button>
          }
        >
          Не удалось загрузить участников: {messageOf(members.error)}
        </InlineAlert>
      )}
      {members.isPending && <p className={mutedClassName}>Загружаем участников…</p>}
      {members.data && (
        <DataTable
          caption="Участники сайта"
          columns={columns}
          rows={members.data}
          rowKey={(member) => member.id}
          minWidth="44rem"
          compact
          empty={
            <EmptyState title="Участников пока нет" icon="user" headingLevel={3}>
              Пригласите человека формой ниже.
            </EmptyState>
          }
        />
      )}
      {notice?.kind === 'done' && (
        <InlineAlert tone="success" live>
          {notice.text}
        </InlineAlert>
      )}
      {notice?.kind === 'error' && <InlineAlert tone="danger">{notice.text}</InlineAlert>}

      <DisableDialog
        member={disabling}
        access={access}
        pending={disable.isPending}
        onClose={() => setDisabling(undefined)}
        onConfirm={(member, dropRecipients) => disable.mutate({ member, dropRecipients })}
      />

      <RoleDialog
        siteId={siteId}
        access={access}
        open={open}
        onClose={() => setOpen(undefined)}
        onDone={async (text) => {
          setOpen(undefined)
          await refresh()
          setNotice({ kind: 'done', text })
          headingRef.current?.focus()
        }}
      />
    </div>
  )
}

/**
 * Окно «Роль» (у действующего) и «Вернуть доступ» (у отключённого): выбор из ролей, которые
 * вошедший может выдать. Роль «Владелец» — с предупреждением и флажком «Передать владение»:
 * тогда он владелец, а вошедший — администратор сайта
 */
function RoleDialog({
  siteId,
  access,
  open,
  onClose,
  onDone,
}: {
  siteId: string
  access: SiteAccess
  open: Open
  onClose: () => void
  onDone: (text: string) => Promise<void>
}) {
  const queryClient = useQueryClient()
  const formId = useId()
  const member = open?.member
  const restoring = open?.kind === 'restore'
  const assignable = assignableRoles[access]
  const [role, setRole] = useState<SiteAccess>('editor')
  const [transfer, setTransfer] = useState(false)
  const [dropRecipients, setDropRecipients] = useState(true)
  const [error, setError] = useState<string>()
  const [shownFor, setShownFor] = useState<Open>()

  // Окно открылось для другого участника — роль из его строки, флажок снят, ошибки нет
  if (open !== shownFor) {
    setShownFor(open)
    // У отключённого — роль до отключения, если вошедший может её выдать
    const previous = open?.member.role ?? open?.member.disabledRole
    setRole(
      previous && assignable.includes(previous)
        ? previous
        : assignable.includes('editor')
          ? 'editor'
          : 'client',
    )
    setTransfer(false)
    setDropRecipients(true)
    setError(undefined)
  }

  const save = useMutation({
    mutationFn: async () => {
      if (!member) throw new Error('Участник не выбран')
      const param = { siteId, userId: member.id }
      const endpoint = api.sites[':siteId'].members[':userId']
      if (transfer) {
        const res = await endpoint.transfer.$post({ param })
        if (res.status !== 200) throw await apiRequestError(res)
        // Вошедший больше не владелец: меню, сайт и «Установка» перечитываются
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: queryKeys.me }),
          queryClient.invalidateQueries({ queryKey: queryKeys.site(siteId) }),
        ])
        return (await res.json()).message
      }
      const res = restoring
        ? await endpoint.restore.$post({ param, json: { role } })
        : await endpoint.$patch({ param, json: { role } })
      if (res.status !== 200) throw await apiRequestError(res)
      if (restoring) return `Доступ для ${member.name} возвращён: роль «${roleLabels[role]}»`
      const demotedToEditor = role === 'editor' && member.role !== 'editor'
      const outcome = await maybeRemoveRecipients(siteId, member, demotedToEditor && dropRecipients)
      return `${member.name}: роль «${roleLabels[role]}». Меню у него поменяется при следующем переходе.${recipientsOutcome(outcome)}`
    },
    onSuccess: (text) => onDone(text),
    onError: (failure) => setError(messageOf(failure)),
  })

  if (!member) return null
  const toOwner = role === 'owner'
  const demotionReminder =
    !restoring && member.role === 'owner' && role !== 'owner'
      ? tokensReminder(member.activeTokens, access === 'owner')
      : undefined
  const unchanged = !restoring && role === member.role
  // Редактор заявок не видит: получатели, которые ведут к нему, теперь лишние
  const losesLeads = !restoring && role === 'editor' && member.role !== 'editor'
  const recipientsNotice = losesLeads ? recipientsWarning(member.leadRecipients) : undefined
  const submitLabel = transfer
    ? 'Передать владение'
    : restoring
      ? 'Вернуть доступ'
      : toOwner
        ? 'Сделать владельцем'
        : 'Сменить роль'

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(undefined)
    save.mutate()
  }

  return (
    <Dialog
      open={open !== undefined}
      onClose={onClose}
      title={restoring ? `Вернуть доступ: ${member.name}` : `Роль: ${member.name}`}
      description={member.email}
      footer={
        <>
          <Button onClick={onClose}>Отмена</Button>
          <Button
            type="submit"
            form={formId}
            variant={toOwner ? 'danger' : 'primary'}
            loading={save.isPending}
            disabled={unchanged && !transfer}
          >
            {submitLabel}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} noValidate className={styles.roleForm}>
        <SegmentedControl
          legend="Роль"
          name="role"
          appearance="list"
          options={assignable.map((value) => ({
            value,
            label: roleLabels[value],
            description: roleHints[value],
          }))}
          value={role}
          onChange={(value) => {
            setRole(value)
            if (value !== 'owner') setTransfer(false)
          }}
        />
        {toOwner && (
          <InlineAlert tone="warning" title="Владелец может всё">
            Код своих блоков, тему, токены для ИИ, обновление установки, участников — и сможет
            понизить или отключить других владельцев, в том числе вас.
          </InlineAlert>
        )}
        {/* Понизили владельца, который выпускал токены: токены остаются рабочими */}
        {demotionReminder && <InlineAlert tone="warning">{demotionReminder}</InlineAlert>}
        {recipientsNotice && (
          <RecipientsChoice
            warning={recipientsNotice}
            checked={dropRecipients}
            onChange={setDropRecipients}
          />
        )}
        {/* Тот уже владелец — передавать нечего: окно предлагает только сменить ему роль */}
        {toOwner && !restoring && access === 'owner' && member.role !== 'owner' && (
          <Checkbox
            label="Передать владение"
            hint={`Ваша роль станет «${roleLabels.client}»: «Установка» и «Разработка» у вас пропадут`}
            checked={transfer}
            onChange={(event) => setTransfer(event.target.checked)}
          />
        )}
        {error && <InlineAlert tone="danger">{error}</InlineAlert>}
      </form>
    </Dialog>
  )
}

/**
 * Получатели уведомлений, которые ведут к человеку, и флажок «убрать их» (по умолчанию включён):
 * в окнах «Отключить» и «Роль». Снять флажок — оставить, например, рабочий чат отдела
 */
function RecipientsChoice({
  warning,
  checked,
  onChange,
}: {
  warning: string
  checked: boolean
  onChange: (checked: boolean) => void
}) {
  return (
    <>
      <InlineAlert tone="warning">{warning}</InlineAlert>
      <Checkbox
        label="Убрать этих получателей"
        hint="Владельцы получат письмо о том, куда теперь уходят заявки"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
    </>
  )
}

/**
 * Окно «Отключить доступ»: что будет со входами и токенами, а если к человеку ведут получатели
 * уведомлений — список и флажок убрать их той же кнопкой. Безопасная кнопка — в фокусе
 */
function DisableDialog({
  member,
  access,
  pending,
  onClose,
  onConfirm,
}: {
  member: Member | undefined
  access: SiteAccess
  pending: boolean
  onClose: () => void
  onConfirm: (member: Member, dropRecipients: boolean) => void
}) {
  const cancelRef = useRef<HTMLButtonElement>(null)
  const [dropRecipients, setDropRecipients] = useState(true)
  const [shownFor, setShownFor] = useState<Member>()

  // Окно открылось для другого участника — флажок снова включён
  if (member !== shownFor) {
    setShownFor(member)
    setDropRecipients(true)
  }

  if (!member) return null
  const warning = recipientsWarning(member.leadRecipients)
  return (
    <Dialog
      open
      onClose={onClose}
      title={`Отключить доступ для ${member.name}?`}
      description={disableDescription(member.activeTokens, access === 'owner')}
      size="small"
      role="alertdialog"
      initialFocus={cancelRef}
      footer={
        <>
          <Button ref={cancelRef} onClick={onClose}>
            Оставить
          </Button>
          <Button
            variant="danger"
            loading={pending}
            onClick={() => onConfirm(member, warning !== undefined && dropRecipients)}
          >
            {warning && dropRecipients ? 'Отключить и убрать получателей' : 'Отключить доступ'}
          </Button>
        </>
      }
    >
      {warning && (
        <div className={styles.roleForm}>
          <RecipientsChoice
            warning={warning}
            checked={dropRecipients}
            onChange={setDropRecipients}
          />
        </div>
      )}
    </Dialog>
  )
}
