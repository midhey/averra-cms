import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { api } from '../api'
import { apiRequestError, messageOf } from '../errors'
import { MailTemplatesSection } from '../mail/MailTemplatesSection'
import {
  attemptsLabel,
  daysLabel,
  type MailData,
  mailStatusLabel,
  providerDetails,
} from '../mail/mail-format'
import { SmtpSettingsSection } from '../mail/SmtpSettingsSection'
import type { SmtpView } from '../mail/smtp-format'
import { formatDateTime } from '../pages-format'
import { mailOutboxQuery, mailQuery, mailSmtpQuery, queryKeys } from '../queries'
import { UnsavedChangesGuard } from '../seo/unsaved'
import { Button, Spinner } from '../ui/Button'
import { cardClassName } from '../ui/Card'
import { type Column, DataTable } from '../ui/DataTable'
import { EmptyState } from '../ui/EmptyState'
import { focusAfterRemoval, neighbourTargets } from '../ui/focus-after-removal'
import { InlineAlert } from '../ui/InlineAlert'
import { PageHeader } from '../ui/PageHeader'
import { Facts, mutedClassName, Screen, Section } from '../ui/Screen'
import { StatusPill, type StatusTone } from '../ui/StatusPill'
import { useMediaQuery } from '../ui/use-media-query'
import { usePageTitle } from '../ui/use-page-title'
import styles from './MailScreen.module.scss'

type Notice = { kind: 'done' | 'error'; text: string }

/**
 * На большом экране таблица очереди помещается в колонку. В остальных случаях письма идут
 * карточками друг под другом: ошибка и «Повторить» видны сразу, без прокрутки таблицы
 */
const OUTBOX_AS_CARDS = 'not all and (min-width: 80rem)'

/**
 * Почта админки — только владельцу: включена ли и через что, настройки SMTP (их можно задать
 * здесь, если сервер их не задал сам), очередь писем с повтором и предпросмотр каждого шаблона
 */
export function MailScreen() {
  const { data: mail } = useSuspenseQuery(mailQuery())
  const { data: smtp } = useSuspenseQuery(mailSmtpQuery())
  usePageTitle('Почта')
  const titles = new Map(mail.templates.map((template) => [template.id as string, template.title]))

  return (
    <Screen layout="column">
      <PageHeader
        eyebrow="Установка"
        title="Почта"
        meta={
          <StatusPill tone={mail.status.enabled ? 'success' : 'danger'} appearance="dot">
            {mail.status.enabled ? 'работает' : 'выключена'}
          </StatusPill>
        }
      />
      <MailState mail={mail} smtp={smtp} />
      <UnsavedChangesGuard>
        <SmtpSettingsSection smtp={smtp} />
        <MailTemplatesSection />
      </UnsavedChangesGuard>
      <Outbox titles={titles} settings={mail.settings} />
    </Screen>
  )
}

function MailState({ mail, smtp }: { mail: MailData; smtp: SmtpView }) {
  const { status } = mail
  const verifiedAt = smtp.settings?.verifiedAt
  return (
    <Section title="Состояние" card>
      {status.enabled ? (
        <>
          <p className={styles.state}>Почта включена</p>
          <Facts items={providerDetails(status.provider)} />
        </>
      ) : (
        <InlineAlert tone="danger" title="Почта выключена">
          {status.reason}
        </InlineAlert>
      )}
      {smtp.settings && (
        <Facts
          items={[
            [
              'Последняя проверка подключения',
              verifiedAt ? (
                <time dateTime={verifiedAt}>{formatDateTime(verifiedAt)}</time>
              ) : (
                'Нет сохранённого результата'
              ),
            ],
          ]}
        />
      )}
      {/* Письма по SMTP со ссылками на localhost: адресат их не откроет (забытый ADMIN_URL) */}
      {mail.linkWarning && <InlineAlert tone="warning">{mail.linkWarning}</InlineAlert>}
    </Section>
  )
}

const outboxTones: Record<string, StatusTone> = {
  pending: 'info',
  sending: 'info',
  sent: 'success',
  failed: 'danger',
}

type OutboxMail = {
  id: string
  recipient: string
  template: string
  status: string
  attempts: number
  nextAttemptAt: string
  lastError: string | null
  sentAt: string | null
  createdAt: string
  canRetry: boolean
}

/** Очередь писем с повтором. Экспорт — для теста */
export function Outbox({
  titles,
  settings,
}: {
  titles: Map<string, string>
  settings: MailData['settings']
}) {
  const queryClient = useQueryClient()
  const outbox = useQuery(mailOutboxQuery())
  const [notice, setNotice] = useState<Notice>()
  const refreshButton = useRef<HTMLButtonElement>(null)
  // Куда вернуть фокус после «Повторить»: письмо снова в очереди, и его кнопка исчезает
  const retryFocus = useRef<Parameters<typeof focusAfterRemoval>[0]>([])

  const retry = useMutation({
    mutationFn: async ({ id }: { id: string; recipient: string }) => {
      const res = await api.mail.outbox[':id'].retry.$post({ param: { id } })
      if (res.status !== 200) throw await apiRequestError(res)
    },
    onSuccess: async (_, { recipient }) => {
      setNotice({ kind: 'done', text: `Письмо для ${recipient} снова в очереди` })
      await queryClient.invalidateQueries({ queryKey: queryKeys.mailOutbox })
      focusAfterRemoval(retryFocus.current)
    },
    onError: (error, { recipient }) =>
      setNotice({
        kind: 'error',
        text: `Не удалось вернуть письмо для ${recipient}: ${messageOf(error)}`,
      }),
  })

  const asCards = useMediaQuery(OUTBOX_AS_CARDS)
  const template = (mail: OutboxMail) => titles.get(mail.template) ?? mail.template
  const state = (mail: OutboxMail) => (
    <span className={styles.status}>
      <StatusPill tone={outboxTones[mail.status] ?? 'neutral'}>
        {mailStatusLabel(mail.status)}
      </StatusPill>
      <span className={mutedClassName}>{attemptsLabel(mail.attempts)}</span>
    </span>
  )
  // Можно ли повторить, решает API: у письма с одноразовой ссылкой после неудачи данных
  // нет, и повторять нечего
  const retryButton = (mail: OutboxMail) =>
    mail.canRetry && (
      // Пока идёт запрос — aria-disabled и загрузка, а не disabled: нажатая кнопка не теряет фокус
      <Button
        size="small"
        aria-label={`Повторить письмо для ${mail.recipient}`}
        data-retry-mail=""
        loading={retry.isPending && retry.variables?.id === mail.id}
        aria-disabled={retry.isPending || undefined}
        onClick={(event) => {
          if (retry.isPending) return
          // Кнопка уйдёт, если письмо больше нельзя повторить: тогда фокус — на «Повторить»
          // соседнего письма, иначе на «Обновить». Осталась на месте — фокус на ней же
          const own = event.currentTarget
          retryFocus.current = [
            own,
            ...neighbourTargets(own.closest('tr, li'), '[data-retry-mail]'),
            refreshButton.current,
          ]
          setNotice(undefined)
          retry.mutate({ id: mail.id, recipient: mail.recipient })
        }}
      >
        Повторить
      </Button>
    )

  // Колонки по ширинам (fixed): кому и какое письмо — одной ячейкой, ошибка — под состоянием.
  // Так таблица укладывается в экран, а «Повторить» всегда на виду. Адрес переносится, только
  // если не влез в свою колонку
  const columns: Column<OutboxMail>[] = [
    {
      key: 'recipient',
      header: 'Кому и что',
      width: '36%',
      cell: (mail) => (
        <span className={styles.recipientCell}>
          <span className={styles.address}>{mail.recipient}</span>
          <span className={styles.template}>{template(mail)}</span>
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Состояние',
      cell: (mail) => (
        <span className={styles.statusCell}>
          {state(mail)}
          {mail.lastError && <span className={styles.error}>{mail.lastError}</span>}
        </span>
      ),
    },
    {
      key: 'when',
      header: 'Когда',
      width: '20%',
      muted: true,
      cell: (mail) => <MailWhen mail={mail} />,
    },
    {
      key: 'actions',
      header: <span className="visually-hidden">Действия</span>,
      width: '9rem',
      align: 'end',
      wrap: 'nowrap',
      cell: retryButton,
    },
  ]
  const empty = (
    <EmptyState title="Писем в очереди нет" icon="mail" headingLevel={3}>
      Здесь появятся письма сброса пароля, приглашения и уведомления о заявках.
    </EmptyState>
  )

  return (
    <Section
      title="Очередь писем"
      description={`Попытки отправки: ${attemptsLabel(settings.maxAttempts)} с растущей паузой. Письма удаляются через ${daysLabel(settings.retentionDays)}.`}
      actions={
        <Button
          ref={refreshButton}
          size="small"
          icon="history"
          loading={outbox.isFetching}
          onClick={() => {
            setNotice(undefined)
            void outbox.refetch()
          }}
        >
          Обновить
        </Button>
      }
    >
      {outbox.isPending ? (
        <p className={styles.loading} role="status">
          <Spinner />
          Загружаю очередь…
        </p>
      ) : outbox.isError ? (
        <InlineAlert tone="danger">Очередь не загрузилась: {messageOf(outbox.error)}</InlineAlert>
      ) : !asCards ? (
        <DataTable
          caption="Очередь писем"
          columns={columns}
          rows={outbox.data}
          rowKey={(mail) => mail.id}
          minWidth="48rem"
          layout="fixed"
          empty={empty}
        />
      ) : outbox.data.length === 0 ? (
        <div className={cardClassName()}>{empty}</div>
      ) : (
        <ul className={styles.mails} aria-label="Очередь писем">
          {outbox.data.map((mail) => (
            <li key={mail.id} className={cardClassName({ padding: 'compact' })}>
              <div className={styles.mailHead}>
                <span className={styles.recipient}>{mail.recipient}</span>
                {state(mail)}
              </div>
              <span>{template(mail)}</span>
              <span className={mutedClassName}>
                <MailWhen mail={mail} />
              </span>
              {mail.lastError && <span className={styles.error}>{mail.lastError}</span>}
              {mail.canRetry && <div>{retryButton(mail)}</div>}
            </li>
          ))}
        </ul>
      )}
      {outbox.data && notice?.kind === 'done' && (
        <InlineAlert tone="success" live>
          {notice.text}
        </InlineAlert>
      )}
      {outbox.data && notice?.kind === 'error' && (
        <InlineAlert tone="danger">{notice.text}</InlineAlert>
      )}
    </Section>
  )
}

/** Когда: отправлено, следующая попытка или создано — смотря что с письмом */
function MailWhen({ mail }: { mail: OutboxMail }) {
  if (mail.sentAt) {
    return (
      <>
        отправлено <time dateTime={mail.sentAt}>{formatDateTime(mail.sentAt)}</time>
      </>
    )
  }
  if (mail.status === 'pending') {
    return (
      <>
        следующая попытка{' '}
        <time dateTime={mail.nextAttemptAt}>{formatDateTime(mail.nextAttemptAt)}</time>
      </>
    )
  }
  return (
    <>
      создано <time dateTime={mail.createdAt}>{formatDateTime(mail.createdAt)}</time>
    </>
  )
}
